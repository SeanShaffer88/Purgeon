//! Bounded raw registry access using held handles and explicit native view.
use serde::{Deserialize, Serialize};
use winreg::enums::*;
use winreg::{RegKey, RegValue};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RawValue {
    pub kind: u32,
    pub bytes: Vec<u8>,
}

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(Some(0)).collect()
}
/// Windows accepts NUL-terminated value names. An interior NUL would make the
/// requested name and the actual Windows target different.
fn validate_value_name(name: &str) -> Result<(), String> {
    if name.contains('\0') {
        return Err("Registry value name cannot contain a NUL character".into());
    }
    Ok(())
}

pub fn read_value(key: &RegKey, name: &str) -> Result<Option<RawValue>, String> {
    read_value_bounded(key, name, 32768, Some(11))
}

fn read_value_bounded(
    key: &RegKey,
    name: &str,
    limit: usize,
    max_kind: Option<u32>,
) -> Result<Option<RawValue>, String> {
    #[link(name = "advapi32")]
    extern "system" {
        fn RegQueryValueExW(
            key: *mut std::ffi::c_void,
            name: *const u16,
            reserved: *mut u32,
            kind: *mut u32,
            data: *mut u8,
            size: *mut u32,
        ) -> i32;
    }
    read_value_with(name, limit, max_kind, |name, kind, data, size| unsafe {
        RegQueryValueExW(
            key.raw_handle(),
            name.as_ptr(),
            std::ptr::null_mut(),
            kind,
            data.map_or(std::ptr::null_mut(), |buffer| buffer.as_mut_ptr()),
            size,
        )
    })
}

/// Both callers must reject an observed metadata change rather than treating
/// a changed value as a verified before-state. Equal-size data changes are
/// still possible: this is not an atomic snapshot.
fn read_value_with(
    name: &str,
    limit: usize,
    max_kind: Option<u32>,
    mut call: impl FnMut(&[u16], &mut u32, Option<&mut [u8]>, &mut u32) -> i32,
) -> Result<Option<RawValue>, String> {
    validate_value_name(name)?;
    let name = wide(name);
    let mut kind = 0;
    let mut size = 0;
    let code = call(&name, &mut kind, None, &mut size);
    if code == 2 {
        return Ok(None);
    }
    if code != 0 {
        return Err(std::io::Error::from_raw_os_error(code).to_string());
    }
    if size as usize > limit || max_kind.is_some_and(|max| kind > max) {
        return Err(if max_kind.is_some() {
            "Registry original is too large or has an unsupported raw type"
        } else {
            "Registry value is too large to read"
        }
        .into());
    }
    let mut bytes = vec![0; size as usize];
    let mut kind_again = kind;
    let mut size_again = size;
    let code = call(&name, &mut kind_again, Some(&mut bytes), &mut size_again);
    if code != 0 || size_again != size || kind_again != kind {
        return Err(if max_kind.is_some() {
            "Registry value changed while being read; prepare again"
        } else {
            "Registry value changed while being read; try again"
        }
        .into());
    }
    Ok(Some(RawValue { kind, bytes }))
}

fn no_link(key: &RegKey) -> Result<(), String> {
    if read_value(key, "SymbolicLinkValue")?.is_some_and(|v| v.kind == 6) {
        return Err("Registry symbolic links cannot be used by privileged operations".into());
    }
    Ok(())
}
pub fn resolve_compiled_path(path: &str) -> Result<String, String> {
    const PREFIX: &str = "HKLM\\SYSTEM\\CurrentControlSet\\";
    let Some(suffix) = path.strip_prefix(PREFIX) else {
        return Ok(path.to_string());
    };
    // CurrentControlSet is an OS registry link. Resolve only this exact compiled
    // alias via the protected selector; all traversal still refuses registry links.
    let select = open("HKLM\\SYSTEM\\Select", "", KEY_READ)?
        .ok_or("System control-set selector is missing")?;
    let raw = read_value(&select, "Current")?.ok_or("Current control-set selector is missing")?;
    if raw.kind != 4 || raw.bytes.len() != 4 {
        return Err("Invalid current control-set selector".into());
    }
    let number = u32::from_le_bytes(
        raw.bytes
            .as_slice()
            .try_into()
            .map_err(|_| "Invalid control-set DWORD")?,
    );
    if !(1..=999).contains(&number) {
        return Err("Current control-set selector is outside the supported range".into());
    }
    Ok(format!("HKLM\\SYSTEM\\ControlSet{number:03}\\{suffix}"))
}
pub fn root_and_parts(path: &str, caller_sid: &str) -> Result<(RegKey, Vec<String>), String> {
    let resolved = resolve_compiled_path(path)?;
    let path = resolved.as_str();
    let (hive, rest) = path
        .split_once('\\')
        .ok_or("Invalid compiled registry resource")?;
    let parts: Vec<String> = rest.split('\\').map(str::to_string).collect();
    if parts.is_empty()
        || parts
            .iter()
            .any(|s| s.is_empty() || [".", ".."].contains(&s.as_str()) || s.contains('\0'))
    {
        return Err("Invalid compiled registry resource".into());
    }
    let root = match hive {
        "HKLM" => RegKey::predef(HKEY_LOCAL_MACHINE),
        "HKCU" => {
            if !caller_sid.starts_with("S-")
                || !caller_sid[2..]
                    .bytes()
                    .all(|b| b.is_ascii_digit() || b == b'-')
            {
                return Err("Invalid caller SID".into());
            }
            let user = RegKey::predef(HKEY_USERS)
                .open_subkey_with_options_flags(
                    caller_sid,
                    REG_OPTION_OPEN_LINK,
                    KEY_READ | KEY_WOW64_64KEY,
                )
                .map_err(|e| e.to_string())?;
            no_link(&user)?;
            user
        }
        _ => return Err("Unsupported compiled registry hive".into()),
    };
    Ok((root, parts))
}
pub fn open(path: &str, caller_sid: &str, access: u32) -> Result<Option<RegKey>, String> {
    let (mut key, parts) = root_and_parts(path, caller_sid)?;
    for (index, part) in parts.iter().enumerate() {
        let rights = KEY_READ | KEY_WOW64_64KEY | if index + 1 == parts.len() { access } else { 0 };
        match key.open_subkey_with_options_flags(part, REG_OPTION_OPEN_LINK, rights) {
            Ok(next) => {
                no_link(&next)?;
                key = next;
            }
            Err(error) if error.raw_os_error() == Some(2) => return Ok(None),
            Err(error) => return Err(error.to_string()),
        }
    }
    Ok(Some(key))
}
pub fn can_mutate(path: &str, caller_sid: &str) -> Result<(), String> {
    let (mut key, parts) = root_and_parts(path, caller_sid)?;
    for (index, part) in parts.iter().enumerate() {
        match key.open_subkey_with_options_flags(
            part,
            REG_OPTION_OPEN_LINK,
            KEY_READ
                | KEY_WOW64_64KEY
                | if index + 1 == parts.len() {
                    KEY_SET_VALUE
                } else {
                    0
                },
        ) {
            Ok(next) => {
                no_link(&next)?;
                key = next;
            }
            Err(error) if error.raw_os_error() == Some(2) => {
                key.open_subkey_with_flags("", KEY_CREATE_SUB_KEY | KEY_WOW64_64KEY)
                    .map_err(|e| e.to_string())?;
                return Ok(());
            }
            Err(error) => return Err(error.to_string()),
        }
    }
    Ok(())
}
pub fn create(path: &str, caller_sid: &str) -> Result<RegKey, String> {
    create_with_leaf_policy(path, caller_sid, false)
}

fn create_with_leaf_policy(
    path: &str,
    caller_sid: &str,
    require_new_leaf: bool,
) -> Result<RegKey, String> {
    let (key, parts) = root_and_parts(path, caller_sid)?;
    create_from_root(key, &parts, require_new_leaf)
}

fn create_from_root(
    mut key: RegKey,
    parts: &[String],
    require_new_leaf: bool,
) -> Result<RegKey, String> {
    if parts.is_empty() {
        return Err("Registry key has no leaf".into());
    }
    for (index, part) in parts.iter().enumerate() {
        let rights = KEY_READ
            | KEY_WOW64_64KEY
            | if index + 1 == parts.len() {
                KEY_SET_VALUE
            } else {
                0
            };
        match key.open_subkey_with_options_flags(part, REG_OPTION_OPEN_LINK, rights) {
            Ok(next) => {
                no_link(&next)?;
                if require_new_leaf && index + 1 == parts.len() {
                    return Err("Registry key appeared before creation; review again".into());
                }
                key = next;
            }
            Err(error) if error.raw_os_error() == Some(2) => {
                let parent = key
                    .open_subkey_with_flags("", KEY_CREATE_SUB_KEY | KEY_WOW64_64KEY)
                    .map_err(|e| e.to_string())?;
                let (next, disposition) = parent
                    .create_subkey_with_flags(part, rights | KEY_CREATE_SUB_KEY)
                    .map_err(|e| e.to_string())?;
                if disposition != REG_CREATED_NEW_KEY {
                    return Err(
                        "Registry key appeared during creation; review the operation journal"
                            .into(),
                    );
                }
                no_link(&next)?;
                key = next;
            }
            Err(error) => return Err(error.to_string()),
        }
    }
    Ok(key)
}
pub fn write(key: &RegKey, name: &str, raw: Option<&RawValue>) -> Result<(), String> {
    validate_value_name(name)?;
    if let Some(raw) = raw {
        let kind = match raw.kind {
            0 => REG_NONE,
            1 => REG_SZ,
            2 => REG_EXPAND_SZ,
            3 => REG_BINARY,
            4 => REG_DWORD,
            5 => REG_DWORD_BIG_ENDIAN,
            6 => return Err("Registry link values cannot be restored by this operation".into()),
            7 => REG_MULTI_SZ,
            8 => REG_RESOURCE_LIST,
            9 => REG_FULL_RESOURCE_DESCRIPTOR,
            10 => REG_RESOURCE_REQUIREMENTS_LIST,
            11 => REG_QWORD,
            _ => return Err("Unsupported registry type".into()),
        };
        if raw.bytes.len() > 32768 {
            return Err("Registry value exceeds limit".into());
        }
        key.set_raw_value(
            name,
            &RegValue {
                bytes: raw.bytes.clone().into(),
                vtype: kind,
            },
        )
        .map_err(|e| e.to_string())
    } else {
        match key.delete_value(name) {
            Ok(()) => Ok(()),
            Err(error) if error.raw_os_error() == Some(2) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

// ---------------------------------------------------------------------------
// Typed registry, service and elevation operations for the core (Batch 1 of
// the typed-operations migration, audit item A7). These replace the core's
// reg.exe, sc.exe and net.exe call sites. Requests are closed and typed, key
// paths are validated natively, and mutations run through single-use
// prepare/execute plans whose captured state is rechecked at execution, in
// the Debloat pattern. Operations run with the app's own token, exactly as
// the tools they replace did: nothing self-elevates, and failures surface
// the operating system's error text.
use crate::broker;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const MAX_QUERY_VALUE_BYTES: usize = 1024 * 1024;
const MAX_QUERY_RESPONSE_BYTES: usize = 64 * 1024 * 1024;
const MAX_TREE_KEYS: usize = 8192;
const MAX_TREE_VALUES: usize = 65536;
const MAX_EXPORT_BYTES: usize = 64 * 1024 * 1024;
const MAX_IMPORT_BYTES: usize = 8 * 1024 * 1024;
const MAX_IMPORT_SECTIONS: usize = 8192;
const NOT_FOUND_TEXT: &str =
    "ERROR: The system was unable to find the specified registry key or value.";
const DELETE_ACCESS: u32 = 0x0001_0000;

fn typed_hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Splits a core key path into (short hive, rest). Only the two hives the
/// core's registry call sites use are accepted, in short or long form.
fn split_key(path: &str) -> Result<(String, String), String> {
    let trimmed = path.trim_end_matches('\\');
    let (hive_raw, rest) = trimmed
        .split_once('\\')
        .ok_or_else(|| "Invalid registry key path".to_string())?;
    let hive = match hive_raw.to_ascii_uppercase().as_str() {
        "HKLM" | "HKEY_LOCAL_MACHINE" => "HKLM",
        "HKCU" | "HKEY_CURRENT_USER" => "HKCU",
        _ => return Err(format!("Unsupported registry hive: {hive_raw}")),
    };
    if rest.is_empty()
        || rest.split('\\').any(|part| {
            part.is_empty() || part == "." || part == ".." || part.contains(['\0', '/'])
        })
    {
        return Err("Invalid registry key path".into());
    }
    Ok((hive.to_string(), rest.to_string()))
}

fn short_key(path: &str) -> Result<String, String> {
    let (hive, rest) = split_key(path)?;
    Ok(format!("{hive}\\{rest}"))
}

/// The hive root handle for a short hive name, opened with the given extra
/// access on top of KEY_READ. HKCU resolves through HKEY_USERS\<sid>, the
/// same route compiled operations take, with link refusal.
fn hive_root(hive: &str, caller_sid: &str, access: u32) -> Result<RegKey, String> {
    match hive {
        "HKLM" => Ok(RegKey::predef(HKEY_LOCAL_MACHINE)),
        "HKCU" => {
            if !caller_sid.starts_with("S-")
                || !caller_sid[2..]
                    .bytes()
                    .all(|b| b.is_ascii_digit() || b == b'-')
            {
                return Err("Invalid caller SID".into());
            }
            let user = RegKey::predef(HKEY_USERS)
                .open_subkey_with_options_flags(
                    caller_sid,
                    REG_OPTION_OPEN_LINK,
                    KEY_READ | KEY_WOW64_64KEY | access,
                )
                .map_err(|e| e.to_string())?;
            no_link(&user)?;
            Ok(user)
        }
        _ => Err("Unsupported registry hive".into()),
    }
}

/// Reads one raw value with the query cap (the compiled-operation reader in
/// this module caps at 32 KiB; inventory values can be larger).
fn read_raw(key: &RegKey, name: &str) -> Result<Option<RawValue>, String> {
    read_value_bounded(key, name, MAX_QUERY_VALUE_BYTES, None)
}

fn enum_subkey_names(key: &RegKey) -> Result<Vec<String>, String> {
    #[link(name = "advapi32")]
    extern "system" {
        fn RegEnumKeyExW(
            key: *mut c_void,
            index: u32,
            name: *mut u16,
            name_len: *mut u32,
            reserved: *mut u32,
            class: *mut u16,
            class_len: *mut u32,
            written: *mut u64,
        ) -> i32;
    }
    enum_subkey_names_with(MAX_TREE_KEYS, |index, buffer, len| unsafe {
        RegEnumKeyExW(
            key.raw_handle(),
            index,
            buffer.as_mut_ptr(),
            len,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    })
}

fn enum_subkey_names_with(
    max_keys: usize,
    mut call: impl FnMut(u32, &mut [u16], &mut u32) -> i32,
) -> Result<Vec<String>, String> {
    let mut names = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for index in 0..=max_keys as u32 {
        let mut buffer = vec![0u16; 1024];
        let mut len = buffer.len() as u32;
        let code = call(index, &mut buffer, &mut len);
        if code == 259 {
            return Ok(names);
        }
        if code != 0 {
            return Err(std::io::Error::from_raw_os_error(code).to_string());
        }
        if len == 0 || len as usize >= buffer.len() {
            return Err("Registry subkey name length is invalid".into());
        }
        let name = String::from_utf16(&buffer[..len as usize])
            .map_err(|_| "Registry subkey name is not valid UTF-16")?;
        if name == "." || name == ".." || name.contains(['\\', '/', '\0', '\r', '\n']) {
            return Err("Registry subkey name cannot be exported safely".into());
        }
        if !seen.insert(name.clone()) {
            return Err("Registry enumeration repeated a subkey; try again".into());
        }
        if names.len() >= max_keys {
            return Err("Registry key tree is too large".into());
        }
        names.push(name);
    }
    Err("Registry key tree is too large".into())
}

#[cfg(test)]
fn enum_raw_values(key: &RegKey) -> Result<Vec<(String, RawValue)>, String> {
    enum_raw_values_limited(key, MAX_EXPORT_BYTES)
}

fn enum_raw_values_limited(key: &RegKey, limit: usize) -> Result<Vec<(String, RawValue)>, String> {
    #[link(name = "advapi32")]
    extern "system" {
        fn RegEnumValueW(
            key: *mut c_void,
            index: u32,
            name: *mut u16,
            name_len: *mut u32,
            reserved: *mut u32,
            kind: *mut u32,
            data: *mut u8,
            size: *mut u32,
        ) -> i32;
    }
    enum_raw_values_with(limit, |index, name, name_len, kind, data, size| unsafe {
        RegEnumValueW(
            key.raw_handle(),
            index,
            name.as_mut_ptr(),
            name_len,
            std::ptr::null_mut(),
            kind,
            data.map_or(std::ptr::null_mut(), |buffer| buffer.as_mut_ptr()),
            size,
        )
    })
}

/// Keep the first observation separate from the second Windows call. A changed
/// index must not be reported as a truncated value name or an incomplete tree.
fn enum_raw_values_with(
    max_total_bytes: usize,
    mut call: impl FnMut(u32, &mut [u16], &mut u32, &mut u32, Option<&mut [u8]>, &mut u32) -> i32,
) -> Result<Vec<(String, RawValue)>, String> {
    let mut values = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut total_bytes = 0usize;
    for index in 0..MAX_TREE_VALUES as u32 {
        let mut name_buffer = vec![0u16; 32768];
        let mut name_len = name_buffer.len() as u32;
        let mut kind = 0;
        let mut size = 0;
        let code = call(
            index,
            &mut name_buffer,
            &mut name_len,
            &mut kind,
            None,
            &mut size,
        );
        if code == 259 {
            break;
        }
        if code != 0 {
            return Err(std::io::Error::from_raw_os_error(code).to_string());
        }
        if name_len as usize >= name_buffer.len() {
            return Err("Registry value name length is invalid".into());
        }
        if size as usize > MAX_QUERY_VALUE_BYTES {
            return Err("Registry value is too large to read".into());
        }
        let first_name = name_buffer[..name_len as usize].to_vec();
        let name = String::from_utf16(&first_name)
            .map_err(|_| "Registry value name is not valid UTF-16")?;
        validate_value_name(&name)?;
        if !seen.insert(name.clone()) {
            return Err("Registry enumeration repeated a value; try again".into());
        }
        // Bound cumulative allocation before reading the value payload. This
        // is a read limit, not a guarantee of a consistent registry snapshot.
        total_bytes = total_bytes
            .checked_add(first_name.len() * 2)
            .and_then(|n| n.checked_add(size as usize))
            .filter(|n| *n <= max_total_bytes)
            .ok_or("Registry value list is too large to read")?;
        let mut bytes = vec![0; size as usize];
        let mut data_len = size;
        let mut kind_again = 0;
        // Use a fresh name capacity, including for the unnamed default value.
        let mut name_len_again = name_buffer.len() as u32;
        let code = call(
            index,
            &mut name_buffer,
            &mut name_len_again,
            &mut kind_again,
            Some(&mut bytes),
            &mut data_len,
        );
        if code != 0
            || name_len_again != name_len
            || name_buffer[..name_len as usize] != first_name
            || kind_again != kind
            || data_len != size
        {
            return Err("Registry value changed while being enumerated; try again".into());
        }
        values.push((name, RawValue { kind, bytes }));
        if values.len() >= MAX_TREE_VALUES {
            return Err("Registry key holds too many values".into());
        }
    }
    Ok(values)
}

fn decode_utf16z(bytes: &[u8]) -> String {
    let words: Vec<u16> = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
        .collect();
    String::from_utf16_lossy(&words)
        .trim_end_matches('\0')
        .to_string()
}

fn utf16z(text: &str) -> Vec<u8> {
    text.encode_utf16()
        .chain(Some(0))
        .flat_map(u16::to_le_bytes)
        .collect()
}

fn hex_bytes(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// The .NET kind names and text forms the core records today (the forms its
/// PowerShell reader produced): DWORD/QWORD as signed decimal, binary as
/// lowercase hex, multi-string joined with the two characters \0.
fn render_value(raw: &RawValue) -> (String, String) {
    let kind = match raw.kind {
        0 => "None",
        1 => "String",
        2 => "ExpandString",
        3 => "Binary",
        4 => "DWord",
        7 => "MultiString",
        11 => "QWord",
        _ => "Unknown",
    };
    let data = match raw.kind {
        1 | 2 => decode_utf16z(&raw.bytes),
        4 if raw.bytes.len() == 4 => {
            i32::from_le_bytes(raw.bytes.as_slice().try_into().expect("length checked")).to_string()
        }
        11 if raw.bytes.len() == 8 => {
            i64::from_le_bytes(raw.bytes.as_slice().try_into().expect("length checked")).to_string()
        }
        7 => {
            // A multi-string is a sequence of NUL-terminated strings closed
            // by an empty one: drop only the trailing empties (the closure),
            // never an empty element in the middle.
            let text = String::from_utf16_lossy(
                &raw.bytes
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
                    .collect::<Vec<_>>(),
            );
            let mut parts: Vec<&str> = text.split('\0').collect();
            while parts.last().is_some_and(|part| part.is_empty()) {
                parts.pop();
            }
            parts.join("\\0")
        }
        _ => hex_bytes(&raw.bytes),
    };
    (kind.to_string(), data)
}

fn parse_hex_text(text: &str) -> Result<Vec<u8>, String> {
    let text = text.trim();
    if !text.len().is_multiple_of(2) || !text.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid binary registry data".into());
    }
    let bytes: Result<Vec<u8>, String> = (0..text.len())
        .step_by(2)
        .map(|i| {
            u8::from_str_radix(&text[i..i + 2], 16)
                .map_err(|_| "Invalid binary registry data".into())
        })
        .collect();
    let bytes = bytes?;
    if bytes.len() > MAX_QUERY_VALUE_BYTES {
        return Err("Registry value is too large to write".into());
    }
    Ok(bytes)
}

fn parse_dword_text(text: &str) -> Result<u32, String> {
    let text = text.trim();
    if let Some(hex) = text.strip_prefix("0x").or_else(|| text.strip_prefix("0X")) {
        return u32::from_str_radix(hex, 16).map_err(|_| "Invalid DWORD registry data".into());
    }
    let value: i128 = text
        .parse()
        .map_err(|_| "Invalid DWORD registry data".to_string())?;
    if !(-(1i128 << 31)..=(u32::MAX as i128)).contains(&value) {
        return Err("DWORD registry data is out of range".into());
    }
    Ok(value as u32)
}

fn parse_qword_text(text: &str) -> Result<u64, String> {
    let text = text.trim();
    if let Some(hex) = text.strip_prefix("0x").or_else(|| text.strip_prefix("0X")) {
        return u64::from_str_radix(hex, 16).map_err(|_| "Invalid QWORD registry data".into());
    }
    let value: i128 = text
        .parse()
        .map_err(|_| "Invalid QWORD registry data".to_string())?;
    if !(-(1i128 << 63)..=(u64::MAX as i128)).contains(&value) {
        return Err("QWORD registry data is out of range".into());
    }
    Ok(value as u64)
}

/// Parses the text data form the core passes (the reg.exe /d form) into a
/// raw value of the named closed type.
fn parse_typed_value(value_type: &str, data: &str) -> Result<RawValue, String> {
    match value_type {
        "REG_SZ" | "REG_EXPAND_SZ" => {
            if data.contains('\0') {
                return Err("Registry string data cannot contain a NUL character".into());
            }
            Ok(RawValue {
                kind: if value_type == "REG_SZ" { 1 } else { 2 },
                bytes: utf16z(data),
            })
        }
        "REG_BINARY" => Ok(RawValue {
            kind: 3,
            bytes: parse_hex_text(data)?,
        }),
        "REG_DWORD" => Ok(RawValue {
            kind: 4,
            bytes: parse_dword_text(data)?.to_le_bytes().to_vec(),
        }),
        "REG_QWORD" => Ok(RawValue {
            kind: 11,
            bytes: parse_qword_text(data)?.to_le_bytes().to_vec(),
        }),
        "REG_MULTI_SZ" => {
            let mut bytes = Vec::new();
            if !data.is_empty() {
                for part in data.split("\\0") {
                    if part.contains('\0') {
                        return Err("Registry string data cannot contain a NUL character".into());
                    }
                    bytes.extend_from_slice(&utf16z(part));
                }
            }
            bytes.extend_from_slice(&[0, 0]);
            if bytes.len() > MAX_QUERY_VALUE_BYTES {
                return Err("Registry value is too large to write".into());
            }
            Ok(RawValue { kind: 7, bytes })
        }
        _ => Err(format!("Unsupported registry value type: {value_type}")),
    }
}

fn writable_raw_type(raw: &RawValue) -> Result<winreg::enums::RegType, String> {
    let kind = match raw.kind {
        0 => REG_NONE,
        1 => REG_SZ,
        2 => REG_EXPAND_SZ,
        3 => REG_BINARY,
        4 => REG_DWORD,
        5 => REG_DWORD_BIG_ENDIAN,
        6 => return Err("Registry link values cannot be written by this operation".into()),
        7 => REG_MULTI_SZ,
        8 => REG_RESOURCE_LIST,
        9 => REG_FULL_RESOURCE_DESCRIPTOR,
        10 => REG_RESOURCE_REQUIREMENTS_LIST,
        11 => REG_QWORD,
        _ => return Err("Unsupported registry type".into()),
    };
    if raw.bytes.len() > MAX_QUERY_VALUE_BYTES {
        return Err("Registry value is too large to write".into());
    }
    Ok(kind)
}

fn set_raw(key: &RegKey, name: &str, raw: &RawValue) -> Result<(), String> {
    validate_value_name(name)?;
    let kind = writable_raw_type(raw)?;
    key.set_raw_value(
        name,
        &RegValue {
            bytes: raw.bytes.clone().into(),
            vtype: kind,
        },
    )
    .map_err(|e| e.to_string())
}

// --- The protected-key test, ported from paths.js ---------------------------
// The core keeps its own copy as a first screen; this native copy is the
// authority for key deletion, the destructive tree operation.
const PROTECTED_WINDOWS_KEYS: &[&str] = &[
    "windows",
    "windows nt",
    "windows defender",
    "windows search",
    "windowsupdate",
    "cryptography",
    "policies",
    "wbem",
    ".netframework",
    "net framework setup",
    "ole",
    "rpc",
    "security center",
    "active setup",
    "internet explorer",
    "ctf",
    "input",
    "appmodel",
    "wcmsvc",
    "servicing",
    "sqmclient",
    "tracing",
    "userdata",
    "msi",
    "installer",
    "shell",
    "deviceaccess",
    "dfs",
    "ime",
    "ncd",
    "non-driver signing",
];
const PROTECTED_SHARED_CLASSES: &[&str] = &[
    "*",
    "clsid",
    "directory",
    "folder",
    "drive",
    "allfilesystemobjects",
    "applications",
    "interface",
    "typelib",
    "appid",
    "systemfileassociations",
    "mime",
    "lnkfile",
    "exefile",
    "local settings",
];

fn is_program_entry(below: &[String]) -> bool {
    below.len() == 4
        && below[0] == "windows"
        && below[1] == "currentversion"
        && (below[2] == "uninstall" || below[2] == "app paths")
}

fn is_protected_key(key: &str) -> bool {
    let stripped = key
        .to_lowercase()
        .strip_prefix("registry::")
        .map(str::to_string)
        .unwrap_or_else(|| key.to_lowercase());
    let parts: Vec<String> = stripped
        .split('\\')
        .filter(|p| !p.is_empty())
        .map(str::to_string)
        .collect();
    if parts.is_empty() {
        return true;
    }
    let hive = match parts[0].as_str() {
        "hkey_local_machine" => "hklm",
        "hkey_current_user" => "hkcu",
        "hkey_classes_root" => "hkcr",
        "hkey_users" => "hku",
        "hkey_current_config" => "hkcc",
        other => other,
    };
    if !["hklm", "hkcu", "hkcr", "hku", "hkcc"].contains(&hive) {
        return true;
    }
    let mut rest: Vec<String> = parts[1..].to_vec();
    if hive == "hku" {
        rest = rest.into_iter().skip(1).collect();
    }
    if hive == "hkcc" || (hive == "hklm" && rest.first().map(String::as_str) != Some("software")) {
        return true;
    }
    if hive == "hkcr" {
        let mut mapped = vec!["software".to_string(), "classes".to_string()];
        mapped.extend(rest);
        rest = mapped;
    }
    if rest.len() < 2 {
        return true;
    }
    if rest[1] == "wow6432node" {
        let mut kept = vec![rest[0].clone()];
        kept.extend(rest[2..].iter().cloned());
        rest = kept;
        if rest.len() < 2 {
            return true;
        }
    }
    let top = rest[1].as_str();
    let below: Vec<String> = rest[2..].to_vec();
    if top == "classes" {
        if below.is_empty() || below[0].starts_with('.') {
            return true;
        }
        let min_depth = if ["clsid", "appid", "interface", "typelib"].contains(&below[0].as_str()) {
            2
        } else {
            3
        };
        return PROTECTED_SHARED_CLASSES.contains(&below[0].as_str()) && below.len() < min_depth;
    }
    if top == "policies" && below.len() < 2 {
        return true;
    }
    if top == "microsoft"
        && (below.is_empty()
            || (PROTECTED_WINDOWS_KEYS.contains(&below[0].as_str()) && !is_program_entry(&below)))
    {
        return true;
    }
    false
}

// --- Plans -------------------------------------------------------------------

enum Before {
    Value {
        key_existed: bool,
        raw: Option<RawValue>,
    },
    Key {
        existed: bool,
        tree_hash: Option<String>,
    },
    Create {
        existed: bool,
    },
}

enum PendingKind {
    Write {
        request: WriteRequest,
        short: String,
        target: Option<RawValue>,
        before: Before,
    },
    Export {
        destination: crate::atomic_file::RegistryExportDestination,
        bytes: Vec<u8>,
    },
    Import {
        file: String,
        file_hash: String,
        sections: Vec<RegSection>,
    },
    Service {
        name: String,
        action: ServiceAction,
        before_mode: Option<String>,
        existed: bool,
    },
}

struct Pending {
    kind: PendingKind,
    caller_sid: String,
    prepared: Instant,
}

static TYPED_PLANS: OnceLock<Mutex<HashMap<String, Pending>>> = OnceLock::new();

fn typed_plans() -> &'static Mutex<HashMap<String, Pending>> {
    TYPED_PLANS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn store_plan(pending: Pending) -> Result<String, String> {
    let id = broker::reserve_plan()?;
    let mut plans = typed_plans().lock().map_err(|e| e.to_string())?;
    plans.retain(|_, item| item.prepared.elapsed() < Duration::from_secs(120));
    if plans.len() >= 64 {
        return Err("Too many prepared registry plans".into());
    }
    plans.insert(id.clone(), pending);
    Ok(id)
}

fn take_plan(id: &str) -> Result<Pending, String> {
    broker::consume_plan(id)?;
    let pending = typed_plans()
        .lock()
        .map_err(|e| e.to_string())?
        .remove(id)
        .ok_or("Registry plan is missing or used")?;
    if pending.prepared.elapsed() >= Duration::from_secs(120) {
        return Err("Registry plan expired".into());
    }
    if pending.caller_sid != broker::current_sid()? {
        return Err("Registry caller identity changed".into());
    }
    Ok(pending)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanView {
    pub id: String,
    pub summary: String,
    pub prior: Option<PriorView>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PriorView {
    pub key_existed: bool,
    pub value_existed: Option<bool>,
    pub value_kind: Option<String>,
    pub data: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpResult {
    pub ok: bool,
    pub error: Option<String>,
}

fn op_error(error: String) -> OpResult {
    OpResult {
        ok: false,
        error: Some(error),
    }
}

// --- registry_query -----------------------------------------------------------

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QueryRequest {
    pub key: String,
    /// None: existence only. Some(empty): every value. Some(list): those
    /// values, in the order requested, skipping any that are absent.
    pub names: Option<Vec<String>>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ValueView {
    pub name: String,
    pub value_kind: String,
    pub data: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryResult {
    pub exists: bool,
    pub values: Vec<ValueView>,
}

pub fn query(request: QueryRequest) -> Result<QueryResult, String> {
    validate_query_names(request.names.as_deref())?;
    let short = short_key(&request.key)?;
    let sid = broker::current_sid()?;
    let Some(key) = open(&short, &sid, KEY_READ)? else {
        return Ok(QueryResult {
            exists: false,
            values: Vec::new(),
        });
    };
    query_held_key(&key, request.names.as_deref(), MAX_QUERY_RESPONSE_BYTES)
}

fn validate_query_names(names: Option<&[String]>) -> Result<(), String> {
    if let Some(names) = names {
        if names.len() > 1024 {
            return Err("Too many registry values requested".into());
        }
        let mut name_bytes = 0usize;
        for name in names {
            validate_value_name(name)?;
            if name.encode_utf16().count() > 32767 {
                return Err("Registry value name is too long".into());
            }
            name_bytes = name_bytes
                .checked_add(name.len())
                .filter(|n| *n <= MAX_QUERY_RESPONSE_BYTES)
                .ok_or("Registry value names are too large to query")?;
        }
    }
    Ok(())
}

/// Bound cumulative returned UTF-8 fields, excluding JSON framing/escaping.
/// This is not a total process-memory bound or a consistent registry snapshot.
fn append_query_value(
    values: &mut Vec<ValueView>,
    total_bytes: &mut usize,
    name: String,
    raw: &RawValue,
    limit: usize,
) -> Result<(), String> {
    let (value_kind, data) = render_value(raw);
    *total_bytes = total_bytes
        .checked_add(name.len())
        .and_then(|n| n.checked_add(value_kind.len()))
        .and_then(|n| n.checked_add(data.len()))
        .filter(|n| *n <= limit)
        .ok_or("Registry query result is too large")?;
    values.push(ValueView {
        name,
        value_kind,
        data,
    });
    Ok(())
}

fn query_held_key(
    key: &RegKey,
    names: Option<&[String]>,
    limit: usize,
) -> Result<QueryResult, String> {
    validate_query_names(names)?;
    let mut total_bytes = 0usize;
    let mut values = Vec::new();
    match names {
        None => {}
        Some([]) => {
            for (name, raw) in enum_raw_values_limited(key, limit)? {
                append_query_value(&mut values, &mut total_bytes, name, &raw, limit)?;
            }
        }
        Some(names) => {
            for name in names {
                match read_raw(key, name)? {
                    // Preserve prior PowerShell compatibility: a named
                    // REG_NONE query was treated as absent.
                    Some(raw) if raw.kind != 0 => {
                        append_query_value(
                            &mut values,
                            &mut total_bytes,
                            name.clone(),
                            &raw,
                            limit,
                        )?;
                    }
                    _ => {}
                }
            }
        }
    }
    Ok(QueryResult {
        exists: true,
        values,
    })
}

// --- registry_write -----------------------------------------------------------

#[derive(Clone, Debug, Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum WriteRequest {
    SetValue {
        key: String,
        name: Option<String>,
        value_type: String,
        data: String,
    },
    DeleteValue {
        key: String,
        name: Option<String>,
    },
    DeleteKey {
        key: String,
    },
    CreateKey {
        key: String,
    },
}

impl WriteRequest {
    fn validate_name(&self) -> Result<(), String> {
        if let Self::SetValue { name, .. } | Self::DeleteValue { name, .. } = self {
            validate_value_name(name.as_deref().unwrap_or(""))?;
        }
        Ok(())
    }

    fn key(&self) -> &str {
        match self {
            WriteRequest::SetValue { key, .. }
            | WriteRequest::DeleteValue { key, .. }
            | WriteRequest::DeleteKey { key }
            | WriteRequest::CreateKey { key } => key,
        }
    }
    fn summary(&self) -> String {
        match self {
            WriteRequest::SetValue { key, name, .. } => format!(
                "Set value {} under {key}",
                name.as_deref().unwrap_or("(Default)")
            ),
            WriteRequest::DeleteValue { key, name } => format!(
                "Delete value {} under {key}",
                name.as_deref().unwrap_or("(Default)")
            ),
            WriteRequest::DeleteKey { key } => format!("Delete key {key} and its contents"),
            WriteRequest::CreateKey { key } => format!("Create key {key}"),
        }
    }
}

fn capture_tree_hash(short: &str, sid: &str) -> Result<Option<String>, String> {
    match open(short, sid, KEY_READ)? {
        None => Ok(None),
        Some(key) => {
            let display = export_display_root(short)?;
            let (text, _, _) = export_held_tree(&key, &display, MAX_EXPORT_BYTES)?;
            Ok(Some(typed_hash(text.as_bytes())))
        }
    }
}

pub fn prepare_write(request: WriteRequest) -> Result<PlanView, String> {
    prepare_write_with_io(request, &mut NativeRegistryWriteIo)
}

fn prepare_write_with_io(
    request: WriteRequest,
    io: &mut impl RegistryWriteIo,
) -> Result<PlanView, String> {
    request.validate_name()?;
    let sid = broker::current_sid()?;
    let short = short_key(request.key())?;
    if matches!(request, WriteRequest::DeleteKey { .. }) && is_protected_key(request.key()) {
        return Err("Protected Windows key, left in place".into());
    }
    let (target, before, prior) = observe_prepared_write(io, &request, &short, &sid)?;
    let summary = request.summary();
    let id = store_plan(Pending {
        kind: PendingKind::Write {
            request,
            short,
            target,
            before,
        },
        caller_sid: sid,
        prepared: Instant::now(),
    })?;
    Ok(PlanView { id, summary, prior })
}

/// Build a prior-state description using the same read-only backend used for
/// the later write recheck. No mutations, lease consumption or plan storage.
fn observe_prepared_write(
    io: &mut impl RegistryWriteIo,
    request: &WriteRequest,
    short: &str,
    sid: &str,
) -> Result<(Option<RawValue>, Before, Option<PriorView>), String> {
    let mut target = None;
    let (before, prior) = match request {
        WriteRequest::SetValue {
            name,
            value_type,
            data,
            ..
        } => {
            target = Some(parse_typed_value(value_type, data)?);
            let (key_existed, raw) = match io.open(short, sid, KEY_READ)? {
                Some(key) => (true, io.read_raw(&key, name.as_deref().unwrap_or(""))?),
                None => (false, None),
            };
            let prior = PriorView {
                key_existed,
                value_existed: Some(raw.is_some()),
                value_kind: raw.as_ref().map(|raw| render_value(raw).0),
                data: raw.as_ref().map(|raw| render_value(raw).1),
            };
            (Before::Value { key_existed, raw }, Some(prior))
        }
        WriteRequest::DeleteValue { name, .. } => {
            let (key_existed, raw) = match io.open(short, sid, KEY_READ)? {
                Some(key) => (true, io.read_raw(&key, name.as_deref().unwrap_or(""))?),
                None => (false, None),
            };
            let prior = PriorView {
                key_existed,
                value_existed: Some(raw.is_some()),
                value_kind: raw.as_ref().map(|raw| render_value(raw).0),
                data: raw.as_ref().map(|raw| render_value(raw).1),
            };
            (Before::Value { key_existed, raw }, Some(prior))
        }
        WriteRequest::DeleteKey { .. } => {
            let tree_hash = io.capture_tree_hash(short, sid)?;
            let existed = tree_hash.is_some();
            (
                Before::Key { existed, tree_hash },
                Some(PriorView {
                    key_existed: existed,
                    value_existed: None,
                    value_kind: None,
                    data: None,
                }),
            )
        }
        WriteRequest::CreateKey { .. } => {
            let existed = io.open(short, sid, KEY_READ)?.is_some();
            (
                Before::Create { existed },
                Some(PriorView {
                    key_existed: existed,
                    value_existed: None,
                    value_kind: None,
                    data: None,
                }),
            )
        }
    };
    Ok((target, before, prior))
}

fn delete_tree(short: &str, sid: &str) -> Result<(), String> {
    let (hive, rest) = split_key(short)?;
    let parts: Vec<&str> = rest.split('\\').collect();
    let (last, parents) = parts.split_last().ok_or("Invalid registry key path")?;
    let parent = if parents.is_empty() {
        hive_root(&hive, sid, DELETE_ACCESS | KEY_SET_VALUE)?
    } else {
        let parent_short = format!("{hive}\\{}", parents.join("\\"));
        open(&parent_short, sid, DELETE_ACCESS | KEY_SET_VALUE)?
            .ok_or_else(|| NOT_FOUND_TEXT.to_string())?
    };
    parent.delete_subkey_all(last).map_err(|e| e.to_string())
}

pub fn execute_write(id: &str, recovery_token: Option<&str>) -> Result<OpResult, String> {
    execute_write_with_io(id, recovery_token, &mut NativeRegistryWriteIo)
}

fn execute_write_with_io(
    id: &str,
    recovery_token: Option<&str>,
    io: &mut impl RegistryWriteIo,
) -> Result<OpResult, String> {
    let pending = take_plan(id)?;
    let PendingKind::Write {
        request,
        short,
        target,
        before,
    } = pending.kind
    else {
        return Err("Registry plan kind does not match".into());
    };
    let _lease_use = recovery_token
        .map(crate::recovery_lease::LeaseUseGuard::acquire)
        .transpose()?;
    let sid = pending.caller_sid.clone();
    apply_prepared_write(io, &request, &short, &sid, target, &before)
}

// Private execution seam: production uses the exact existing held-key helpers.
// Plan consumption, caller binding and recovery lease checks remain above.
trait RegistryWriteIo {
    type Key;
    fn open(&mut self, short: &str, sid: &str, access: u32) -> Result<Option<Self::Key>, String>;
    fn create(&mut self, short: &str, sid: &str) -> Result<Self::Key, String>;
    fn create_missing(&mut self, short: &str, sid: &str) -> Result<Self::Key, String>;
    fn read_raw(&mut self, key: &Self::Key, name: &str) -> Result<Option<RawValue>, String>;
    fn set_raw(&mut self, key: &Self::Key, name: &str, raw: &RawValue) -> Result<(), String>;
    fn delete_value(&mut self, key: &Self::Key, name: &str) -> std::io::Result<()>;
    fn capture_tree_hash(&mut self, short: &str, sid: &str) -> Result<Option<String>, String>;
    fn delete_tree(&mut self, short: &str, sid: &str) -> Result<(), String>;
}

struct NativeRegistryWriteIo;
impl RegistryWriteIo for NativeRegistryWriteIo {
    type Key = RegKey;
    fn open(&mut self, short: &str, sid: &str, access: u32) -> Result<Option<Self::Key>, String> {
        open(short, sid, access)
    }
    fn create(&mut self, short: &str, sid: &str) -> Result<Self::Key, String> {
        create(short, sid)
    }
    fn create_missing(&mut self, short: &str, sid: &str) -> Result<Self::Key, String> {
        create_with_leaf_policy(short, sid, true)
    }
    fn read_raw(&mut self, key: &Self::Key, name: &str) -> Result<Option<RawValue>, String> {
        read_raw(key, name)
    }
    fn set_raw(&mut self, key: &Self::Key, name: &str, raw: &RawValue) -> Result<(), String> {
        set_raw(key, name, raw)
    }
    fn delete_value(&mut self, key: &Self::Key, name: &str) -> std::io::Result<()> {
        key.delete_value(name)
    }
    fn capture_tree_hash(&mut self, short: &str, sid: &str) -> Result<Option<String>, String> {
        capture_tree_hash(short, sid)
    }
    fn delete_tree(&mut self, short: &str, sid: &str) -> Result<(), String> {
        delete_tree(short, sid)
    }
}

fn apply_prepared_write(
    io: &mut impl RegistryWriteIo,
    request: &WriteRequest,
    short: &str,
    sid: &str,
    target: Option<RawValue>,
    before: &Before,
) -> Result<OpResult, String> {
    request.validate_name()?;
    // Recheck the prepared state before touching anything.
    match (request, before) {
        (
            WriteRequest::SetValue { name, .. } | WriteRequest::DeleteValue { name, .. },
            Before::Value { key_existed, raw },
        ) => {
            let (now_existed, now_raw) = match io.open(short, sid, KEY_READ)? {
                Some(key) => (true, io.read_raw(&key, name.as_deref().unwrap_or(""))?),
                None => (false, None),
            };
            if now_existed != *key_existed || now_raw != *raw {
                return Err("Registry state changed after preparation; review again".into());
            }
        }
        (WriteRequest::DeleteKey { .. }, Before::Key { tree_hash, .. }) => {
            if io.capture_tree_hash(short, sid)? != *tree_hash {
                return Err("Registry state changed after preparation; review again".into());
            }
        }
        (WriteRequest::CreateKey { .. }, Before::Create { existed }) => {
            if io.open(short, sid, KEY_READ)?.is_some() != *existed {
                return Err("Registry state changed after preparation; review again".into());
            }
        }
        _ => return Err("Registry plan state does not match".into()),
    }
    match request {
        WriteRequest::SetValue { name, .. } => {
            let target = target.ok_or("Registry plan is missing its value")?;
            let Before::Value { key_existed, raw } = before else {
                return Err("Registry plan state does not match".into());
            };
            let name = name.as_deref().unwrap_or("");
            let key = match io.open(short, sid, KEY_SET_VALUE)? {
                Some(key) if *key_existed => key,
                None if !*key_existed => io.create_missing(short, sid)?,
                _ => return Err("Registry key changed before writing; review again".into()),
            };
            // The earlier read-only handle can differ from the actual write
            // handle. Recheck the exact held key immediately before mutation.
            if io.read_raw(&key, name)? != *raw {
                return Err("Registry value changed before writing; review again".into());
            }
            if let Err(error) = io.set_raw(&key, name, &target) {
                return Ok(op_error(error));
            }
            match io.read_raw(&key, name) {
                Ok(actual) if actual.as_ref() == Some(&target) => Ok(OpResult {
                    ok: true,
                    error: None,
                }),
                _ => Ok(op_error(
                    "Registry write could not be verified after writing".into(),
                )),
            }
        }
        WriteRequest::DeleteValue { name, .. } => {
            let Before::Value { raw, .. } = before else {
                return Err("Registry plan state does not match".into());
            };
            if raw.is_none() {
                return Ok(op_error(NOT_FOUND_TEXT.into()));
            }
            let name = name.as_deref().unwrap_or("");
            let Some(key) = io.open(short, sid, KEY_SET_VALUE)? else {
                return Ok(op_error(NOT_FOUND_TEXT.into()));
            };
            if io.read_raw(&key, name)? != *raw {
                return Err("Registry value changed before deletion; review again".into());
            }
            match io.delete_value(&key, name) {
                Ok(()) => match io.read_raw(&key, name) {
                    Ok(None) => Ok(OpResult {
                        ok: true,
                        error: None,
                    }),
                    _ => Ok(op_error(
                        "Registry value is still present after deletion".into(),
                    )),
                },
                Err(error) if error.raw_os_error() == Some(2) => {
                    Ok(op_error(NOT_FOUND_TEXT.into()))
                }
                Err(error) => Ok(op_error(error.to_string())),
            }
        }
        WriteRequest::DeleteKey { .. } => {
            let Before::Key { existed, .. } = before else {
                return Err("Registry plan state does not match".into());
            };
            if !existed {
                return Ok(op_error(NOT_FOUND_TEXT.into()));
            }
            if let Err(error) = io.delete_tree(short, sid) {
                return Ok(op_error(error));
            }
            match io.open(short, sid, KEY_READ) {
                Ok(None) => Ok(OpResult {
                    ok: true,
                    error: None,
                }),
                _ => Ok(op_error(
                    "Registry key is still present after deletion".into(),
                )),
            }
        }
        WriteRequest::CreateKey { .. } => {
            let Before::Create { existed } = before else {
                return Err("Registry plan state does not match".into());
            };
            if *existed {
                // The earlier observation confirmed it exists; this request
                // is a no-op and must not recreate a subsequently removed key.
                return Ok(OpResult {
                    ok: true,
                    error: None,
                });
            }
            if let Err(error) = io.create_missing(short, sid) {
                return Ok(op_error(error));
            }
            match io.open(short, sid, KEY_READ) {
                Ok(Some(_)) => Ok(OpResult {
                    ok: true,
                    error: None,
                }),
                _ => Ok(op_error(
                    "Registry key could not be verified after creation".into(),
                )),
            }
        }
    }
}

// --- .reg file form ------------------------------------------------------------
// The serializer writes the Windows Registry Editor 5.00 form reg.exe
// writes: UTF-16LE with BOM, CRLF lines, hex byte lists wrapped with the
// ",\" continuation. The parser accepts that same grammar.

fn escape_reg_string(text: &str) -> String {
    text.replace('\\', "\\\\").replace('"', "\\\"")
}

fn hex_list(bytes: &[u8]) -> String {
    let mut out = String::new();
    for (index, chunk) in bytes.chunks(25).enumerate() {
        if index > 0 {
            out.push_str(",\\\r\n  ");
        }
        out.push_str(
            &chunk
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect::<Vec<_>>()
                .join(","),
        );
    }
    out
}

fn reg_value_rhs(raw: &RawValue) -> String {
    match raw.kind {
        1 => {
            // Quoted text is only safe when it round-trips every original byte.
            // Preserve malformed text, embedded line breaks and extra NULs as hex.
            let text = decode_utf16z(&raw.bytes);
            if !text.contains(['\0', '\r', '\n']) && utf16z(&text) == raw.bytes {
                format!("\"{}\"", escape_reg_string(&text))
            } else {
                format!("hex(1):{}", hex_list(&raw.bytes))
            }
        }
        4 if raw.bytes.len() == 4 => format!(
            "dword:{:08x}",
            u32::from_le_bytes(raw.bytes.as_slice().try_into().expect("length checked"))
        ),
        2 => format!("hex(2):{}", hex_list(&raw.bytes)),
        3 => format!("hex:{}", hex_list(&raw.bytes)),
        7 => format!("hex(7):{}", hex_list(&raw.bytes)),
        11 => format!("hex(b):{}", hex_list(&raw.bytes)),
        0 => format!("hex(0):{}", hex_list(&raw.bytes)),
        kind => format!("hex({kind:x}):{}", hex_list(&raw.bytes)),
    }
}

/// Serializes one key tree to .reg text. Returns (text, key count, value
/// count). The root must exist.
fn export_tree(short: &str, sid: &str) -> Result<(String, usize, usize), String> {
    let display_root = export_display_root(short)?;
    let key = open(short, sid, KEY_READ)?.ok_or(NOT_FOUND_TEXT)?;
    export_held_tree(&key, &display_root, MAX_EXPORT_BYTES)
}

fn export_display_root(short: &str) -> Result<String, String> {
    let (hive, rest) = split_key(short)?;
    Ok(format!(
        "{}\\{rest}",
        if hive == "HKLM" {
            "HKEY_LOCAL_MACHINE"
        } else {
            "HKEY_CURRENT_USER"
        }
    ))
}

fn append_export_line(text: &mut String, line: &str, limit: usize) -> Result<(), String> {
    if text
        .len()
        .checked_add(line.len())
        .and_then(|n| n.checked_add(2))
        .is_none_or(|n| n > limit)
    {
        return Err("Registry export is too large".into());
    }
    text.push_str(line);
    text.push_str("\r\n");
    Ok(())
}

/// Walk children relative to their held parent, refusing missing or linked
/// children instead of treating the resulting partial backup as complete.
/// The size cap bounds accumulated UTF-8 text, not total process memory.
fn export_held_tree(
    root: &RegKey,
    display_root: &str,
    limit: usize,
) -> Result<(String, usize, usize), String> {
    fn walk(
        key: &RegKey,
        display: &str,
        text: &mut String,
        counts: &mut (usize, usize),
        limit: usize,
        depth: usize,
    ) -> Result<(), String> {
        // A conservative cap on stack use, independent of the total key cap.
        if depth > 256 {
            return Err("Registry key tree is too deep to export".into());
        }
        if display.contains(['\r', '\n', '\0']) {
            return Err("Registry key name cannot be exported safely".into());
        }
        no_link(key)?;
        counts.0 += 1;
        if counts.0 > MAX_TREE_KEYS {
            return Err("Registry key tree is too large to export".into());
        }
        append_export_line(text, &format!("[{display}]"), limit)?;
        // Do not allocate a second 64 MiB of raw data when little space is left.
        let remaining = limit.saturating_sub(text.len());
        let mut values = enum_raw_values_limited(key, remaining)?;
        values.sort_by(|a, b| {
            let rank = |name: &str| if name.is_empty() { 0 } else { 1 };
            rank(&a.0)
                .cmp(&rank(&b.0))
                .then_with(|| a.0.to_lowercase().cmp(&b.0.to_lowercase()))
                .then_with(|| a.0.cmp(&b.0))
        });
        for (name, raw) in &values {
            counts.1 += 1;
            if counts.1 > MAX_TREE_VALUES {
                return Err("Registry key tree holds too many values to export".into());
            }
            if name.contains(['\r', '\n', '\0']) {
                return Err("Registry value name cannot be exported safely".into());
            }
            let lhs = if name.is_empty() {
                "@".to_string()
            } else {
                format!("\"{}\"", escape_reg_string(name))
            };
            append_export_line(text, &format!("{lhs}={}", reg_value_rhs(raw)), limit)?;
        }
        drop(values);
        append_export_line(text, "", limit)?;
        let mut subkeys = enum_subkey_names(key)?;
        subkeys.sort_by(|a, b| {
            a.to_lowercase()
                .cmp(&b.to_lowercase())
                .then_with(|| a.cmp(b))
        });
        for name in subkeys {
            let child = key
                .open_subkey_with_options_flags(
                    &name,
                    REG_OPTION_OPEN_LINK,
                    KEY_READ | KEY_WOW64_64KEY,
                )
                .map_err(|e| format!("Registry child changed or cannot be opened: {e}"))?;
            walk(
                &child,
                &format!("{display}\\{name}"),
                text,
                counts,
                limit,
                depth + 1,
            )?;
        }
        Ok(())
    }

    let mut text = String::new();
    append_export_line(&mut text, "Windows Registry Editor Version 5.00", limit)?;
    append_export_line(&mut text, "", limit)?;
    let mut counts = (0usize, 0usize);
    walk(root, display_root, &mut text, &mut counts, limit, 0)?;
    Ok((text, counts.0, counts.1))
}

struct RegSection {
    path: String,
    delete: bool,
    values: Vec<(String, Option<RawValue>)>,
}

fn unescape_reg_string(text: &str) -> Result<String, String> {
    let mut out = String::new();
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('\\') => out.push('\\'),
            Some('"') => out.push('"'),
            Some(other) => {
                out.push('\\');
                out.push(other);
            }
            None => return Err("Trailing backslash in registry string".into()),
        }
    }
    Ok(out)
}

fn parse_reg_data(text: &str) -> Result<Option<RawValue>, String> {
    let text = text.trim();
    if text == "-" {
        return Ok(None);
    }
    if text.starts_with('"') {
        if text.len() < 2 || !text.ends_with('"') {
            return Err("Unsupported registry value syntax".into());
        }
        let inner = unescape_reg_string(&text[1..text.len() - 1])?;
        return Ok(Some(RawValue {
            kind: 1,
            bytes: utf16z(&inner),
        }));
    }
    if let Some(hex) = text.to_lowercase().strip_prefix("dword:") {
        let value =
            u32::from_str_radix(hex.trim(), 16).map_err(|_| "Unsupported registry value syntax")?;
        return Ok(Some(RawValue {
            kind: 4,
            bytes: value.to_le_bytes().to_vec(),
        }));
    }
    if let Some(rest) = text.to_lowercase().strip_prefix("hex") {
        let (kind, list) = match rest.strip_prefix('(') {
            Some(inner) => {
                let (kind_text, list) = inner
                    .split_once(')')
                    .ok_or("Unsupported registry value syntax")?;
                let kind = u32::from_str_radix(kind_text, 16)
                    .map_err(|_| "Unsupported registry value syntax")?;
                let list = list
                    .strip_prefix(':')
                    .ok_or("Unsupported registry value syntax")?;
                (kind, list)
            }
            None => {
                let list = rest
                    .strip_prefix(':')
                    .ok_or("Unsupported registry value syntax")?;
                (3, list)
            }
        };
        let mut bytes = Vec::new();
        for part in list.split(',') {
            let part = part.trim();
            if part.is_empty() {
                continue;
            }
            bytes.push(
                u8::from_str_radix(part, 16).map_err(|_| "Unsupported registry value syntax")?,
            );
            if bytes.len() > MAX_QUERY_VALUE_BYTES {
                return Err("Registry value is too large to import".into());
            }
        }
        return Ok(Some(RawValue { kind, bytes }));
    }
    Err("Unsupported registry value syntax".into())
}

/// Split the first '=' outside a quoted value name. This is also used to
/// recognize real hex assignments before accepting a physical continuation.
fn split_reg_assignment(line: &str) -> Result<(&str, &str), String> {
    let mut in_quotes = false;
    let mut escaped = false;
    for (index, c) in line.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        match c {
            '\\' if in_quotes => escaped = true,
            '"' => in_quotes = !in_quotes,
            '=' if !in_quotes => return Ok((&line[..index], &line[index + 1..])),
            _ => {}
        }
    }
    Err("Unsupported registry value syntax".into())
}

fn parse_reg_logical_line(
    line: &str,
    header_seen: &mut bool,
    sections: &mut Vec<RegSection>,
    value_count: &mut usize,
) -> Result<(), String> {
    let line = line.trim();
    if !*header_seen {
        if line.is_empty() {
            return Ok(());
        }
        if line != "Windows Registry Editor Version 5.00" {
            return Err("Unsupported registry export".into());
        }
        *header_seen = true;
        return Ok(());
    }
    if line.is_empty() || line.starts_with(';') {
        return Ok(());
    }
    if line.starts_with('[') {
        if !line.ends_with(']') || line.len() < 3 {
            return Err("Malformed registry key header".into());
        }
        let inner = &line[1..line.len() - 1];
        let (delete, path) = match inner.strip_prefix('-') {
            Some(path) => (true, path.to_string()),
            None => (false, inner.to_string()),
        };
        short_key(&path)?;
        if sections.len() >= MAX_IMPORT_SECTIONS {
            return Err("Registry file holds too many keys".into());
        }
        sections.push(RegSection {
            path,
            delete,
            values: Vec::new(),
        });
        return Ok(());
    }
    let section = sections.last_mut().ok_or("Registry value before any key")?;
    let (lhs, rhs) = split_reg_assignment(line)?;
    let name = if lhs == "@" {
        String::new()
    } else if lhs.starts_with('"') && lhs.ends_with('"') && lhs.len() >= 2 {
        unescape_reg_string(&lhs[1..lhs.len() - 1])?
    } else {
        return Err("Unsupported registry value syntax".into());
    };
    validate_value_name(&name)?;
    if *value_count >= MAX_TREE_VALUES {
        return Err("Registry file holds too many values".into());
    }
    let value = parse_reg_data(rhs)?;
    section.values.push((name, value));
    *value_count += 1;
    Ok(())
}

fn parse_reg_text(text: &str) -> Result<Vec<RegSection>, String> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut sections = Vec::new();
    let mut header_seen = false;
    let mut value_count = 0usize;
    // Retain only one pending hex assignment rather than collecting every
    // physical line into a second copy. A comment ending in a backslash must
    // never swallow the next key header and retarget its following values.
    let mut pending: Option<String> = None;
    for raw_line in text.lines() {
        let line = raw_line.trim_end();
        if let Some(mut current) = pending.take() {
            let part = line.trim_start();
            if part.is_empty() || part.starts_with([';', '[']) {
                return Err("Malformed registry hex continuation".into());
            }
            if let Some(chunk) = part.strip_suffix('\\') {
                if !chunk.ends_with(',') {
                    return Err("Malformed registry hex continuation".into());
                }
                current.push_str(chunk);
                pending = Some(current);
            } else {
                current.push_str(part);
                parse_reg_logical_line(
                    &current,
                    &mut header_seen,
                    &mut sections,
                    &mut value_count,
                )?;
            }
            continue;
        }
        let line = line.trim();
        if header_seen && line.ends_with(",\\") && !line.starts_with([';', '[']) {
            let (_, rhs) = split_reg_assignment(line)?;
            let prefix = rhs.trim().get(..4).unwrap_or("");
            if !prefix.eq_ignore_ascii_case("hex:") && !prefix.eq_ignore_ascii_case("hex(") {
                return Err("Malformed registry hex continuation".into());
            }
            pending = Some(line.strip_suffix('\\').expect("checked suffix").to_string());
            continue;
        }
        parse_reg_logical_line(line, &mut header_seen, &mut sections, &mut value_count)?;
    }
    if pending.is_some() {
        return Err("Unfinished registry hex continuation".into());
    }
    if !header_seen || sections.is_empty() {
        return Err("Incomplete registry export".into());
    }
    Ok(sections)
}

fn decode_reg_bytes(bytes: &[u8]) -> Result<String, String> {
    let text = if bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]) {
        if !bytes.len().is_multiple_of(2) {
            return Err("Invalid UTF-16 registry export".into());
        }
        let little = bytes[0] == 0xff;
        let words: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| {
                if little {
                    u16::from_le_bytes([pair[0], pair[1]])
                } else {
                    u16::from_be_bytes([pair[0], pair[1]])
                }
            })
            .collect();
        String::from_utf16(&words).map_err(|_| "Invalid UTF-16 registry export")?
    } else {
        String::from_utf8(
            bytes
                .strip_prefix(&[0xef, 0xbb, 0xbf])
                .unwrap_or(bytes)
                .to_vec(),
        )
        .map_err(|_| "Invalid UTF-8 registry export")?
    };
    if text.contains('\0') {
        return Err("Ambiguous registry export encoding".into());
    }
    Ok(text)
}

/// Segment-wise "at or under" test. A CurrentControlSet alias is not proof
/// that an explicitly numbered ControlSet is the approved target. Exports
/// produced by this app retain the requested path spelling; mismatched legacy
/// aliases are refused rather than silently broadening the import scope.
fn key_within(section: &str, target: &str) -> Result<bool, String> {
    let segments = |path: &str| -> Result<Vec<String>, String> {
        let (hive, rest) = split_key(path)?;
        let mut out = vec![hive];
        out.extend(rest.split('\\').map(|part| part.to_lowercase()));
        Ok(out)
    };
    let section_parts = segments(section)?;
    let target_parts = segments(target)?;
    if section_parts.len() < target_parts.len() {
        return Ok(false);
    }
    Ok(section_parts.iter().zip(&target_parts).all(|(a, b)| a == b))
}

// --- registry_export / registry_import -----------------------------------------

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FileRequest {
    pub key: String,
    pub file: String,
}

/// Export and import files are evidence inside the app's own data folder:
/// the checked-path guard plus a data-root containment test, never a free
/// path anywhere on disk.
fn validate_reg_file(file: &str, data_root: &Path) -> Result<PathBuf, String> {
    crate::security::checked_path(file)?;
    if !file.to_ascii_lowercase().ends_with(".reg") {
        return Err("Registry files must use the .reg extension".into());
    }
    let path = PathBuf::from(file);
    let parent = path.parent().ok_or("Invalid registry file path")?;
    let canonical_parent = parent
        .canonicalize()
        .map_err(|e| format!("Registry file folder is unavailable: {e}"))?;
    let canonical_root = data_root
        .canonicalize()
        .map_err(|e| format!("Application data folder is unavailable: {e}"))?;
    let parent_text = canonical_parent.to_string_lossy().to_lowercase();
    let root_text = canonical_root.to_string_lossy().to_lowercase();
    if parent_text != root_text && !parent_text.starts_with(&(root_text + "\\")) {
        return Err("Registry files must stay inside the Purgeon data folder".into());
    }
    Ok(path)
}

/// Refuse a backup larger than our own importer accepts. Count UTF-16LE
/// payload bytes including the BOM, before allocating the encoded file.
fn encode_backup_text(text: &str, limit: usize) -> Result<Vec<u8>, String> {
    let size = text
        .encode_utf16()
        .count()
        .checked_mul(2)
        .and_then(|value| value.checked_add(2))
        .filter(|value| *value <= limit)
        .ok_or("Registry backup would exceed the supported import limit")?;
    let mut bytes = Vec::with_capacity(size);
    bytes.extend_from_slice(&[0xff, 0xfe]);
    for word in text.encode_utf16() {
        bytes.extend_from_slice(&word.to_le_bytes());
    }
    Ok(bytes)
}

pub fn prepare_export(request: FileRequest, data_root: &Path) -> Result<PlanView, String> {
    prepare_export_with_observation(request, data_root, export_tree)
}

// Only the private read observation is substituted in the fixture; checked
// destination selection, encoding limits and plan storage remain actual.
fn prepare_export_with_observation(
    request: FileRequest,
    data_root: &Path,
    observe: impl FnOnce(&str, &str) -> Result<(String, usize, usize), String>,
) -> Result<PlanView, String> {
    let sid = broker::current_sid()?;
    let file = validate_reg_file(&request.file, data_root)?;
    let destination = crate::atomic_file::RegistryExportDestination::selected(file, data_root)?;
    let short = short_key(&request.key)?;
    let (text, keys, values) = observe(&short, &sid)?;
    let bytes = encode_backup_text(&text, MAX_IMPORT_BYTES)?;
    let summary = format!(
        "Export {keys} key(s) and {values} value(s) from {}",
        request.key
    );
    let id = store_plan(Pending {
        kind: PendingKind::Export { destination, bytes },
        caller_sid: sid,
        prepared: Instant::now(),
    })?;
    Ok(PlanView {
        id,
        summary,
        prior: None,
    })
}

pub fn execute_export(id: &str) -> Result<OpResult, String> {
    let pending = take_plan(id)?;
    let PendingKind::Export { destination, bytes } = pending.kind else {
        return Err("Registry plan kind does not match".into());
    };
    match destination.write_bytes(&bytes) {
        Ok(()) => Ok(OpResult {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(op_error(error.to_string())),
    }
}

fn read_import_bytes(reader: impl std::io::Read) -> Result<Vec<u8>, String> {
    use std::io::Read;
    // The extra byte detects growth even if an earlier metadata length was
    // within the limit. The reader is bounded before allocating/reading data.
    let mut bytes = Vec::new();
    reader
        .take((MAX_IMPORT_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > MAX_IMPORT_BYTES {
        return Err("Registry file is too large to import".into());
    }
    Ok(bytes)
}

fn read_import_file(file: &str) -> Result<Vec<u8>, String> {
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    crate::security::checked_path(file)?;
    let input = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .custom_flags(0x0020_0000) // FILE_FLAG_OPEN_REPARSE_POINT
        .open(file)
        .map_err(|e| e.to_string())?;
    let metadata = input.metadata().map_err(|e| e.to_string())?;
    if !metadata.is_file() || metadata.file_attributes() & 0x400 != 0 {
        return Err("Registry import source is not an ordinary file".into());
    }
    // checked_path already validates the extended local-drive spelling. The
    // existing handle verifier compares its plain path representation.
    let expected = file.strip_prefix(r"\\?\").unwrap_or(file);
    crate::security::verify_handle_path(&input, expected)?;
    if metadata.len() > MAX_IMPORT_BYTES as u64 {
        return Err("Registry file is too large to import".into());
    }
    read_import_bytes(input)
}

fn recheck_import_file(file: &str, prepared_hash: &str) -> Result<(), String> {
    let bytes = read_import_file(file)?;
    if typed_hash(&bytes) != prepared_hash {
        return Err("Registry file changed after preparation; review again".into());
    }
    Ok(())
}

pub fn prepare_import(request: FileRequest, data_root: &Path) -> Result<PlanView, String> {
    let sid = broker::current_sid()?;
    let file = validate_reg_file(&request.file, data_root)?;
    // Validate the target path form; sections carry their own paths.
    short_key(&request.key)?;
    let bytes = read_import_file(file.to_str().ok_or("Invalid registry file path")?)?;
    let text = decode_reg_bytes(&bytes)?;
    let sections = parse_reg_text(&text)?;
    for section in &sections {
        if !key_within(&section.path, &request.key)? {
            return Err("Registry file contents differ from the approved target key".into());
        }
        // Reject the entire plan before execution could modify an earlier
        // section and only then reach this protected tree deletion.
        if section.delete && is_protected_key(&section.path) {
            return Err("Protected Windows key, left in place".into());
        }
        // Use the exact same closed raw-value policy as the writer, while
        // still in read-only preparation. A bad later value cannot authorize
        // an otherwise valid first write.
        for raw in section
            .values
            .iter()
            .filter_map(|(_, value)| value.as_ref())
        {
            writable_raw_type(raw)?;
        }
    }
    let summary = format!(
        "Import {} key section(s) into {}",
        sections.len(),
        request.key
    );
    let id = store_plan(Pending {
        kind: PendingKind::Import {
            file: file.to_string_lossy().into_owned(),
            file_hash: typed_hash(&bytes),
            sections,
        },
        caller_sid: sid,
        prepared: Instant::now(),
    })?;
    Ok(PlanView {
        id,
        summary,
        prior: None,
    })
}

pub fn execute_import(id: &str, recovery_token: Option<&str>) -> Result<OpResult, String> {
    execute_import_with_io(id, recovery_token, &mut NativeRegistryWriteIo)
}

// Only the private effect boundary is interchangeable. Plan consumption,
// caller identity, lease validation and file verification are unchanged.
fn execute_import_with_io(
    id: &str,
    recovery_token: Option<&str>,
    io: &mut impl RegistryWriteIo,
) -> Result<OpResult, String> {
    let pending = take_plan(id)?;
    let PendingKind::Import {
        file,
        file_hash,
        sections,
        ..
    } = pending.kind
    else {
        return Err("Registry plan kind does not match".into());
    };
    let _lease_use = recovery_token
        .map(crate::recovery_lease::LeaseUseGuard::acquire)
        .transpose()?;
    let sid = pending.caller_sid.clone();
    recheck_import_file(&file, &file_hash)?;
    apply_import_sections(io, &sections, &sid)
}

// An import can leave a partially applied tree even when an individual
// mutation reports failure. Never imply rollback or safe automatic retry.
fn import_partial(error: String) -> OpResult {
    op_error(format!(
        "{error}. Registry import outcome uncertain; may be partially applied; review state before retrying"
    ))
}

// Same private IO boundary as the single-write path. The one-shot plan,
// recovery lease and bounded file recheck remain above this function.
fn apply_import_sections(
    io: &mut impl RegistryWriteIo,
    sections: &[RegSection],
    sid: &str,
) -> Result<OpResult, String> {
    // Reassert the lexical and protected-delete gates for the entire
    // prepared plan before any effect. Preparation already enforces scope
    // and the closed raw-type/size policy for every value.
    let mut shorts = Vec::with_capacity(sections.len());
    for section in sections {
        shorts.push(short_key(&section.path)?);
        if section.delete && is_protected_key(&section.path) {
            return Ok(op_error("Protected Windows key, left in place".into()));
        }
        for (name, _) in &section.values {
            validate_value_name(name)?;
        }
    }
    let mut attempted = false;
    for (section, short) in sections.iter().zip(shorts.iter()) {
        if section.delete {
            let exists = match io.open(short, sid, KEY_READ) {
                Ok(key) => key.is_some(),
                Err(error) if attempted => return Ok(import_partial(error)),
                Err(error) => return Err(error),
            };
            if exists {
                attempted = true;
                if let Err(error) = io.delete_tree(short, sid) {
                    return Ok(import_partial(error));
                }
                if !matches!(io.open(short, sid, KEY_READ), Ok(None)) {
                    return Ok(import_partial(
                        "Registry key deletion could not be verified".into(),
                    ));
                }
            }
            continue;
        }
        // Creation may mutate even if it subsequently reports failure.
        attempted = true;
        let key = match io.create(short, sid) {
            Ok(key) => key,
            Err(error) => return Ok(import_partial(error)),
        };
        if section.values.is_empty() && !matches!(io.open(short, sid, KEY_READ), Ok(Some(_))) {
            return Ok(import_partial(
                "Registry key creation could not be verified".into(),
            ));
        }
        for (name, value) in &section.values {
            let outcome = match value {
                Some(raw) => io.set_raw(&key, name, raw),
                None => match io.delete_value(&key, name) {
                    Ok(()) => Ok(()),
                    Err(error) if error.raw_os_error() == Some(2) => Ok(()),
                    Err(error) => Err(error.to_string()),
                },
            };
            if let Err(error) = outcome {
                return Ok(import_partial(error));
            }
            // Observe each requested value immediately on the exact opened
            // key. Later sections may intentionally change the same value;
            // this is not a final tree snapshot or a transaction.
            match io.read_raw(&key, name) {
                Ok(actual) if actual.as_ref() == value.as_ref() => {}
                _ => {
                    return Ok(import_partial(
                        "Registry value import could not be verified".into(),
                    ));
                }
            }
        }
    }
    Ok(OpResult {
        ok: true,
        error: None,
    })
}

// --- service_config -------------------------------------------------------------
// The Service Control Manager operations sc.exe performed for the core:
// start-mode changes (with the delayed-auto flag) and service deletion.
// The mode set is closed; the caller cannot name an arbitrary start type.

#[derive(Clone, Debug, Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ServiceRequest {
    SetStartMode { name: String, mode: String },
    Delete { name: String },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ServiceAction {
    SetStartMode { start_type: u32, delayed: bool },
    Delete,
}

const SC_MANAGER_CONNECT: u32 = 0x0001;
const SERVICE_QUERY_CONFIG: u32 = 0x0001;
const SERVICE_CHANGE_CONFIG: u32 = 0x0002;
const SERVICE_DELETE: u32 = 0x0001_0000;
const SERVICE_NO_CHANGE: u32 = 0xffff_ffff;

#[repr(C)]
struct QueryServiceConfigW {
    service_type: u32,
    start_type: u32,
    error_control: u32,
    binary_path_name: *mut u16,
    load_order_group: *mut u16,
    tag_id: u32,
    dependencies: *mut u16,
    service_start_name: *mut u16,
    display_name: *mut u16,
}

#[repr(C)]
struct ServiceDelayedAutoStartInfo {
    delayed_auto_start: i32,
}

#[link(name = "advapi32")]
extern "system" {
    fn OpenSCManagerW(machine: *const u16, database: *const u16, access: u32) -> *mut c_void;
    fn OpenServiceW(manager: *mut c_void, name: *const u16, access: u32) -> *mut c_void;
    fn CloseServiceHandle(handle: *mut c_void) -> i32;
    fn QueryServiceConfigW(
        service: *mut c_void,
        config: *mut QueryServiceConfigW,
        size: u32,
        needed: *mut u32,
    ) -> i32;
    fn QueryServiceConfig2W(
        service: *mut c_void,
        level: u32,
        buffer: *mut u8,
        size: u32,
        needed: *mut u32,
    ) -> i32;
    fn ChangeServiceConfigW(
        service: *mut c_void,
        service_type: u32,
        start_type: u32,
        error_control: u32,
        binary_path: *const u16,
        load_order_group: *const u16,
        tag_id: *mut u32,
        dependencies: *const u16,
        start_name: *const u16,
        password: *const u16,
        display_name: *const u16,
    ) -> i32;
    fn ChangeServiceConfig2W(service: *mut c_void, level: u32, info: *mut c_void) -> i32;
    fn DeleteService(service: *mut c_void) -> i32;
}

struct ScHandle(*mut c_void);

impl Drop for ScHandle {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { CloseServiceHandle(self.0) };
        }
    }
}

fn open_manager(access: u32) -> Result<ScHandle, std::io::Error> {
    let handle = unsafe { OpenSCManagerW(std::ptr::null(), std::ptr::null(), access) };
    if handle.is_null() {
        return Err(std::io::Error::last_os_error());
    }
    Ok(ScHandle(handle))
}

fn validate_service_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.encode_utf16().count() > 256 || name.contains(['\0', '\\', '/']) {
        return Err("Invalid service name".into());
    }
    Ok(())
}

fn open_service(manager: &ScHandle, name: &str, access: u32) -> Result<ScHandle, std::io::Error> {
    validate_service_name(name)
        .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidInput, error))?;
    let wide_name = wide(name);
    let handle = unsafe { OpenServiceW(manager.0, wide_name.as_ptr(), access) };
    if handle.is_null() {
        return Err(std::io::Error::last_os_error());
    }
    Ok(ScHandle(handle))
}

fn query_start_mode(service: &ScHandle) -> Result<String, String> {
    query_start_mode_with(
        |buffer, size, needed| {
            let pointer = buffer.map_or(std::ptr::null_mut(), |words| words.as_mut_ptr().cast());
            let ok = unsafe { QueryServiceConfigW(service.0, pointer, size, needed) };
            if ok == 0 {
                Err(std::io::Error::last_os_error())
            } else {
                Ok(())
            }
        },
        || {
            let mut info = ServiceDelayedAutoStartInfo {
                delayed_auto_start: 0,
            };
            let mut needed = 0;
            let ok = unsafe {
                QueryServiceConfig2W(
                    service.0,
                    3,
                    &mut info as *mut ServiceDelayedAutoStartInfo as *mut u8,
                    std::mem::size_of::<ServiceDelayedAutoStartInfo>() as u32,
                    &mut needed,
                )
            };
            if ok == 0 {
                Err(std::io::Error::last_os_error())
            } else {
                Ok(info.delayed_auto_start != 0)
            }
        },
    )
}

/// A failed delayed-auto query is not evidence of ordinary automatic start.
/// Use an aligned buffer sized for the complete SDK structure and reject
/// unknown/failed observations before preparing any SCM mutation.
fn query_start_mode_with(
    mut query: impl FnMut(Option<&mut [usize]>, u32, &mut u32) -> Result<(), std::io::Error>,
    query_delayed: impl FnOnce() -> Result<bool, std::io::Error>,
) -> Result<String, String> {
    let mut needed = 0;
    match query(None, 0, &mut needed) {
        Err(error) if error.raw_os_error() == Some(122) => {}
        Err(error) => return Err(error.to_string()),
        Ok(()) => return Err("Service configuration size was not established".into()),
    }
    if needed < std::mem::size_of::<QueryServiceConfigW>() as u32 || needed > 1024 * 1024 {
        return Err("Service configuration size is invalid".into());
    }
    let mut buffer = vec![0usize; (needed as usize).div_ceil(std::mem::size_of::<usize>())];
    query(Some(&mut buffer), needed, &mut needed).map_err(|error| error.to_string())?;
    // The SDK structure is aligned by the pointer-sized words above. Read
    // only the fixed numeric field; never dereference returned string pointers.
    let start_type = unsafe {
        std::ptr::addr_of!((*buffer.as_ptr().cast::<QueryServiceConfigW>()).start_type).read()
    };
    match start_type {
        0 | 1 | 3 | 4 => Ok(service_mode_name(start_type, false)),
        2 => {
            let delayed = query_delayed().map_err(|error| {
                format!("Service delayed start mode could not be verified: {error}")
            })?;
            Ok(service_mode_name(start_type, delayed))
        }
        _ => Err("Unknown service start type".into()),
    }
}

fn parse_service_action(request: &ServiceRequest) -> Result<(String, ServiceAction), String> {
    match request {
        ServiceRequest::SetStartMode { name, mode } => {
            validate_service_name(name)?;
            let action = match mode.as_str() {
                "boot" => ServiceAction::SetStartMode {
                    start_type: 0,
                    delayed: false,
                },
                "system" => ServiceAction::SetStartMode {
                    start_type: 1,
                    delayed: false,
                },
                "auto" => ServiceAction::SetStartMode {
                    start_type: 2,
                    delayed: false,
                },
                "delayed-auto" => ServiceAction::SetStartMode {
                    start_type: 2,
                    delayed: true,
                },
                "demand" => ServiceAction::SetStartMode {
                    start_type: 3,
                    delayed: false,
                },
                "disabled" => ServiceAction::SetStartMode {
                    start_type: 4,
                    delayed: false,
                },
                _ => return Err(format!("Unsupported service start mode: {mode}")),
            };
            Ok((name.clone(), action))
        }
        ServiceRequest::Delete { name } => {
            validate_service_name(name)?;
            Ok((name.clone(), ServiceAction::Delete))
        }
    }
}

// The SCM status decisions must use the native numeric code, not the
// localized display message or digits embedded in an unrelated error.
const ERROR_SERVICE_DOES_NOT_EXIST: i32 = 1060;
const ERROR_SERVICE_MARKED_FOR_DELETE: i32 = 1072;

trait ServiceIo {
    type Manager;
    type Service;
    fn open_manager(&mut self, access: u32) -> Result<Self::Manager, std::io::Error>;
    fn open_service(
        &mut self,
        manager: &Self::Manager,
        name: &str,
        access: u32,
    ) -> Result<Self::Service, std::io::Error>;
    fn query_start_mode(&mut self, service: &Self::Service) -> Result<String, String>;
    fn change_start_type(
        &mut self,
        service: &Self::Service,
        start_type: u32,
    ) -> Result<(), std::io::Error>;
    fn change_delayed_start(
        &mut self,
        service: &Self::Service,
        delayed: bool,
    ) -> Result<(), std::io::Error>;
    fn delete(&mut self, service: &Self::Service) -> Result<(), std::io::Error>;
}

struct NativeServiceIo;
impl ServiceIo for NativeServiceIo {
    type Manager = ScHandle;
    type Service = ScHandle;
    fn open_manager(&mut self, access: u32) -> Result<ScHandle, std::io::Error> {
        open_manager(access)
    }
    fn open_service(
        &mut self,
        manager: &ScHandle,
        name: &str,
        access: u32,
    ) -> Result<ScHandle, std::io::Error> {
        open_service(manager, name, access)
    }
    fn query_start_mode(&mut self, service: &ScHandle) -> Result<String, String> {
        query_start_mode(service)
    }
    fn change_start_type(
        &mut self,
        service: &ScHandle,
        start_type: u32,
    ) -> Result<(), std::io::Error> {
        let ok = unsafe {
            ChangeServiceConfigW(
                service.0,
                SERVICE_NO_CHANGE,
                start_type,
                SERVICE_NO_CHANGE,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
            )
        };
        if ok == 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(())
    }
    fn change_delayed_start(
        &mut self,
        service: &ScHandle,
        delayed: bool,
    ) -> Result<(), std::io::Error> {
        let mut info = ServiceDelayedAutoStartInfo {
            delayed_auto_start: if delayed { 1 } else { 0 },
        };
        let ok = unsafe {
            ChangeServiceConfig2W(
                service.0,
                3,
                &mut info as *mut ServiceDelayedAutoStartInfo as *mut c_void,
            )
        };
        if ok == 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(())
    }
    fn delete(&mut self, service: &ScHandle) -> Result<(), std::io::Error> {
        let ok = unsafe { DeleteService(service.0) };
        if ok == 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(())
    }
}

fn observe_service<I: ServiceIo>(
    io: &mut I,
    manager: &I::Manager,
    name: &str,
) -> Result<(bool, Option<String>), String> {
    match io.open_service(manager, name, SERVICE_QUERY_CONFIG) {
        Ok(service) => Ok((true, Some(io.query_start_mode(&service)?))),
        Err(error) if error.raw_os_error() == Some(ERROR_SERVICE_DOES_NOT_EXIST) => {
            Ok((false, None))
        }
        Err(error) => Err(error.to_string()),
    }
}

pub fn prepare_service(request: ServiceRequest) -> Result<PlanView, String> {
    prepare_service_with_io(request, &mut NativeServiceIo)
}

fn prepare_service_with_io(
    request: ServiceRequest,
    io: &mut impl ServiceIo,
) -> Result<PlanView, String> {
    let (name, action) = parse_service_action(&request)?;
    let sid = broker::current_sid()?;
    let manager = io
        .open_manager(SC_MANAGER_CONNECT)
        .map_err(|error| error.to_string())?;
    let (existed, before_mode) = observe_service(io, &manager, &name)?;
    let summary = match &action {
        ServiceAction::SetStartMode { .. } => {
            format!("Set the start mode of service {name}")
        }
        ServiceAction::Delete => format!("Delete service {name}"),
    };
    let id = store_plan(Pending {
        kind: PendingKind::Service {
            name,
            action,
            before_mode: before_mode.clone(),
            existed,
        },
        caller_sid: sid,
        prepared: Instant::now(),
    })?;
    Ok(PlanView {
        id,
        summary,
        prior: Some(PriorView {
            key_existed: existed,
            value_existed: None,
            value_kind: before_mode.as_ref().map(|_| "ServiceStartMode".to_string()),
            data: before_mode,
        }),
    })
}

pub fn execute_service(id: &str, recovery_token: Option<&str>) -> Result<OpResult, String> {
    execute_service_with_io(id, recovery_token, &mut NativeServiceIo)
}

fn execute_service_with_io(
    id: &str,
    recovery_token: Option<&str>,
    io: &mut impl ServiceIo,
) -> Result<OpResult, String> {
    let pending = take_plan(id)?;
    let PendingKind::Service {
        name,
        action,
        before_mode,
        existed,
    } = pending.kind
    else {
        return Err("Registry plan kind does not match".into());
    };
    let _lease_use = recovery_token
        .map(crate::recovery_lease::LeaseUseGuard::acquire)
        .transpose()?;
    apply_service(io, &name, action, existed, before_mode)
}

// This private decision function receives only the consumed prepared state.
// No SCM mutation is performed until the exact prepared state is observed again.
fn apply_service(
    io: &mut impl ServiceIo,
    name: &str,
    action: ServiceAction,
    existed: bool,
    before_mode: Option<String>,
) -> Result<OpResult, String> {
    let manager = io
        .open_manager(SC_MANAGER_CONNECT)
        .map_err(|error| error.to_string())?;
    let (now_existed, now_mode) = observe_service(io, &manager, name)?;
    if now_existed != existed || now_mode != before_mode {
        return Err("Service state changed after preparation; review again".into());
    }
    if !existed {
        return Ok(op_error(
            "The specified service does not exist as an installed service. (os error 1060)".into(),
        ));
    }
    match action {
        ServiceAction::SetStartMode {
            start_type,
            delayed,
        } => {
            let service =
                match io.open_service(&manager, name, SERVICE_CHANGE_CONFIG | SERVICE_QUERY_CONFIG)
                {
                    Ok(service) => service,
                    Err(error) => return Ok(op_error(error.to_string())),
                };
            if Some(io.query_start_mode(&service)?) != before_mode {
                return Err("Service state changed before configuration; review again".into());
            }
            if let Err(error) = io.change_start_type(&service, start_type) {
                return Ok(op_error(error.to_string()));
            }
            if let Err(error) = io.change_delayed_start(&service, delayed) {
                return Ok(op_error(format!(
                    "Service start mode may have changed, but delayed-start configuration failed: {error}. Review before retrying."
                )));
            }
            match io.query_start_mode(&service) {
                Ok(mode) if mode == service_mode_name(start_type, delayed) => Ok(OpResult {
                    ok: true,
                    error: None,
                }),
                _ => Ok(op_error(
                    "Service start mode could not be verified after the change".into(),
                )),
            }
        }
        ServiceAction::Delete => {
            let service =
                match io.open_service(&manager, name, SERVICE_DELETE | SERVICE_QUERY_CONFIG) {
                    Ok(service) => service,
                    Err(error) => return Ok(op_error(error.to_string())),
                };
            if Some(io.query_start_mode(&service)?) != before_mode {
                return Err("Service state changed before deletion; review again".into());
            }
            if let Err(error) = io.delete(&service) {
                // A genuine MARKED_FOR_DELETE means the request was accepted
                // earlier. It does not establish that the SCM has finalized it.
                if error.raw_os_error() == Some(ERROR_SERVICE_MARKED_FOR_DELETE) {
                    return Ok(OpResult {
                        ok: true,
                        error: None,
                    });
                }
                return Ok(op_error(error.to_string()));
            }
            Ok(OpResult {
                ok: true,
                error: None,
            })
        }
    }
}

fn service_mode_name(start_type: u32, delayed: bool) -> String {
    match start_type {
        0 => "boot",
        1 => "system",
        2 => {
            if delayed {
                "delayed-auto"
            } else {
                "auto"
            }
        }
        3 => "demand",
        4 => "disabled",
        _ => "unknown",
    }
    .to_string()
}

// --- admin_check ------------------------------------------------------------------

/// True when the app runs with an elevated token: the same fact
/// `net session` reported to the core.
pub fn admin_check() -> bool {
    broker::is_elevated().unwrap_or(false)
}

#[cfg(test)]
mod typed_tests {
    use super::*;
    #[test]
    fn bounded_value_read_preserves_absence_and_refuses_unreadable_metadata() {
        for (status, kind, size, max_kind, reason) in [
            (2, 0, 0, Some(11), None),
            (5, 0, 0, None, Some("access")),
            (0, 12, 0, Some(11), Some("unsupported")),
            (0, 3, 9, None, Some("too large")),
        ] {
            let mut calls = 0;
            let actual = read_value_with("Test", 8, max_kind, |name, ty, data, len| {
                assert_eq!(name, [84, 101, 115, 116, 0]);
                assert!(data.is_none());
                *ty = kind;
                *len = size;
                calls += 1;
                status
            });
            assert_eq!(calls, 1);
            match reason {
                None => assert_eq!(actual.unwrap(), None),
                Some("access") => assert!(actual.is_err()),
                Some(text) => assert!(actual.unwrap_err().contains(text)),
            }
        }
        assert!(read_value_with("Test\0Alias", 8, None, |_, _, _, _| {
            panic!("invalid name touched the registry")
        })
        .is_err());
    }

    #[test]
    fn bounded_value_read_rejects_type_size_and_second_call_failures() {
        for (max_kind, expected) in [
            (None, "Registry value changed while being read; try again"),
            (
                Some(11),
                "Registry value changed while being read; prepare again",
            ),
        ] {
            for fault in ["gone", "denied", "shrunk", "grew", "type"] {
                let mut calls = 0;
                let actual = read_value_with("", 8, max_kind, |name, kind, data, size| {
                    assert_eq!(name, [0]);
                    calls += 1;
                    *kind = 3;
                    *size = 2;
                    if let Some(data) = data {
                        data.copy_from_slice(&[7, 8]);
                        match fault {
                            "gone" => return 2,
                            "denied" => return 5,
                            "shrunk" => *size = 1,
                            "grew" => *size = 3,
                            "type" => *kind = 4,
                            _ => unreachable!(),
                        }
                    }
                    0
                });
                assert_eq!(calls, 2);
                assert_eq!(actual.unwrap_err(), expected, "{fault}");
            }
        }
        let actual = read_value_with("", 8, None, |name, kind, data, size| {
            assert_eq!(name, [0]);
            *kind = 12;
            *size = 0;
            if let Some(data) = data {
                assert!(data.is_empty());
            }
            0
        })
        .unwrap();
        assert_eq!(
            actual,
            Some(RawValue {
                kind: 12,
                bytes: Vec::new()
            })
        );
    }

    #[test]
    fn value_names_with_nul_are_refused_before_any_registry_access() {
        for name in ["\0", "Expected\0Other", "Expected\0"] {
            assert!(validate_value_name(name).is_err());
            assert!(query(QueryRequest {
                key: FIXTURE_KEY.into(),
                names: Some(vec!["Ordinary".into(), name.into()]),
            })
            .unwrap_err()
            .contains("NUL"));
            for request in [
                WriteRequest::SetValue {
                    key: FIXTURE_KEY.into(),
                    name: Some(name.into()),
                    value_type: "REG_SZ".into(),
                    data: "synthetic".into(),
                },
                WriteRequest::DeleteValue {
                    key: FIXTURE_KEY.into(),
                    name: Some(name.into()),
                },
            ] {
                assert!(prepare_write(request.clone()).unwrap_err().contains("NUL"));
                let mut io = ScriptedRegistry::new(std::collections::VecDeque::new());
                let before = Before::Value {
                    key_existed: false,
                    raw: None,
                };
                let result = apply_prepared_write(
                    &mut io,
                    &request,
                    FIXTURE_KEY,
                    FIXTURE_SID,
                    None,
                    &before,
                );
                assert!(result.unwrap_err().contains("NUL"));
                assert!(io.0.is_empty());
            }
        }
        for name in ["", "Normal value", "Value with a backslash \\", "日本語"] {
            assert!(validate_value_name(name).is_ok());
        }
    }

    #[test]
    fn import_rejects_late_nul_name_before_first_effect() {
        let sections = [
            RegSection {
                path: FIXTURE_KEY.into(),
                delete: false,
                values: vec![(
                    "Normal".into(),
                    Some(RawValue {
                        kind: 3,
                        bytes: vec![1],
                    }),
                )],
            },
            RegSection {
                path: FIXTURE_KEY.into(),
                delete: false,
                values: vec![("Same\0Different".into(), None)],
            },
        ];
        let mut io = ScriptedRegistry::new(std::collections::VecDeque::new());
        assert!(apply_import_sections(&mut io, &sections, FIXTURE_SID)
            .unwrap_err()
            .contains("NUL"));
        assert!(io.0.is_empty());
    }

    #[test]
    fn enum_values_refuses_changed_second_observation() {
        for fault in [
            "gone", "denied", "longer", "shorter", "renamed", "type", "size",
        ] {
            let mut calls = 0;
            let result = enum_raw_values_with(
                MAX_EXPORT_BYTES,
                |index, name, name_len, kind, data, size| {
                    assert_eq!(index, 0);
                    assert_eq!(*name_len as usize, name.len());
                    calls += 1;
                    name[..3].copy_from_slice(&[65, 66, 67]);
                    *name_len = 3;
                    *kind = 3;
                    *size = 2;
                    if let Some(data) = data {
                        data.copy_from_slice(&[7, 8]);
                        match fault {
                            "gone" => return 259,
                            "denied" => return 5,
                            "longer" => {
                                name[3] = 68;
                                *name_len = 4;
                            }
                            "shorter" => *name_len = 2,
                            "renamed" => name[0] = 90,
                            "type" => *kind = 4,
                            "size" => *size = 1,
                            _ => unreachable!(),
                        }
                    }
                    0
                },
            );
            assert_eq!(calls, 2, "{fault}");
            assert!(result.unwrap_err().contains("changed"), "{fault}");
        }
    }

    #[test]
    fn enum_values_keeps_default_and_named_values_in_order() {
        let mut calls = Vec::new();
        let values = enum_raw_values_with(
            MAX_EXPORT_BYTES,
            |index, name, name_len, kind, data, size| {
                assert_eq!(*name_len as usize, name.len());
                calls.push((index, data.is_some()));
                match index {
                    0 => {
                        *name_len = 0;
                        *kind = 0;
                        *size = 0;
                        if let Some(data) = data {
                            assert!(data.is_empty());
                        }
                    }
                    1 => {
                        name[..2].copy_from_slice(&[0xD83D, 0xDE00]);
                        *name_len = 2;
                        *kind = 3;
                        *size = 3;
                        if let Some(data) = data {
                            data.copy_from_slice(&[1, 0, 2]);
                        }
                    }
                    _ => return 259,
                }
                0
            },
        )
        .unwrap();
        assert_eq!(
            calls,
            [(0, false), (0, true), (1, false), (1, true), (2, false)]
        );
        assert_eq!(
            values,
            [
                (
                    String::new(),
                    RawValue {
                        kind: 0,
                        bytes: vec![]
                    }
                ),
                (
                    "😀".into(),
                    RawValue {
                        kind: 3,
                        bytes: vec![1, 0, 2]
                    }
                ),
            ]
        );
    }

    #[test]
    fn enum_values_refuses_bad_first_observations_before_payload_reads() {
        for fault in ["denied", "name_length", "invalid_utf16", "too_large"] {
            let mut calls = 0;
            let result = enum_raw_values_with(
                MAX_EXPORT_BYTES,
                |index, name, name_len, kind, data, size| {
                    assert_eq!(index, 0);
                    assert!(data.is_none());
                    calls += 1;
                    name[0] = 65;
                    *name_len = 1;
                    *kind = 3;
                    *size = 1;
                    match fault {
                        "denied" => return 5,
                        "name_length" => *name_len = name.len() as u32,
                        "invalid_utf16" => name[0] = 0xD800,
                        "too_large" => *size = MAX_QUERY_VALUE_BYTES as u32 + 1,
                        _ => unreachable!(),
                    }
                    0
                },
            );
            assert_eq!(calls, 1, "{fault}");
            assert!(result.is_err(), "{fault}");
        }
    }

    #[test]
    fn enum_values_refuses_duplicate_and_cumulative_limit_without_partial_list() {
        for (duplicate, limit, expected) in [
            (true, MAX_EXPORT_BYTES, "repeated"),
            (false, 5, "too large"),
        ] {
            let mut calls = Vec::new();
            let result = enum_raw_values_with(limit, |index, name, name_len, kind, data, size| {
                calls.push((index, data.is_some()));
                name[0] = if duplicate || index == 0 { 65 } else { 66 };
                *name_len = 1;
                *kind = 3;
                *size = 1;
                if let Some(data) = data {
                    data[0] = 7;
                }
                0
            });
            assert_eq!(calls, [(0, false), (0, true), (1, false)]);
            assert!(result.unwrap_err().contains(expected));
        }
    }

    #[test]
    fn protected_key_port_matches_core_cases() {
        assert!(is_protected_key(r"HKLM\SOFTWARE\Microsoft\Windows"));
        assert!(is_protected_key(
            r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Run"
        ));
        assert!(!is_protected_key(
            r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\SomeApp"
        ));
        assert!(is_protected_key(
            r"HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce"
        ));
        assert!(is_protected_key(r"HKLM\SOFTWARE\Classes\CLSID"));
        assert!(!is_protected_key(
            r"HKLM\SOFTWARE\Classes\CLSID\{11111111-2222-3333-4444-555555555555}"
        ));
        assert!(is_protected_key(r"HKLM\SOFTWARE\Policies\Microsoft"));
        assert!(!is_protected_key(r"HKCU\Software\Purgeon"));
        assert!(is_protected_key(r"HKLM\HARDWARE\DEVICEMAP"));
    }

    #[test]
    fn typed_value_text_forms_round_trip() {
        let dword = parse_typed_value("REG_DWORD", "-1").expect("dword");
        assert_eq!(
            render_value(&dword),
            ("DWord".to_string(), "-1".to_string())
        );
        let qword = parse_typed_value("REG_QWORD", "18446744073709551615").expect("qword");
        assert_eq!(qword.bytes, u64::MAX.to_le_bytes().to_vec());
        let multi = parse_typed_value("REG_MULTI_SZ", "one\\0two").expect("multi");
        assert_eq!(
            render_value(&multi),
            ("MultiString".to_string(), "one\\0two".to_string())
        );
        let binary = parse_typed_value("REG_BINARY", "0200").expect("binary");
        assert_eq!(
            render_value(&binary),
            ("Binary".to_string(), "0200".to_string())
        );
        assert!(parse_typed_value("REG_DWORD", "4294967296").is_err());
        assert!(parse_typed_value("REG_BINARY", "abc").is_err());
        assert!(parse_typed_value("REG_LINK", "x").is_err());
    }

    #[test]
    fn reg_text_round_trips_through_the_parser() {
        let text = "Windows Registry Editor Version 5.00\r\n\r\n[HKEY_LOCAL_MACHINE\\SOFTWARE\\Purgeon]\r\n\"Name\"=\"va\\\\l\\\"ue\"\r\n\"Count\"=dword:0000002a\r\n\"Blob\"=hex:01,02,\\\r\n  03\r\n@=\"default\"\r\n";
        let sections = parse_reg_text(text).expect("parse");
        assert_eq!(sections.len(), 1);
        assert_eq!(sections[0].values.len(), 4);
        let count = sections[0].values[1].1.as_ref().expect("count value");
        assert_eq!(render_value(count), ("DWord".to_string(), "42".to_string()));
        let blob = sections[0].values[2].1.as_ref().expect("blob value");
        assert_eq!(blob.bytes, vec![1, 2, 3]);
        assert!(key_within(
            r"HKLM\SYSTEM\CurrentControlSet\Services\X",
            r"HKLM\SYSTEM\CurrentControlSet\Services\X"
        )
        .expect("within"));
        assert!(!key_within(
            r"HKLM\SYSTEM\ControlSet001\Services\X",
            r"HKLM\SYSTEM\CurrentControlSet\Services\X"
        )
        .expect("numbered control set is not the approved alias"));
        assert!(!key_within(
            r"HKLM\SYSTEM\CurrentControlSet\Services\X",
            r"HKLM\SYSTEM\ControlSet001\Services\X"
        )
        .expect("alias is not the approved numbered control set"));
        assert!(!key_within(
            r"HKCU\Software\PurgeonTest\ControlSet001",
            r"HKCU\Software\PurgeonTest\CurrentControlSet"
        )
        .expect("unrelated path segment is never an alias"));
        assert!(key_within(
            r"HKEY_LOCAL_MACHINE\system\controlset001\Services\X\Child",
            r"HKLM\SYSTEM\ControlSet001\Services\X"
        )
        .expect("same explicit scope matches case-insensitively"));
        assert!(!key_within(
            r"HKLM\SYSTEM\CurrentControlSet\Services\Y",
            r"HKLM\SYSTEM\CurrentControlSet\Services\X"
        )
        .expect("outside"));
    }

    #[test]
    fn key_paths_are_validated() {
        assert_eq!(
            short_key(r"HKEY_LOCAL_MACHINE\SOFTWARE\X").expect("long hive"),
            r"HKLM\SOFTWARE\X"
        );
        assert!(short_key(r"HKU\.DEFAULT\X").is_err());
        assert!(short_key(r"HKLM\SOFTWARE\..\X").is_err());
        assert!(short_key("HKLM\\SOFTWARE\\X/Y").is_err());
    }

    #[test]
    fn typed_registry_text_and_raw_encodings_preserve_expected_values() {
        for (kind, data, expected_kind, rendered) in [
            ("REG_SZ", "caf\u{e9} \"x\"", 1, "caf\u{e9} \"x\""),
            (
                "REG_EXPAND_SZ",
                "%SYNTHETIC%\\Folder",
                2,
                "%SYNTHETIC%\\Folder",
            ),
            ("REG_DWORD", "0Xffffffff", 4, "-1"),
            (
                "REG_QWORD",
                "0x8000000000000000",
                11,
                "-9223372036854775808",
            ),
            ("REG_MULTI_SZ", "one\\0\\0three", 7, "one\\0\\0three"),
            ("REG_MULTI_SZ", "", 7, ""),
        ] {
            let raw = parse_typed_value(kind, data).unwrap();
            assert_eq!(raw.kind, expected_kind);
            assert_eq!(render_value(&raw).1, rendered);
            let rhs = reg_value_rhs(&raw);
            let joined = rhs.replace(",\\\r\n  ", ",");
            assert_eq!(parse_reg_data(&joined).unwrap(), Some(raw));
        }
        let malformed_integer = RawValue {
            kind: 4,
            bytes: vec![1, 2],
        };
        assert_eq!(render_value(&malformed_integer).1, "0102");
        let unknown = RawValue {
            kind: 12,
            bytes: vec![0xaf],
        };
        assert_eq!(render_value(&unknown), ("Unknown".into(), "af".into()));
        let none = RawValue {
            kind: 0,
            bytes: vec![1],
        };
        assert_eq!(parse_reg_data(&reg_value_rhs(&none)).unwrap(), Some(none));
        assert!(parse_reg_data("-").unwrap().is_none());
    }

    #[test]
    fn raw_import_and_writer_share_the_closed_type_and_size_policy() {
        for (kind, expected) in [
            (0, REG_NONE),
            (1, REG_SZ),
            (2, REG_EXPAND_SZ),
            (3, REG_BINARY),
            (4, REG_DWORD),
            (5, REG_DWORD_BIG_ENDIAN),
            (7, REG_MULTI_SZ),
            (8, REG_RESOURCE_LIST),
            (9, REG_FULL_RESOURCE_DESCRIPTOR),
            (10, REG_RESOURCE_REQUIREMENTS_LIST),
            (11, REG_QWORD),
        ] {
            let raw = RawValue {
                kind,
                bytes: Vec::new(),
            };
            assert_eq!(writable_raw_type(&raw).unwrap(), expected);
        }
        assert_eq!(
            writable_raw_type(&RawValue {
                kind: 6,
                bytes: vec![0]
            })
            .unwrap_err(),
            "Registry link values cannot be written by this operation"
        );
        assert!(writable_raw_type(&RawValue {
            kind: u32::MAX,
            bytes: vec![]
        })
        .is_err());
        assert!(writable_raw_type(&RawValue {
            kind: 3,
            bytes: vec![0; MAX_QUERY_VALUE_BYTES]
        })
        .is_ok());
        assert_eq!(
            writable_raw_type(&RawValue {
                kind: 3,
                bytes: vec![0; MAX_QUERY_VALUE_BYTES + 1]
            })
            .unwrap_err(),
            "Registry value is too large to write"
        );
    }

    #[test]
    fn typed_registry_values_refuse_invalid_and_overlong_text() {
        for (kind, data) in [
            ("REG_SZ", "embedded\0nul"),
            ("REG_EXPAND_SZ", "embedded\0nul"),
            ("REG_MULTI_SZ", "one\\0two\0three"),
            ("REG_DWORD", "not a number"),
            ("REG_DWORD", "0x100000000"),
            ("REG_DWORD", "-2147483649"),
            ("REG_QWORD", "not a number"),
            ("REG_QWORD", "0xz"),
            ("REG_QWORD", "18446744073709551616"),
            ("REG_QWORD", "-9223372036854775809"),
            ("REG_BINARY", "00gg"),
        ] {
            assert!(parse_typed_value(kind, data).is_err(), "{kind}");
        }
        assert!(parse_typed_value("REG_BINARY", &"00".repeat(MAX_QUERY_VALUE_BYTES + 1)).is_err());
        assert!(parse_typed_value("REG_MULTI_SZ", &"a".repeat(MAX_QUERY_VALUE_BYTES / 2)).is_err());
    }

    #[test]
    fn registry_file_decoder_and_parser_reject_corrupt_or_out_of_scope_syntax() {
        let text = "Windows Registry Editor Version 5.00\r\n[HKEY_CURRENT_USER\\SOFTWARE\\PurgeonTest]\r\n@=\"caf\u{e9}\"\r\n";
        for little in [true, false] {
            let mut bytes = if little {
                vec![0xff, 0xfe]
            } else {
                vec![0xfe, 0xff]
            };
            for word in text.encode_utf16() {
                bytes.extend_from_slice(&if little {
                    word.to_le_bytes()
                } else {
                    word.to_be_bytes()
                });
            }
            assert_eq!(decode_reg_bytes(&bytes).unwrap(), text);
        }
        let mut utf8 = vec![0xef, 0xbb, 0xbf];
        utf8.extend_from_slice(text.as_bytes());
        assert_eq!(decode_reg_bytes(&utf8).unwrap(), text);
        for invalid in [
            &[0xff, 0xfe, 1][..],
            &[0xff, 0xfe, 0x00, 0xd8][..],
            &[0xff][..],
            b"x\0y",
        ] {
            assert!(decode_reg_bytes(invalid).is_err());
        }
        assert!(parse_reg_text("").is_err());
        assert!(parse_reg_text("REGEDIT4\n").is_err());
        let header = "Windows Registry Editor Version 5.00\n";
        assert!(parse_reg_text(header).is_err());
        for body in [
            "@=\"outside a key\"",
            "[HKCU\\Software\\PurgeonTest",
            "[HKCU\\Software\\PurgeonTest]\nnot quoted=\"x\"",
            "[HKCU\\Software\\PurgeonTest]\n\"Name\"",
            "[HKCU\\Software\\PurgeonTest]\n@=dword:zz",
            "[HKCU\\Software\\PurgeonTest]\n@=hex(2:01",
            "[HKCU\\Software\\PurgeonTest]\n@=hex(zz):01",
            "[HKCU\\Software\\PurgeonTest]\n@=hex(2)01",
            "[HKCU\\Software\\PurgeonTest]\n@=hex:zz",
            "[HKCU\\Software\\PurgeonTest]\n@=\"invalid",
        ] {
            assert!(
                parse_reg_text(&format!("{header}{body}")).is_err(),
                "{body}"
            );
        }
        let sections =
            parse_reg_text(&format!("{header};comment\n[-HKCU\\Software\\PurgeonTest]")).unwrap();
        assert!(sections[0].delete);
        assert!(sections[0].values.is_empty());
        assert!(key_within(
            r"HKCU\Software\PurgeonTest\Child",
            r"HKCU\Software\PurgeonTest"
        )
        .unwrap());
        assert!(!key_within(
            r"HKCU\Software\PurgeonTestSuffix",
            r"HKCU\Software\PurgeonTest"
        )
        .unwrap());
        assert!(!key_within(r"HKCU\Software", r"HKCU\Software\PurgeonTest").unwrap());
        assert!(!key_within(r"HKLM\Software\PurgeonTest", r"HKCU\Software\PurgeonTest").unwrap());
        assert!(parse_reg_text(&format!(
            "{header}{}",
            "[HKCU\\Software\\PurgeonTest]\n".repeat(MAX_IMPORT_SECTIONS + 1)
        ))
        .is_err());
    }

    #[test]
    fn protected_key_policy_covers_aliases_and_shared_container_boundaries() {
        for key in [
            "",
            r"Unknown\Software\PurgeonTest",
            r"HKCC\Software\PurgeonTest",
            r"HKLM\Software\Wow6432Node",
            r"Registry::HKEY_LOCAL_MACHINE\Software\Wow6432Node\Microsoft\Windows",
            r"HKEY_CLASSES_ROOT\.abc",
            r"HKCR\Directory\Shell",
            r"HKU\S-1-0-0\Software\Microsoft\Windows",
        ] {
            assert!(is_protected_key(key), "{key}");
        }
        for key in [
            r"HKLM\Software\Microsoft\Windows\CurrentVersion\App Paths\Example.exe",
            r"HKCR\CLSID\{11111111-2222-3333-4444-555555555555}",
            r"HKCU\Software\PurgeonTest",
        ] {
            assert!(!is_protected_key(key), "{key}");
        }
    }

    #[test]
    fn service_mode_query_refuses_missing_and_unverified_observations_without_scm() {
        fn observation(
            start_type: u32,
            delayed: Result<bool, std::io::Error>,
        ) -> Result<String, String> {
            query_start_mode_with(
                |buffer, size, needed| {
                    let required = std::mem::size_of::<QueryServiceConfigW>() as u32;
                    if let Some(words) = buffer {
                        assert!(size >= required);
                        assert_eq!(
                            words.as_ptr() as usize % std::mem::align_of::<QueryServiceConfigW>(),
                            0
                        );
                        unsafe {
                            std::ptr::addr_of_mut!(
                                (*words.as_mut_ptr().cast::<QueryServiceConfigW>()).start_type
                            )
                            .write(start_type);
                        }
                        Ok(())
                    } else {
                        assert_eq!(size, 0);
                        *needed = required;
                        Err(std::io::Error::from_raw_os_error(122))
                    }
                },
                || delayed,
            )
        }
        for (kind, expected) in [(0, "boot"), (1, "system"), (3, "demand"), (4, "disabled")] {
            assert_eq!(
                observation(kind, Err(std::io::Error::from_raw_os_error(5))).unwrap(),
                expected
            );
        }
        assert_eq!(observation(2, Ok(false)).unwrap(), "auto");
        assert_eq!(observation(2, Ok(true)).unwrap(), "delayed-auto");
        assert!(observation(2, Err(std::io::Error::from_raw_os_error(5)))
            .unwrap_err()
            .contains("could not be verified"));
        assert!(observation(99, Ok(false)).is_err());
        for size in [0, 4, 1024 * 1024 + 1] {
            assert!(query_start_mode_with(
                |buffer, _, needed| {
                    assert!(buffer.is_none());
                    *needed = size;
                    Err(std::io::Error::from_raw_os_error(122))
                },
                || panic!("no delayed observation should be made"),
            )
            .is_err());
        }
        for status in [Ok(()), Err(std::io::Error::from_raw_os_error(5))] {
            let mut first = Some(status);
            assert!(query_start_mode_with(
                |buffer, _, _| {
                    assert!(buffer.is_none());
                    first.take().unwrap()
                },
                || panic!("no delayed observation should be made"),
            )
            .is_err());
        }
        assert!(query_start_mode_with(
            |buffer, _, needed| {
                if buffer.is_none() {
                    *needed = std::mem::size_of::<QueryServiceConfigW>() as u32;
                    Err(std::io::Error::from_raw_os_error(122))
                } else {
                    Err(std::io::Error::from_raw_os_error(5))
                }
            },
            || panic!("no delayed observation should be made"),
        )
        .is_err());
        for name in [
            "".to_string(),
            "one\0alias".to_string(),
            "one/two".to_string(),
            "x".repeat(257),
        ] {
            assert!(parse_service_action(&ServiceRequest::Delete { name: name.clone() }).is_err());
            assert!(prepare_service(ServiceRequest::SetStartMode {
                name,
                mode: "auto".to_string()
            })
            .is_err());
        }
    }

    #[test]
    fn service_start_mode_contract_is_closed_and_round_trips_without_scm() {
        for (mode, start_type, delayed) in [
            ("boot", 0, false),
            ("system", 1, false),
            ("auto", 2, false),
            ("delayed-auto", 2, true),
            ("demand", 3, false),
            ("disabled", 4, false),
        ] {
            let request = ServiceRequest::SetStartMode {
                name: "SyntheticService".into(),
                mode: mode.into(),
            };
            let (name, action) = parse_service_action(&request).unwrap();
            assert_eq!(name, "SyntheticService");
            assert_eq!(
                action,
                ServiceAction::SetStartMode {
                    start_type,
                    delayed
                }
            );
            assert_eq!(service_mode_name(start_type, delayed), mode);
        }
        assert_eq!(service_mode_name(100, false), "unknown");
        let (_, action) = parse_service_action(&ServiceRequest::Delete {
            name: "SyntheticService".into(),
        })
        .unwrap();
        assert_eq!(action, ServiceAction::Delete);
        assert!(parse_service_action(&ServiceRequest::SetStartMode {
            name: "SyntheticService".into(),
            mode: "arbitrary".into()
        })
        .is_err());
    }

    #[test]
    fn invalid_registry_and_service_requests_fail_before_native_access() {
        let key = r"HKCU\Software\PurgeonTest".to_string();
        let request = WriteRequest::SetValue {
            key,
            name: None,
            value_type: "REG_DWORD".into(),
            data: "not a number".into(),
        };
        assert_eq!(
            request.summary(),
            "Set value (Default) under HKCU\\Software\\PurgeonTest"
        );
        assert_eq!(
            prepare_write(request).unwrap_err(),
            "Invalid DWORD registry data"
        );
        let protected = WriteRequest::DeleteKey {
            key: r"HKLM\Software\Microsoft\Windows".into(),
        };
        assert_eq!(
            prepare_write(protected).unwrap_err(),
            "Protected Windows key, left in place"
        );
        assert!(query(QueryRequest {
            key: r"HKU\.DEFAULT\PurgeonTest".into(),
            names: None
        })
        .is_err());
        let invalid = ServiceRequest::SetStartMode {
            name: "SyntheticService".into(),
            mode: "invalid".into(),
        };
        assert!(prepare_service(invalid)
            .unwrap_err()
            .contains("Unsupported service start mode"));
    }

    #[test]
    fn subkey_enumeration_rejects_invalid_and_partial_observations() {
        let put = |name: &[u16], buffer: &mut [u16], len: &mut u32| {
            buffer[..name.len()].copy_from_slice(name);
            *len = name.len() as u32;
        };
        let good = enum_subkey_names_with(2, |index, buffer, len| {
            if index < 2 {
                put(&[b'A' as u16 + index as u16], buffer, len);
                0
            } else {
                259
            }
        })
        .unwrap();
        assert_eq!(good, ["A", "B"]);
        for bad in [
            vec![],
            vec![0xd800],
            vec![b'/' as u16],
            vec![0],
            vec![13],
            vec![46],
        ] {
            assert!(enum_subkey_names_with(2, |_, buffer, len| {
                put(&bad, buffer, len);
                0
            })
            .is_err());
        }
        assert!(enum_subkey_names_with(2, |_, buffer, len| {
            *len = buffer.len() as u32;
            0
        })
        .is_err());
        assert!(enum_subkey_names_with(2, |_, buffer, len| {
            put(&[65], buffer, len);
            0
        })
        .unwrap_err()
        .contains("repeated"));
        assert!(enum_subkey_names_with(2, |index, buffer, len| {
            if index == 1 {
                return 5;
            }
            put(&[65], buffer, len);
            0
        })
        .is_err());
        assert!(enum_subkey_names_with(1, |index, buffer, len| {
            put(&[65 + index as u16], buffer, len);
            0
        })
        .unwrap_err()
        .contains("too large"));
    }

    #[test]
    fn registry_export_text_is_bounded_and_preserves_noncanonical_strings() {
        let mut text = String::new();
        append_export_line(&mut text, "abc", 5).unwrap();
        assert_eq!(text, "abc\r\n");
        assert!(append_export_line(&mut text, "", 5).is_err());
        assert_eq!(text, "abc\r\n");
        for bytes in [
            vec![65],                // odd-sized
            vec![0, 0xd8, 0, 0],     // unpaired surrogate
            vec![65, 0, 0, 0, 0, 0], // extra terminator
            utf16z("line\nbreak"),
            utf16z("embedded\0nul"),
            vec![65, 0], // missing terminator
        ] {
            let raw = RawValue { kind: 1, bytes };
            let rhs = reg_value_rhs(&raw);
            assert!(rhs.starts_with("hex(1):"));
            // The exporter wraps long byte lists across physical lines.
            // Exercise the full import parser, including continuation handling.
            if raw.bytes.len() > 25 {
                assert!(rhs.contains("\\\r\n"));
            }
            let document = format!(
                "Windows Registry Editor Version 5.00\r\n\r\n[HKEY_CURRENT_USER\\PrivateFixture]\r\n@={rhs}\r\n"
            );
            let sections = parse_reg_text(&document).unwrap();
            assert_eq!(sections.len(), 1);
            assert_eq!(sections[0].values, [(String::new(), Some(raw))]);
        }
    }

    #[test]
    fn registry_import_continuation_cannot_swallow_key_headers() {
        let document = concat!(
            "Windows Registry Editor Version 5.00\r\n",
            "[HKEY_CURRENT_USER\\PrivateFixture\\First]\r\n",
            "\"First\"=dword:00000001\r\n",
            "; This comment ends with a backslash\\\r\n",
            "[HKEY_CURRENT_USER\\PrivateFixture\\Second]\r\n",
            "\"Second\"=hex:00,\\\r\n  01,ff\r\n",
        );
        let parsed = parse_reg_text(document).unwrap();
        assert_eq!(parsed.len(), 2);
        assert!(parsed[0].path.ends_with("\\First"));
        assert_eq!(parsed[0].values.len(), 1);
        assert!(parsed[1].path.ends_with("\\Second"));
        assert_eq!(
            parsed[1].values,
            [(
                "Second".to_string(),
                Some(RawValue {
                    kind: 3,
                    bytes: vec![0, 1, 255]
                })
            )]
        );
        let head = "Windows Registry Editor Version 5.00\r\n[HKCU\\Software\\Fixture]\r\n";
        for bad in [
            "@=hex:00,\\",
            "@=hex:00,\\\r\n[HKCU\\Software\\Other]\r\n",
            "@=hex:00,\\\r\n; comment\r\n",
            "@=dword:00000001,\\\r\n01\r\n",
            "@=hex:00,\\\r\n01\\\r\n02",
        ] {
            assert!(parse_reg_text(&format!("{head}{bad}")).is_err(), "{bad}");
        }
    }

    #[test]
    fn export_display_root_preserves_hive_and_control_set_path_spelling() {
        for (source, display) in [
            (
                r"hkcU\Software\PurgeonSynthetic",
                r"HKEY_CURRENT_USER\Software\PurgeonSynthetic",
            ),
            (
                r"HKLM\SYSTEM\CurrentControlSet\PurgeonSynthetic",
                r"HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\PurgeonSynthetic",
            ),
            (
                r"HKEY_LOCAL_MACHINE\SYSTEM\ControlSet001\PurgeonSynthetic",
                r"HKEY_LOCAL_MACHINE\SYSTEM\ControlSet001\PurgeonSynthetic",
            ),
        ] {
            let actual = export_display_root(source).unwrap();
            assert_eq!(actual, display);
            let text = format!("Windows Registry Editor Version 5.00\r\n[{actual}]\r\n");
            let sections = parse_reg_text(&text).unwrap();
            assert_eq!(sections.len(), 1);
            assert_eq!(
                short_key(&sections[0].path).unwrap(),
                short_key(source).unwrap()
            );
        }
        // A display header must not silently broaden a numbered ControlSet
        // into the CurrentControlSet alias. These are only lexical paths.
        assert_ne!(
            export_display_root(r"HKLM\SYSTEM\CurrentControlSet\PurgeonSynthetic").unwrap(),
            export_display_root(r"HKLM\SYSTEM\ControlSet001\PurgeonSynthetic").unwrap(),
        );
        assert_eq!(
            export_display_root(r"HKU\.DEFAULT\PurgeonSynthetic").unwrap_err(),
            "Unsupported registry hive: HKU",
        );
        assert!(export_display_root(r"HKCU\Software\..\PurgeonSynthetic").is_err());
    }

    #[test]
    fn quoted_registry_name_and_three_or_more_hex_lines_round_trip_without_retargeting() {
        let name = r#"quoted"=path\suffix"#;
        let raw = RawValue {
            kind: 3,
            bytes: (0..80).collect(),
        };
        let rhs = reg_value_rhs(&raw);
        assert!(rhs.matches("\\\r\n").count() >= 2);
        let document = format!(
            "\r\nWindows Registry Editor Version 5.00\r\n[HKEY_CURRENT_USER\\Software\\Fixture\\First]\r\n\"{}\"={rhs}\r\n[HKEY_CURRENT_USER\\Software\\Fixture\\Second]\r\n@=dword:00000003\r\n",
            escape_reg_string(name),
        );
        let sections = parse_reg_text(&document).unwrap();
        assert_eq!(sections.len(), 2);
        assert_eq!(
            sections[0].path,
            r"HKEY_CURRENT_USER\Software\Fixture\First"
        );
        assert_eq!(sections[0].values, [(name.to_string(), Some(raw))]);
        assert_eq!(
            sections[1].path,
            r"HKEY_CURRENT_USER\Software\Fixture\Second"
        );
        assert_eq!(
            sections[1].values,
            [(
                String::new(),
                Some(RawValue {
                    kind: 4,
                    bytes: 3u32.to_le_bytes().to_vec()
                })
            )]
        );
    }

    #[test]
    fn registry_import_total_value_limit_counts_once_across_sections() {
        let mut document = "Windows Registry Editor Version 5.00\r\n".to_string();
        document.push_str("[HKCU\\Software\\Fixture\\One]\r\n");
        document.push_str(&"@=dword:00000001\r\n".repeat(MAX_TREE_VALUES / 2));
        document.push_str("[HKCU\\Software\\Fixture\\Two]\r\n");
        document.push_str(&"@=dword:00000002\r\n".repeat(MAX_TREE_VALUES / 2));
        let parsed = parse_reg_text(&document).unwrap();
        assert_eq!(
            parsed
                .iter()
                .map(|section| section.values.len())
                .sum::<usize>(),
            MAX_TREE_VALUES
        );
        document.push_str("@=dword:00000003\r\n");
        assert!(parse_reg_text(&document)
            .err()
            .unwrap()
            .contains("too many values"));
    }

    #[test]
    fn registry_export_plan_commits_only_owned_synthetic_file_through_actual_command() {
        let parent = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let root = parent.join(format!(
            "purgeon-reg-export-fixture-{}",
            broker::random_id().unwrap()
        ));
        std::fs::create_dir(&root).unwrap();
        struct ExportScratch(PathBuf);
        impl Drop for ExportScratch {
            fn drop(&mut self) {
                for name in ["backup.reg", "collision.reg", "occupied.reg"] {
                    let path = self.0.join(name);
                    if path.is_file() {
                        let _ = std::fs::remove_file(path);
                    }
                }
                let _ = std::fs::remove_dir(&self.0);
            }
        }
        let scratch = ExportScratch(root);
        let root = &scratch.0;
        let caller = broker::current_sid().unwrap();
        let request = |path: &Path| FileRequest {
            key: FIXTURE_KEY.into(),
            file: path.to_str().unwrap().to_string(),
        };
        let document = "Windows Registry Editor Version 5.00\r\n[HKEY_CURRENT_USER\\Software\\PurgeonSynthetic]\r\n@=dword:00000001\r\n".to_string();
        let bytes = encode_backup_text(&document, MAX_IMPORT_BYTES).unwrap();
        let new_plan = |path: &Path| {
            let plan = prepare_export_with_observation(request(path), root, |short, sid| {
                assert_eq!(short, FIXTURE_KEY);
                assert!(sid == caller, "unexpected caller scope");
                Ok((document.clone(), 1, 1))
            })
            .unwrap();
            let id = TestPlanId(plan.id);
            assert_eq!(
                plan.summary,
                format!("Export 1 key(s) and 1 value(s) from {FIXTURE_KEY}")
            );
            assert!(plan.prior.is_none());
            id
        };

        // The real destination selection and key grammar must run before
        // any observation. All names refer only to this fresh fixture.
        let bad_extension = root.join("backup.txt");
        assert!(
            prepare_export_with_observation(request(&bad_extension), root, |_, _| {
                panic!("invalid extension reached observation")
            })
            .unwrap_err()
            .contains(".reg extension")
        );
        let outside = parent.join(format!(
            "{}-outside.reg",
            root.file_name().unwrap().to_string_lossy()
        ));
        assert!(!outside.exists());
        assert!(
            prepare_export_with_observation(request(&outside), root, |_, _| {
                panic!("outside destination reached observation")
            })
            .unwrap_err()
            .contains("inside the Purgeon data folder")
        );
        let occupied = root.join("occupied.reg");
        std::fs::write(&occupied, b"inert existing file").unwrap();
        assert!(
            prepare_export_with_observation(request(&occupied), root, |_, _| {
                panic!("occupied leaf reached observation")
            })
            .is_err()
        );
        assert_eq!(std::fs::read(&occupied).unwrap(), b"inert existing file");
        let file = root.join("backup.reg");
        assert!(!file.exists());
        let invalid_key = FileRequest {
            key: r"HKU\.DEFAULT\Invalid".into(),
            file: file.to_str().unwrap().into(),
        };
        assert!(prepare_export_with_observation(invalid_key, root, |_, _| {
            panic!("invalid key reached observation")
        })
        .is_err());
        // Exercise the actual public entry as well. Both requests use an
        // unsupported hive so even a failed extension guard cannot lead to
        // a predefined-key read. The expected error proves ordering.
        let invalid_public = |path: &Path| FileRequest {
            key: r"HKU\.DEFAULT\Invalid".into(),
            file: path.to_str().unwrap().to_string(),
        };
        assert_eq!(
            prepare_export(invalid_public(&bad_extension), root).unwrap_err(),
            "Registry files must use the .reg extension",
        );
        assert_eq!(
            prepare_export(invalid_public(&file), root).unwrap_err(),
            "Unsupported registry hive: HKU",
        );
        assert!(!bad_extension.exists());
        assert!(!file.exists());

        assert_eq!(
            prepare_export_with_observation(request(&file), root, |_, _| {
                Err("synthetic observation refused".into())
            })
            .unwrap_err(),
            "synthetic observation refused"
        );
        assert_eq!(
            prepare_export_with_observation(request(&file), root, |_, _| {
                // Even a bounded observed string must fit the UTF-16 importer.
                Ok(("a".repeat(MAX_IMPORT_BYTES / 2), 1, 1))
            })
            .unwrap_err(),
            "Registry backup would exceed the supported import limit"
        );
        assert!(!file.exists());

        let id = new_plan(&file);
        assert!(!file.exists());
        let actual =
            tauri::async_runtime::block_on(crate::execute_registry_export(id.0.clone())).unwrap();
        assert!(actual.ok, "{:?}", actual.error);
        assert_eq!(std::fs::read(&file).unwrap(), bytes);
        assert!(
            tauri::async_runtime::block_on(crate::execute_registry_export(id.0.clone())).is_err()
        );

        let collision = root.join("collision.reg");
        let id = new_plan(&collision);
        std::fs::write(&collision, b"existing inert file").unwrap();
        let actual =
            tauri::async_runtime::block_on(crate::execute_registry_export(id.0.clone())).unwrap();
        assert!(!actual.ok);
        assert!(actual.error.unwrap().contains("already exists"));
        assert_eq!(std::fs::read(&collision).unwrap(), b"existing inert file");
        assert!(
            tauri::async_runtime::block_on(crate::execute_registry_export(id.0.clone())).is_err()
        );
        let cleaned_path = root.to_path_buf();
        drop(scratch);
        assert!(!cleaned_path.exists());
    }

    #[test]
    fn registry_backup_encoding_refuses_unimportable_size() {
        let text = "a\u{1f642}";
        let bytes = encode_backup_text(text, 8).unwrap();
        assert_eq!(bytes.len(), 8);
        assert_eq!(decode_reg_bytes(&bytes).unwrap(), text);
        assert!(encode_backup_text(text, 7).is_err());
        assert!(encode_backup_text("", 1).is_err());
        assert_eq!(encode_backup_text("", 2).unwrap(), [0xff, 0xfe]);
    }

    #[test]
    fn query_response_checks_names_and_cumulative_rendered_bytes() {
        let names = vec!["x".to_string(); 1025];
        assert!(validate_query_names(Some(&names))
            .unwrap_err()
            .contains("Too many"));
        assert!(validate_query_names(Some(&["\0".to_string()])).is_err());
        assert!(validate_query_names(Some(&["x".repeat(32768)])).is_err());
        let mut values = Vec::new();
        let mut used = 0;
        let raw = RawValue {
            kind: 3,
            bytes: vec![0, 255],
        };
        append_query_value(&mut values, &mut used, "x".to_string(), &raw, 11).unwrap();
        assert_eq!(used, 11);
        assert_eq!(values.len(), 1);
        assert_eq!(values[0].data, "00ff");
        assert!(append_query_value(&mut values, &mut used, "x".to_string(), &raw, 21).is_err());
        assert_eq!(values.len(), 1);
        assert_eq!(used, 11);
    }

    // An application hive is a new ordinary test file, opened by a private
    // handle. It is not mounted under HKCU/HKLM. Never substitute a real key
    // or an existing hive if Windows refuses the fixture.
    #[test]
    fn native_registry_values_in_private_application_hive() {
        use std::os::windows::fs::MetadataExt;
        use std::sync::atomic::{AtomicU64, Ordering};
        static SERIAL: AtomicU64 = AtomicU64::new(0);
        let parent = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .canonicalize()
            .unwrap();
        let root = parent.join(format!(
            "purgeon-private-hive-{}-{}",
            std::process::id(),
            SERIAL.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir(&root).unwrap();
        let root_canonical = root.canonicalize().unwrap();
        assert_eq!(root_canonical, root);
        let metadata = std::fs::symlink_metadata(&root).unwrap();
        assert!(metadata.is_dir());
        assert_eq!(metadata.file_attributes() & 0x400, 0);
        let file = root.join("fixture.hiv");
        assert_eq!(
            std::fs::symlink_metadata(&file).unwrap_err().kind(),
            std::io::ErrorKind::NotFound
        );

        let default = RawValue {
            kind: 3,
            bytes: vec![1, 0, 2],
        };
        let named = RawValue {
            kind: 4,
            bytes: 123u32.to_le_bytes().to_vec(),
        };
        {
            let hive = RegKey::load_app_key_with_flags(
                &file,
                KEY_READ | KEY_SET_VALUE | KEY_CREATE_SUB_KEY,
                REG_PROCESS_APPKEY,
            )
            .unwrap();
            assert!(enum_raw_values(&hive).unwrap().is_empty());
            assert!(enum_subkey_names(&hive).unwrap().is_empty());
            for name in ["First", "Second"] {
                let (child, _) = hive
                    .create_subkey_with_flags(name, KEY_READ | KEY_SET_VALUE)
                    .unwrap();
                assert!(enum_raw_values(&child).unwrap().is_empty());
            }
            let mut child_names = enum_subkey_names(&hive).unwrap();
            child_names.sort();
            assert_eq!(child_names, ["First", "Second"]);
            let private_root = || {
                hive.open_subkey_with_flags("", KEY_READ | KEY_CREATE_SUB_KEY | KEY_SET_VALUE)
                    .unwrap()
            };
            let parts = ["Exclusive".to_string(), "Leaf".to_string()];
            let fresh = create_from_root(private_root(), &parts, true).unwrap();
            set_raw(&fresh, "Marker", &default).unwrap();
            assert!(create_from_root(private_root(), &parts, true).is_err());
            let existing = create_from_root(private_root(), &parts, false).unwrap();
            assert_eq!(
                read_raw(&existing, "Marker").unwrap(),
                Some(default.clone())
            );
            assert!(create_from_root(private_root(), &[], true).is_err());
            drop(existing);
            drop(fresh);
            // Only a named child of this synthetic application-hive handle.
            hive.delete_subkey_all("Exclusive").unwrap();
            assert_eq!(enum_subkey_names(&hive).unwrap().len(), 2);
            // One additional private value exceeds the compiled reader's
            // 32 KiB cap while remaining within the inventory reader's cap.
            let larger = RawValue {
                kind: 3,
                bytes: vec![0x5a; 32769],
            };
            set_raw(&hive, "Larger", &larger).unwrap();
            assert!(read_value(&hive, "Larger")
                .unwrap_err()
                .contains("too large"));
            assert_eq!(read_raw(&hive, "Larger").unwrap(), Some(larger));
            write(&hive, "Larger", None).unwrap();
            assert!(read_raw(&hive, "missing").unwrap().is_none());
            assert!(read_value(&hive, "missing").unwrap().is_none());
            // Each mutation targets only this private handle, not a named
            // operating-system hive. Exercise the actual native adapters.
            set_raw(&hive, "", &default).unwrap();
            write(&hive, "Named", Some(&named)).unwrap();
            assert_eq!(read_raw(&hive, "").unwrap(), Some(default.clone()));
            assert_eq!(read_value(&hive, "Named").unwrap(), Some(named.clone()));
            let observed: std::collections::HashMap<_, _> =
                enum_raw_values(&hive).unwrap().into_iter().collect();
            assert_eq!(observed.len(), 2);
            assert_eq!(observed.get(""), Some(&default));
            assert_eq!(observed.get("Named"), Some(&named));
            assert!(query_held_key(&hive, None, 4096).unwrap().values.is_empty());
            let listed = query_held_key(&hive, Some(&[]), 4096).unwrap();
            assert!(listed.exists);
            assert_eq!(listed.values.len(), 2);
            let names = ["missing".to_string(), "Named".to_string(), String::new()];
            let selected = query_held_key(&hive, Some(&names), 4096).unwrap();
            assert_eq!(selected.values.len(), 2);
            assert_eq!(selected.values[0].name, "Named");
            assert_eq!(selected.values[0].data, "123");
            assert_eq!(selected.values[1].data, "010002");
            assert!(query_held_key(&hive, Some(&names), 12).is_err());
            assert!(query_held_key(&hive, Some(&[]), 12).is_err());
            let none = RawValue {
                kind: 0,
                bytes: vec![],
            };
            set_raw(&hive, "None", &none).unwrap();
            assert!(query_held_key(&hive, Some(&["None".to_string()]), 4096)
                .unwrap()
                .values
                .is_empty());
            assert_eq!(
                query_held_key(&hive, Some(&[]), 4096).unwrap().values.len(),
                3
            );
            write(&hive, "None", None).unwrap();
            let (text, keys, values) =
                export_held_tree(&hive, "HKEY_CURRENT_USER\\PrivateFixture", 4096).unwrap();
            assert_eq!((keys, values), (3, 2));
            let sections = parse_reg_text(&text).unwrap();
            assert_eq!(sections.len(), 3);
            assert_eq!(
                sections[0].values,
                [
                    (String::new(), Some(default.clone())),
                    ("Named".to_string(), Some(named.clone())),
                ]
            );
            // Value names containing a line break cannot be exported as an
            // assignment safely. The private application hive owns this
            // synthetic value; reject the whole observation and restore it.
            let rejected_name = "line\nbreak";
            assert!(read_raw(&hive, rejected_name).unwrap().is_none());
            set_raw(&hive, rejected_name, &default).unwrap();
            assert_eq!(
                read_raw(&hive, rejected_name).unwrap(),
                Some(default.clone())
            );
            assert_eq!(
                export_held_tree(&hive, "HKEY_CURRENT_USER\\PrivateFixture", 4096).unwrap_err(),
                "Registry value name cannot be exported safely",
            );
            write(&hive, rejected_name, None).unwrap();
            assert!(read_raw(&hive, rejected_name).unwrap().is_none());
            assert_eq!(
                export_held_tree(&hive, "HKEY_CURRENT_USER\\PrivateFixture", 4096).unwrap(),
                (text, keys, values),
            );
            assert!(export_held_tree(&hive, "HKEY_CURRENT_USER\\PrivateFixture", 70).is_err());
            assert!(export_held_tree(&hive, "HKEY_CURRENT_USER\\Bad\nHeader", 4096).is_err());
            assert!(read_raw(&hive, "Named\0Alias").is_err());
            assert!(set_raw(&hive, "Named\0Alias", &default).is_err());
            assert!(write(&hive, "Named\0Alias", None).is_err());
            assert_eq!(read_raw(&hive, "Named").unwrap(), Some(named.clone()));
            write(&hive, "Named", None).unwrap();
            assert!(read_raw(&hive, "Named").unwrap().is_none());
            assert_eq!(
                enum_raw_values(&hive).unwrap(),
                [(String::new(), default.clone())]
            );
        }
        // Close every owned handle before reopening the same app hive read-only.
        {
            let hive =
                RegKey::load_app_key_with_flags(&file, KEY_READ, REG_PROCESS_APPKEY).unwrap();
            assert_eq!(read_raw(&hive, "").unwrap(), Some(default));
            assert!(read_raw(&hive, "Named").unwrap().is_none());
        }
        // Remove only direct, ordinary files created in the fresh fixture root.
        // No recursive deletion. Unexpected directory/reparse entries hold the
        // fixture for inspection rather than expanding cleanup scope.
        for item in std::fs::read_dir(&root).unwrap() {
            let item = item.unwrap();
            let metadata = std::fs::symlink_metadata(item.path()).unwrap();
            assert!(metadata.is_file());
            assert_eq!(metadata.file_attributes() & 0x400, 0);
            let name = item.file_name();
            let name = name.to_str().unwrap();
            assert!(
                name == "fixture.hiv" || name.starts_with("fixture.hiv."),
                "unexpected fixture entry"
            );
            std::fs::remove_file(item.path()).unwrap();
        }
        std::fs::remove_dir(&root).unwrap();
    }

    // This fixture uses only checkout-owned files. It never creates a real
    // registry key, exports an existing key, or dispatches to native effects.
    #[test]
    fn registry_import_admission_contains_file_and_key_and_consumes_wrong_kind_plan() {
        use std::sync::atomic::{AtomicU64, Ordering};
        static SERIAL: AtomicU64 = AtomicU64::new(0);
        let parent = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let root = parent.join(format!(
            "purgeon-reg-admission-{}-{}",
            std::process::id(),
            SERIAL.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir(&root).unwrap();
        struct Scratch(PathBuf);
        impl Drop for Scratch {
            fn drop(&mut self) {
                // Preserve unexpected scratch evidence without double-panic.
                // Successful fixture teardown still fails on any extra leaf.
                if std::thread::panicking() {
                    return;
                }
                for name in ["fixture.reg", "fixture.txt"] {
                    let path = self.0.join(name);
                    if path.is_file() {
                        std::fs::remove_file(path).unwrap();
                    }
                }
                std::fs::remove_dir(&self.0).unwrap();
            }
        }
        let scratch = Scratch(root);
        let file = scratch.0.join("fixture.reg");
        let path_text = file.to_str().unwrap().to_string();
        let key = r"HKCU\Software\PurgeonTest";
        let request = || FileRequest {
            key: key.into(),
            file: path_text.clone(),
        };
        assert!(
            validate_reg_file(scratch.0.join("fixture.txt").to_str().unwrap(), &scratch.0)
                .unwrap_err()
                .contains(".reg extension")
        );
        assert!(validate_reg_file(&path_text, &scratch.0.join("missing")).is_err());
        let outside = parent.join(format!(
            "{}-outside.reg",
            scratch.0.file_name().unwrap().to_string_lossy()
        ));
        assert!(!outside.exists());
        assert!(validate_reg_file(outside.to_str().unwrap(), &scratch.0)
            .unwrap_err()
            .contains("inside the Purgeon data folder"));
        assert_eq!(validate_reg_file(&path_text, &scratch.0).unwrap(), file);
        assert!(
            prepare_import(request(), &scratch.0).is_err(),
            "missing file is not import evidence"
        );
        std::fs::write(&file, b"not a registry export").unwrap();
        assert!(prepare_import(request(), &scratch.0).is_err());
        std::fs::write(&file, b"Windows Registry Editor Version 5.00\n[HKCU\\Software\\PurgeonTestSuffix]\n@=\"fixture\"\n").unwrap();
        assert!(prepare_import(request(), &scratch.0)
            .unwrap_err()
            .contains("approved target key"));
        let protected_request = FileRequest {
            key: r"HKLM\Software\Microsoft\Windows".into(),
            file: path_text.clone(),
        };
        let denied = b"Windows Registry Editor Version 5.00\n[HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\PurgeonTest.exe]\n@=\"fixture\"\n[-HKLM\\Software\\Microsoft\\Windows]\n";
        std::fs::write(&file, denied).unwrap();
        assert_eq!(
            prepare_import(protected_request, &scratch.0).unwrap_err(),
            "Protected Windows key, left in place"
        );
        assert_eq!(std::fs::read(&file).unwrap().as_slice(), denied);
        for (invalid, reason) in [
            (
                "hex(6):01",
                "Registry link values cannot be written by this operation",
            ),
            ("hex(c):00", "Unsupported registry type"),
        ] {
            let data = format!("Windows Registry Editor Version 5.00\n[HKCU\\Software\\PurgeonTest]\n@=\"valid first value\"\n[HKCU\\Software\\PurgeonTest\\Child]\n\"Later\"={invalid}\n");
            std::fs::write(&file, data.as_bytes()).unwrap();
            assert_eq!(prepare_import(request(), &scratch.0).unwrap_err(), reason);
            assert_eq!(std::fs::read(&file).unwrap().as_slice(), data.as_bytes());
        }
        let data =
            b"Windows Registry Editor Version 5.00\n[HKCU\\Software\\PurgeonTest]\n@=\"fixture\"\n";
        std::fs::write(&file, data).unwrap();
        let plan = prepare_import(request(), &scratch.0).unwrap();
        assert_eq!(
            plan.summary,
            "Import 1 key section(s) into HKCU\\Software\\PurgeonTest"
        );
        assert!(plan.prior.is_none());
        // Wrong-kind dispatch consumes the one-shot plan without touching the
        // registry, and its second use must fail before any operation.
        assert_eq!(
            execute_export(&plan.id).unwrap_err(),
            "Registry plan kind does not match"
        );
        assert!(execute_import(&plan.id, None)
            .unwrap_err()
            .contains("missing or already used"));
        assert_eq!(std::fs::read(&file).unwrap().as_slice(), data);
        let prepared_hash = typed_hash(data);
        assert_eq!(read_import_file(&path_text).unwrap().as_slice(), data);
        let extended = format!(r"\\?\{path_text}");
        assert_eq!(read_import_file(&extended).unwrap().as_slice(), data);
        recheck_import_file(&path_text, &prepared_hash).unwrap();
        let mut replacement = data.to_vec();
        replacement[0] = b'X'; // Same length, different content.
        std::fs::write(&file, &replacement).unwrap();
        assert_eq!(
            recheck_import_file(&path_text, &prepared_hash).unwrap_err(),
            "Registry file changed after preparation; review again"
        );
        assert_eq!(std::fs::read(&file).unwrap(), replacement);

        std::fs::write(&file, []).unwrap();
        for length in [MAX_IMPORT_BYTES, MAX_IMPORT_BYTES + 1] {
            std::fs::OpenOptions::new()
                .write(true)
                .open(&file)
                .unwrap()
                .set_len(length as u64)
                .unwrap();
            if length == MAX_IMPORT_BYTES {
                let bounded = read_import_file(&path_text).unwrap();
                assert_eq!(bounded.len(), MAX_IMPORT_BYTES);
                assert_eq!(bounded[0], 0);
                assert_eq!(bounded[MAX_IMPORT_BYTES - 1], 0);
            } else {
                assert_eq!(
                    read_import_file(&path_text).unwrap_err(),
                    "Registry file is too large to import"
                );
                assert_eq!(
                    recheck_import_file(&path_text, &prepared_hash).unwrap_err(),
                    "Registry file is too large to import"
                );
                assert_eq!(std::fs::metadata(&file).unwrap().len(), length as u64);
            }
        }
        exercise_import_dispatch(&scratch.0, &file);
        exercise_write_service_dispatch(&scratch.0);
        // Both fixture leases were released. In-process use must leave no
        // durable execution marker. Retire only this owned ordinary test leaf;
        // unexpected contents or link type preserve the fixture for diagnosis.
        use std::os::windows::fs::MetadataExt;
        let marker = scratch.0.join("recovery.lock");
        let metadata = std::fs::symlink_metadata(&marker).unwrap();
        assert!(metadata.is_file() && metadata.file_attributes() & 0x400 == 0);
        assert!(std::fs::read(&marker).unwrap().is_empty());
        std::fs::remove_file(marker).unwrap();
    }

    #[test]
    fn bounded_import_reader_detects_growth_and_discards_partial_read_errors() {
        use std::io::{Error, Read};
        // Model a file that became larger after a pre-read metadata check.
        // The reader must stop after the first excess byte, not drain it.
        let mut growing = std::io::repeat(0).take((MAX_IMPORT_BYTES + 2) as u64);
        assert_eq!(
            read_import_bytes(&mut growing).unwrap_err(),
            "Registry file is too large to import"
        );
        assert_eq!(growing.limit(), 1);

        struct ReadFailure;
        impl Read for ReadFailure {
            fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
                Err(Error::other("injected partial import read"))
            }
        }
        let partial = std::io::Cursor::new(b"partial".as_slice()).chain(ReadFailure);
        assert_eq!(
            read_import_bytes(partial).unwrap_err(),
            "injected partial import read"
        );
    }

    const FIXTURE_KEY: &str = r"HKCU\Software\PurgeonSynthetic";
    const FIXTURE_SID: &str = "synthetic-caller";

    // The only backend under these tests is a closed script of in-memory
    // observations and results. An unexpected call or leftover expected call
    // fails the test; no Windows handle or recovery authorization is fabricated.
    #[derive(Debug)]
    enum Step {
        Open(u32, Result<Option<u32>, String>),
        Create(Result<u32, String>),
        CreateMissing(Result<u32, String>),
        Read(u32, String, Result<Option<RawValue>, String>),
        Set(u32, String, RawValue, Result<(), String>),
        DeleteValue(u32, String, std::io::Result<()>),
        TreeHash(Result<Option<String>, String>),
        DeleteTree(Result<(), String>),
    }

    struct ScriptedRegistry(
        std::collections::VecDeque<Step>,
        Option<String>,
        Option<String>,
    );
    impl ScriptedRegistry {
        fn new(steps: std::collections::VecDeque<Step>) -> Self {
            Self(steps, None, None)
        }
        fn with_caller(steps: std::collections::VecDeque<Step>, caller: String) -> Self {
            Self(steps, Some(caller), None)
        }
        fn with_held_lease(mut self, token: &str) -> Self {
            self.2 = Some(token.into());
            self
        }
        fn next(&mut self) -> Step {
            if let Some(token) = &self.2 {
                assert!(crate::recovery_lease::release(token)
                    .unwrap_err()
                    .contains("retained"));
            }
            self.0.pop_front().expect("unexpected registry effect")
        }
        fn scope(&self, short: &str, sid: &str) {
            assert_eq!(short, FIXTURE_KEY);
            // Preserve the original fixture-only caller in existing tests.
            // The real-dispatch test checks the broker caller without logging it.
            assert!(
                sid == self.1.as_deref().unwrap_or(FIXTURE_SID),
                "unexpected caller scope"
            );
        }
    }
    impl RegistryWriteIo for ScriptedRegistry {
        type Key = u32;
        fn open(&mut self, short: &str, sid: &str, access: u32) -> Result<Option<u32>, String> {
            self.scope(short, sid);
            match self.next() {
                Step::Open(expected, result) => {
                    assert_eq!(access, expected);
                    result
                }
                other => panic!("unexpected open; scripted {other:?}"),
            }
        }
        fn create(&mut self, short: &str, sid: &str) -> Result<u32, String> {
            self.scope(short, sid);
            match self.next() {
                Step::Create(result) => result,
                other => panic!("unexpected create; scripted {other:?}"),
            }
        }
        fn create_missing(&mut self, short: &str, sid: &str) -> Result<u32, String> {
            self.scope(short, sid);
            match self.next() {
                Step::CreateMissing(result) => result,
                other => panic!("unexpected create-missing; scripted {other:?}"),
            }
        }
        fn read_raw(&mut self, key: &u32, name: &str) -> Result<Option<RawValue>, String> {
            match self.next() {
                Step::Read(expected, expected_name, result) => {
                    assert_eq!(*key, expected);
                    assert_eq!(name, expected_name);
                    result
                }
                other => panic!("unexpected read; scripted {other:?}"),
            }
        }
        fn set_raw(&mut self, key: &u32, name: &str, raw: &RawValue) -> Result<(), String> {
            match self.next() {
                Step::Set(expected, expected_name, expected_raw, result) => {
                    assert_eq!(*key, expected);
                    assert_eq!(name, expected_name);
                    assert_eq!(*raw, expected_raw);
                    result
                }
                other => panic!("unexpected set; scripted {other:?}"),
            }
        }
        fn delete_value(&mut self, key: &u32, name: &str) -> std::io::Result<()> {
            match self.next() {
                Step::DeleteValue(expected, expected_name, result) => {
                    assert_eq!(*key, expected);
                    assert_eq!(name, expected_name);
                    result
                }
                other => panic!("unexpected value deletion; scripted {other:?}"),
            }
        }
        fn capture_tree_hash(&mut self, short: &str, sid: &str) -> Result<Option<String>, String> {
            self.scope(short, sid);
            match self.next() {
                Step::TreeHash(result) => result,
                other => panic!("unexpected tree observation; scripted {other:?}"),
            }
        }
        fn delete_tree(&mut self, short: &str, sid: &str) -> Result<(), String> {
            self.scope(short, sid);
            match self.next() {
                Step::DeleteTree(result) => result,
                other => panic!("unexpected tree deletion; scripted {other:?}"),
            }
        }
    }

    fn scripted_write(
        request: WriteRequest,
        before: Before,
        target: Option<RawValue>,
        steps: Vec<Step>,
    ) -> Result<OpResult, String> {
        let mut io = ScriptedRegistry::new(steps.into());
        let result =
            apply_prepared_write(&mut io, &request, FIXTURE_KEY, FIXTURE_SID, target, &before);
        assert!(io.0.is_empty(), "expected effects not observed: {:?}", io.0);
        result
    }
    fn value(n: u8) -> RawValue {
        RawValue {
            kind: 3,
            bytes: vec![n],
        }
    }
    fn set_request() -> WriteRequest {
        WriteRequest::SetValue {
            key: FIXTURE_KEY.into(),
            name: None,
            value_type: "REG_BINARY".into(),
            data: "02".into(),
        }
    }
    fn delete_request() -> WriteRequest {
        WriteRequest::DeleteValue {
            key: FIXTURE_KEY.into(),
            name: Some("owned-value".into()),
        }
    }
    fn tree_request() -> WriteRequest {
        WriteRequest::DeleteKey {
            key: FIXTURE_KEY.into(),
        }
    }
    fn create_request() -> WriteRequest {
        WriteRequest::CreateKey {
            key: FIXTURE_KEY.into(),
        }
    }
    fn prior_value(exists: bool, raw: Option<RawValue>) -> Before {
        Before::Value {
            key_existed: exists,
            raw,
        }
    }
    fn assert_failure(result: Result<OpResult, String>, expected: &str) {
        let result = result.unwrap();
        assert!(!result.ok);
        assert_eq!(result.error.as_deref(), Some(expected));
    }
    fn assert_verified(result: Result<OpResult, String>) {
        let result = result.unwrap();
        assert!(result.ok);
        assert!(result.error.is_none());
    }

    #[test]
    fn prepared_write_refuses_changed_or_unreadable_state_before_any_mutation() {
        for steps in [
            vec![Step::Open(KEY_READ, Ok(None))],
            vec![
                Step::Open(KEY_READ, Ok(Some(10))),
                Step::Read(10, "".into(), Ok(Some(value(9)))),
            ],
        ] {
            assert!(scripted_write(
                set_request(),
                prior_value(true, Some(value(1))),
                Some(value(2)),
                steps
            )
            .unwrap_err()
            .contains("changed after preparation"));
        }
        for (steps, expected) in [
            (
                vec![Step::Open(KEY_READ, Err("access denied".into()))],
                "access denied",
            ),
            (
                vec![
                    Step::Open(KEY_READ, Ok(Some(10))),
                    Step::Read(10, "".into(), Err("read failed".into())),
                ],
                "read failed",
            ),
        ] {
            assert_eq!(
                scripted_write(
                    set_request(),
                    prior_value(true, Some(value(1))),
                    Some(value(2)),
                    steps
                )
                .unwrap_err(),
                expected
            );
        }
        assert!(scripted_write(
            tree_request(),
            Before::Key {
                existed: true,
                tree_hash: Some("before".into())
            },
            None,
            vec![Step::TreeHash(Ok(Some("after".into())))]
        )
        .unwrap_err()
        .contains("changed after preparation"));
        assert_eq!(
            scripted_write(
                tree_request(),
                Before::Key {
                    existed: true,
                    tree_hash: Some("before".into())
                },
                None,
                vec![Step::TreeHash(Err("tree unreadable".into()))]
            )
            .unwrap_err(),
            "tree unreadable"
        );
        assert!(scripted_write(
            create_request(),
            Before::Create { existed: false },
            None,
            vec![Step::Open(KEY_READ, Ok(Some(10)))]
        )
        .unwrap_err()
        .contains("changed after preparation"));
        assert_eq!(
            scripted_write(
                set_request(),
                Before::Create { existed: true },
                Some(value(2)),
                vec![]
            )
            .unwrap_err(),
            "Registry plan state does not match"
        );
    }

    #[test]
    fn read_only_preparation_captures_exact_prior_observations_without_effects() {
        let mut io = ScriptedRegistry::new(
            vec![
                Step::Open(KEY_READ, Ok(Some(10))),
                Step::Read(10, "".into(), Ok(Some(value(1)))),
            ]
            .into(),
        );
        let (target, before, prior) =
            observe_prepared_write(&mut io, &set_request(), FIXTURE_KEY, FIXTURE_SID).unwrap();
        assert_eq!(target, Some(value(2)));
        assert!(
            matches!(before, Before::Value { key_existed: true, raw: Some(ref raw) } if raw == &value(1))
        );
        let prior = prior.unwrap();
        assert!(prior.key_existed);
        assert_eq!(prior.value_existed, Some(true));
        assert_eq!(prior.value_kind.as_deref(), Some("Binary"));
        assert_eq!(prior.data.as_deref(), Some("01"));
        assert!(io.0.is_empty());

        let mut io = ScriptedRegistry::new(vec![Step::Open(KEY_READ, Ok(None))].into());
        let (target, before, prior) =
            observe_prepared_write(&mut io, &delete_request(), FIXTURE_KEY, FIXTURE_SID).unwrap();
        assert!(target.is_none());
        assert!(matches!(
            before,
            Before::Value {
                key_existed: false,
                raw: None
            }
        ));
        assert_eq!(prior.unwrap().value_existed, Some(false));
        assert!(io.0.is_empty());

        for hash in [Some("known-tree".to_string()), None] {
            let mut io = ScriptedRegistry::new(vec![Step::TreeHash(Ok(hash.clone()))].into());
            let (_, before, prior) =
                observe_prepared_write(&mut io, &tree_request(), FIXTURE_KEY, FIXTURE_SID).unwrap();
            assert!(
                matches!(before, Before::Key { existed, tree_hash } if existed == hash.is_some() && tree_hash == hash)
            );
            assert_eq!(prior.unwrap().key_existed, hash.is_some());
            assert!(io.0.is_empty());
        }
        for key in [Some(10), None] {
            let mut io = ScriptedRegistry::new(vec![Step::Open(KEY_READ, Ok(key))].into());
            let (_, before, prior) =
                observe_prepared_write(&mut io, &create_request(), FIXTURE_KEY, FIXTURE_SID)
                    .unwrap();
            assert!(matches!(before, Before::Create { existed } if existed == key.is_some()));
            assert_eq!(prior.unwrap().key_existed, key.is_some());
            assert!(io.0.is_empty());
        }
    }

    #[test]
    fn registry_value_mutation_refuses_key_or_value_changes_on_write_handle() {
        for last in [
            vec![Step::Open(KEY_SET_VALUE, Ok(None))],
            vec![
                Step::Open(KEY_SET_VALUE, Ok(Some(20))),
                Step::Read(20, "".into(), Ok(Some(value(9)))),
            ],
        ] {
            let mut steps = vec![
                Step::Open(KEY_READ, Ok(Some(10))),
                Step::Read(10, "".into(), Ok(Some(value(1)))),
            ];
            steps.extend(last);
            assert!(scripted_write(
                set_request(),
                prior_value(true, Some(value(1))),
                Some(value(2)),
                steps
            )
            .is_err());
        }
        for last in [
            vec![Step::Open(KEY_SET_VALUE, Ok(Some(20)))],
            vec![
                Step::Open(KEY_SET_VALUE, Ok(None)),
                Step::CreateMissing(Ok(30)),
                Step::Read(30, "".into(), Ok(Some(value(9)))),
            ],
        ] {
            let mut steps = vec![Step::Open(KEY_READ, Ok(None))];
            steps.extend(last);
            assert!(scripted_write(
                set_request(),
                prior_value(false, None),
                Some(value(2)),
                steps
            )
            .is_err());
        }
        assert!(scripted_write(
            delete_request(),
            prior_value(true, Some(value(1))),
            None,
            vec![
                Step::Open(KEY_READ, Ok(Some(10))),
                Step::Read(10, "owned-value".into(), Ok(Some(value(1)))),
                Step::Open(KEY_SET_VALUE, Ok(Some(20))),
                Step::Read(20, "owned-value".into(), Ok(Some(value(9))))
            ]
        )
        .is_err());
        // A create request for an already existing key is a true no-op.
        assert_verified(scripted_write(
            create_request(),
            Before::Create { existed: true },
            None,
            vec![Step::Open(KEY_READ, Ok(Some(10)))],
        ));
    }

    #[test]
    fn set_value_uses_same_write_handle_for_exact_readback_and_never_reports_unverified_success() {
        let before_steps = || {
            vec![
                Step::Open(KEY_READ, Ok(Some(10))),
                Step::Read(10, "".into(), Ok(Some(value(1)))),
            ]
        };
        for (observation, verified) in [
            (Ok(Some(value(2))), true),
            (Ok(Some(value(3))), false),
            (Ok(None), false),
            (Err("readback denied".into()), false),
        ] {
            let mut steps = before_steps();
            steps.extend([
                Step::Open(KEY_SET_VALUE, Ok(Some(20))),
                Step::Read(20, "".into(), Ok(Some(value(1)))),
                Step::Set(20, "".into(), value(2), Ok(())),
                Step::Read(20, "".into(), observation),
            ]);
            let result = scripted_write(
                set_request(),
                prior_value(true, Some(value(1))),
                Some(value(2)),
                steps,
            );
            if verified {
                assert_verified(result);
            } else {
                assert_failure(result, "Registry write could not be verified after writing");
            }
        }
        let mut steps = before_steps();
        steps.extend([
            Step::Open(KEY_SET_VALUE, Ok(Some(20))),
            Step::Read(20, "".into(), Ok(Some(value(1)))),
            Step::Set(20, "".into(), value(2), Err("write denied".into())),
        ]);
        assert_failure(
            scripted_write(
                set_request(),
                prior_value(true, Some(value(1))),
                Some(value(2)),
                steps,
            ),
            "write denied",
        );
        assert_eq!(
            scripted_write(
                set_request(),
                prior_value(true, Some(value(1))),
                None,
                before_steps()
            )
            .unwrap_err(),
            "Registry plan is missing its value"
        );
        assert_verified(scripted_write(
            set_request(),
            prior_value(false, None),
            Some(value(2)),
            vec![
                Step::Open(KEY_READ, Ok(None)),
                Step::Open(KEY_SET_VALUE, Ok(None)),
                Step::CreateMissing(Ok(30)),
                Step::Read(30, "".into(), Ok(None)),
                Step::Set(30, "".into(), value(2), Ok(())),
                Step::Read(30, "".into(), Ok(Some(value(2)))),
            ],
        ));
        assert_eq!(
            scripted_write(
                set_request(),
                prior_value(false, None),
                Some(value(2)),
                vec![
                    Step::Open(KEY_READ, Ok(None)),
                    Step::Open(KEY_SET_VALUE, Ok(None)),
                    Step::CreateMissing(Err("create denied".into())),
                ]
            )
            .unwrap_err(),
            "create denied"
        );
    }

    #[test]
    fn delete_value_requires_existing_exact_value_and_verifies_same_handle_absence() {
        let before_steps = || {
            vec![
                Step::Open(KEY_READ, Ok(Some(10))),
                Step::Read(10, "owned-value".into(), Ok(Some(value(1)))),
            ]
        };
        assert_failure(
            scripted_write(
                delete_request(),
                prior_value(false, None),
                None,
                vec![Step::Open(KEY_READ, Ok(None))],
            ),
            NOT_FOUND_TEXT,
        );
        let mut steps = before_steps();
        steps.push(Step::Open(KEY_SET_VALUE, Ok(None)));
        assert_failure(
            scripted_write(
                delete_request(),
                prior_value(true, Some(value(1))),
                None,
                steps,
            ),
            NOT_FOUND_TEXT,
        );
        for (observation, verified) in [
            (Ok(None), true),
            (Ok(Some(value(1))), false),
            (Err("readback denied".into()), false),
        ] {
            let mut steps = before_steps();
            steps.extend([
                Step::Open(KEY_SET_VALUE, Ok(Some(20))),
                Step::Read(20, "owned-value".into(), Ok(Some(value(1)))),
                Step::DeleteValue(20, "owned-value".into(), Ok(())),
                Step::Read(20, "owned-value".into(), observation),
            ]);
            let result = scripted_write(
                delete_request(),
                prior_value(true, Some(value(1))),
                None,
                steps,
            );
            if verified {
                assert_verified(result);
            } else {
                assert_failure(result, "Registry value is still present after deletion");
            }
        }
        for code in [2, 5] {
            let error = std::io::Error::from_raw_os_error(code);
            let expected = if code == 2 {
                NOT_FOUND_TEXT.into()
            } else {
                error.to_string()
            };
            let mut steps = before_steps();
            steps.extend([
                Step::Open(KEY_SET_VALUE, Ok(Some(20))),
                Step::Read(20, "owned-value".into(), Ok(Some(value(1)))),
                Step::DeleteValue(20, "owned-value".into(), Err(error)),
            ]);
            assert_failure(
                scripted_write(
                    delete_request(),
                    prior_value(true, Some(value(1))),
                    None,
                    steps,
                ),
                &expected,
            );
        }
    }

    #[test]
    fn tree_delete_and_key_create_report_verified_results_only_after_rechecking() {
        let prior_tree = || Before::Key {
            existed: true,
            tree_hash: Some("before".into()),
        };
        assert_failure(
            scripted_write(
                tree_request(),
                Before::Key {
                    existed: false,
                    tree_hash: None,
                },
                None,
                vec![Step::TreeHash(Ok(None))],
            ),
            NOT_FOUND_TEXT,
        );
        assert_failure(
            scripted_write(
                tree_request(),
                prior_tree(),
                None,
                vec![
                    Step::TreeHash(Ok(Some("before".into()))),
                    Step::DeleteTree(Err("delete denied".into())),
                ],
            ),
            "delete denied",
        );
        for (observation, verified) in [
            (Ok(None), true),
            (Ok(Some(20)), false),
            (Err("readback denied".into()), false),
        ] {
            let result = scripted_write(
                tree_request(),
                prior_tree(),
                None,
                vec![
                    Step::TreeHash(Ok(Some("before".into()))),
                    Step::DeleteTree(Ok(())),
                    Step::Open(KEY_READ, observation),
                ],
            );
            if verified {
                assert_verified(result);
            } else {
                assert_failure(result, "Registry key is still present after deletion");
            }
        }
        assert_failure(
            scripted_write(
                create_request(),
                Before::Create { existed: false },
                None,
                vec![
                    Step::Open(KEY_READ, Ok(None)),
                    Step::CreateMissing(Err("create denied".into())),
                ],
            ),
            "create denied",
        );
        for (observation, verified) in [
            (Ok(Some(20)), true),
            (Ok(None), false),
            (Err("readback denied".into()), false),
        ] {
            let result = scripted_write(
                create_request(),
                Before::Create { existed: false },
                None,
                vec![
                    Step::Open(KEY_READ, Ok(None)),
                    Step::CreateMissing(Ok(20)),
                    Step::Open(KEY_READ, observation),
                ],
            );
            if verified {
                assert_verified(result);
            } else {
                assert_failure(result, "Registry key could not be verified after creation");
            }
        }
    }
    fn import_section(values: Vec<(String, Option<RawValue>)>) -> RegSection {
        RegSection {
            path: FIXTURE_KEY.into(),
            delete: false,
            values,
        }
    }

    fn import_tree_delete() -> RegSection {
        RegSection {
            path: FIXTURE_KEY.into(),
            delete: true,
            values: vec![],
        }
    }

    // Exercise the actual consumed-plan admission path with a closed
    // backend. Only the final registry effects are substituted. All file
    // reads, digest checks, caller checks and lease refusal are real.
    struct TestRecoveryLease(String);
    impl TestRecoveryLease {
        fn acquire(root: &Path) -> Self {
            Self(crate::recovery_lease::acquire(root).unwrap())
        }
    }
    impl Drop for TestRecoveryLease {
        fn drop(&mut self) {
            let _ = crate::recovery_lease::release(&self.0);
        }
    }

    fn exercise_import_dispatch(root: &Path, file: &Path) {
        let lease = TestRecoveryLease::acquire(root);
        let request = || FileRequest {
            key: FIXTURE_KEY.into(),
            file: file.to_str().unwrap().to_string(),
        };
        let original =
            format!("Windows Registry Editor Version 5.00\n[{FIXTURE_KEY}]\n\"fixture\"=hex:02\n");
        let changed = original.replace("hex:02", "hex:03");
        assert_ne!(original, changed);
        assert_eq!(original.len(), changed.len());
        let caller_sid = broker::current_sid().unwrap();
        std::fs::write(file, &original).unwrap();

        // An inert foreign-kind plan in the private plan store is not
        // authorization to import or to touch a real SCM service.
        let wrong = store_plan(Pending {
            kind: PendingKind::Service {
                name: "SyntheticService".into(),
                action: ServiceAction::Delete,
                before_mode: None,
                existed: false,
            },
            caller_sid: caller_sid.clone(),
            prepared: Instant::now(),
        })
        .unwrap();
        let mut none = ScriptedRegistry::new(std::collections::VecDeque::new());
        assert_eq!(
            execute_import_with_io(&wrong, None, &mut none).unwrap_err(),
            "Registry plan kind does not match"
        );
        assert!(execute_import_with_io(&wrong, None, &mut none)
            .unwrap_err()
            .contains("missing or already used"));

        // A supplied invalid lease must refuse even before an altered file is
        // rechecked, and consuming that plan must still forbid a later retry.
        let denied = prepare_import(request(), root).unwrap();
        std::fs::write(file, &changed).unwrap();
        assert_eq!(
            execute_import_with_io(&denied.id, Some("invalid-synthetic-lease"), &mut none)
                .unwrap_err(),
            "Unknown recovery lease"
        );
        std::fs::write(file, &original).unwrap();
        assert!(execute_import_with_io(&denied.id, None, &mut none)
            .unwrap_err()
            .contains("missing or already used"));

        let stale = prepare_import(request(), root).unwrap();
        std::fs::write(file, &changed).unwrap();
        assert_eq!(
            execute_import_with_io(&stale.id, Some(&lease.0), &mut none).unwrap_err(),
            "Registry file changed after preparation; review again"
        );
        crate::recovery_lease::validate(&lease.0).unwrap();
        assert_eq!(std::fs::read(file).unwrap().as_slice(), changed.as_bytes());
        std::fs::write(file, &original).unwrap();
        assert!(execute_import_with_io(&stale.id, None, &mut none)
            .unwrap_err()
            .contains("missing or already used"));

        let oversized = prepare_import(request(), root).unwrap();
        std::fs::OpenOptions::new()
            .write(true)
            .open(file)
            .unwrap()
            .set_len((MAX_IMPORT_BYTES + 1) as u64)
            .unwrap();
        assert_eq!(
            execute_import_with_io(&oversized.id, None, &mut none).unwrap_err(),
            "Registry file is too large to import"
        );
        std::fs::write(file, &original).unwrap();
        assert!(execute_import_with_io(&oversized.id, None, &mut none)
            .unwrap_err()
            .contains("missing or already used"));

        let missing = prepare_import(request(), root).unwrap();
        std::fs::remove_file(file).unwrap();
        assert!(execute_import_with_io(&missing.id, None, &mut none).is_err());
        std::fs::write(file, &original).unwrap();
        assert!(execute_import_with_io(&missing.id, None, &mut none)
            .unwrap_err()
            .contains("missing or already used"));
        assert!(none.0.is_empty());

        // A fresh, unchanged plan can reach only the scripted registry. It
        // must carry the prepared caller and exact parsed value, once.
        for use_lease in [false, true] {
            let ready = prepare_import(request(), root).unwrap();
            let mut io = ScriptedRegistry::with_caller(
                vec![
                    Step::Create(Ok(20)),
                    Step::Set(20, "fixture".into(), value(2), Ok(())),
                    Step::Read(20, "fixture".into(), Ok(Some(value(2)))),
                ]
                .into(),
                caller_sid.clone(),
            );
            if use_lease {
                io = io.with_held_lease(&lease.0);
            }
            assert_verified(execute_import_with_io(
                &ready.id,
                use_lease.then_some(lease.0.as_str()),
                &mut io,
            ));
            crate::recovery_lease::validate(&lease.0).unwrap();
            assert!(io.0.is_empty());
            assert!(execute_import_with_io(&ready.id, None, &mut none)
                .unwrap_err()
                .contains("missing or already used"));
        }
        assert_eq!(std::fs::read(file).unwrap().as_slice(), original.as_bytes());
        crate::recovery_lease::release(&lease.0).unwrap();
    }

    // The guard retires only its own fixture plan if an assertion panics.
    // It uses the real take path and never executes a native operation.
    struct TestPlanId(String);
    impl Drop for TestPlanId {
        fn drop(&mut self) {
            let _ = take_plan(&self.0);
        }
    }

    fn prepare_scripted_write(caller: &str) -> TestPlanId {
        let mut io = ScriptedRegistry::with_caller(
            vec![
                Step::Open(KEY_READ, Ok(Some(10))),
                Step::Read(10, "".into(), Ok(Some(value(1)))),
            ]
            .into(),
            caller.to_string(),
        );
        let plan = prepare_write_with_io(set_request(), &mut io).unwrap();
        let id = TestPlanId(plan.id);
        assert_eq!(
            plan.summary,
            format!("Set value (Default) under {FIXTURE_KEY}")
        );
        let prior = plan.prior.unwrap();
        assert!(prior.key_existed);
        assert_eq!(prior.value_existed, Some(true));
        assert_eq!(prior.value_kind.as_deref(), Some("Binary"));
        assert_eq!(prior.data.as_deref(), Some("01"));
        assert!(io.0.is_empty());
        id
    }

    fn prepare_scripted_service() -> TestPlanId {
        let mut steps = service_observed("demand");
        service_finish(&mut steps, false);
        let mut io = ScriptedServiceIo::new(steps);
        let plan = prepare_service_with_io(
            ServiceRequest::SetStartMode {
                name: "SyntheticService".into(),
                mode: "delayed-auto".into(),
            },
            &mut io,
        )
        .unwrap();
        let id = TestPlanId(plan.id);
        assert_eq!(
            plan.summary,
            "Set the start mode of service SyntheticService"
        );
        let prior = plan.prior.unwrap();
        assert!(prior.key_existed);
        assert_eq!(prior.value_existed, None);
        assert_eq!(prior.value_kind.as_deref(), Some("ServiceStartMode"));
        assert_eq!(prior.data.as_deref(), Some("demand"));
        io.finish();
        id
    }

    // Run these inside the existing plan-admission test so the additional
    // cases do not create another concurrently reserving registry test.
    // Only one unique plan is live at a time, even in failure cases.
    fn exercise_write_service_dispatch(root: &Path) {
        let lease = TestRecoveryLease::acquire(root);
        let caller = broker::current_sid().unwrap();
        let mut no_write = ScriptedRegistry::new(std::collections::VecDeque::new());
        let mut no_service = ScriptedServiceIo::new(vec![]);
        let wrong = prepare_scripted_write(&caller);
        assert_eq!(
            execute_service_with_io(&wrong.0, None, &mut no_service).unwrap_err(),
            "Registry plan kind does not match",
        );
        assert!(execute_write_with_io(&wrong.0, None, &mut no_write)
            .unwrap_err()
            .contains("missing or already used"));
        let wrong = prepare_scripted_service();
        assert_eq!(
            execute_write_with_io(&wrong.0, None, &mut no_write).unwrap_err(),
            "Registry plan kind does not match",
        );
        assert!(execute_service_with_io(&wrong.0, None, &mut no_service)
            .unwrap_err()
            .contains("missing or already used"));

        let denied = prepare_scripted_write(&caller);
        assert_eq!(
            execute_write_with_io(&denied.0, Some("invalid-synthetic-lease"), &mut no_write)
                .unwrap_err(),
            "Unknown recovery lease",
        );
        assert!(execute_write_with_io(&denied.0, None, &mut no_write)
            .unwrap_err()
            .contains("missing or already used"));
        let denied = prepare_scripted_service();
        assert_eq!(
            execute_service_with_io(&denied.0, Some("invalid-synthetic-lease"), &mut no_service)
                .unwrap_err(),
            "Unknown recovery lease",
        );
        assert!(execute_service_with_io(&denied.0, None, &mut no_service)
            .unwrap_err()
            .contains("missing or already used"));

        // An inert foreign-caller record exercises the actual caller
        // binding. Do not insert a synthetic expired record: the shared
        // store legitimately prunes those while other tests reserve plans.
        let foreign = TestPlanId(
            store_plan(Pending {
                kind: PendingKind::Service {
                    name: "SyntheticService".into(),
                    action: ServiceAction::Delete,
                    before_mode: None,
                    existed: false,
                },
                caller_sid: FIXTURE_SID.into(),
                prepared: Instant::now(),
            })
            .unwrap(),
        );
        assert_eq!(
            execute_service_with_io(&foreign.0, None, &mut no_service).unwrap_err(),
            "Registry caller identity changed",
        );
        assert!(execute_service_with_io(&foreign.0, None, &mut no_service)
            .unwrap_err()
            .contains("missing or already used"));

        for late in [false, true] {
            let stale = prepare_scripted_write(&caller);
            let mut steps = vec![Step::Open(KEY_READ, Ok(Some(10)))];
            steps.push(Step::Read(
                10,
                "".into(),
                Ok(Some(if late { value(1) } else { value(9) })),
            ));
            if late {
                steps.extend([
                    Step::Open(KEY_SET_VALUE, Ok(Some(20))),
                    Step::Read(20, "".into(), Ok(Some(value(9)))),
                ]);
            }
            let mut io = ScriptedRegistry::with_caller(steps.into(), caller.clone())
                .with_held_lease(&lease.0);
            let expected = if late {
                "Registry value changed before writing; review again"
            } else {
                "Registry state changed after preparation; review again"
            };
            assert_eq!(
                execute_write_with_io(&stale.0, Some(&lease.0), &mut io).unwrap_err(),
                expected
            );
            crate::recovery_lease::validate(&lease.0).unwrap();
            assert!(io.0.is_empty());
            assert!(execute_write_with_io(&stale.0, None, &mut no_write)
                .unwrap_err()
                .contains("missing or already used"));

            let stale = prepare_scripted_service();
            let mut steps = service_observed(if late { "demand" } else { "disabled" });
            if late {
                steps.extend([
                    ServiceStep::Open(1, SERVICE_CHANGE_CONFIG | SERVICE_QUERY_CONFIG, Ok(3)),
                    ServiceStep::Query(3, Ok("disabled".into())),
                ]);
            }
            service_finish(&mut steps, late);
            let mut io = ScriptedServiceIo::new(steps).with_held_lease(&lease.0);
            let expected = if late {
                "Service state changed before configuration; review again"
            } else {
                "Service state changed after preparation; review again"
            };
            assert_eq!(
                execute_service_with_io(&stale.0, Some(&lease.0), &mut io).unwrap_err(),
                expected
            );
            crate::recovery_lease::validate(&lease.0).unwrap();
            io.finish();
            assert!(execute_service_with_io(&stale.0, None, &mut no_service)
                .unwrap_err()
                .contains("missing or already used"));
        }

        // Bind the existing raw value to an actual DeleteValue plan. A
        // changed observation must refuse the deletion, and consume it.
        let mut io = ScriptedRegistry::with_caller(
            vec![
                Step::Open(KEY_READ, Ok(Some(10))),
                Step::Read(10, "owned-value".into(), Ok(Some(value(0x81)))),
            ]
            .into(),
            caller.clone(),
        );
        let plan = prepare_write_with_io(delete_request(), &mut io).unwrap();
        let deletion = TestPlanId(plan.id);
        assert_eq!(
            plan.summary,
            format!("Delete value owned-value under {FIXTURE_KEY}")
        );
        let prior = plan.prior.unwrap();
        assert!(prior.key_existed);
        assert_eq!(prior.value_existed, Some(true));
        assert_eq!(prior.value_kind.as_deref(), Some("Binary"));
        assert_eq!(prior.data.as_deref(), Some("81"));
        assert!(io.0.is_empty());
        let mut io = ScriptedRegistry::with_caller(
            vec![
                Step::Open(KEY_READ, Ok(Some(11))),
                Step::Read(11, "owned-value".into(), Ok(Some(value(0x82)))),
            ]
            .into(),
            caller.clone(),
        );
        assert_eq!(
            execute_write_with_io(&deletion.0, None, &mut io).unwrap_err(),
            "Registry state changed after preparation; review again"
        );
        assert!(io.0.is_empty());
        assert!(execute_write_with_io(&deletion.0, None, &mut no_write)
            .unwrap_err()
            .contains("missing or already used"));

        for use_lease in [false, true] {
            let ready = prepare_scripted_write(&caller);
            let mut io = ScriptedRegistry::with_caller(
                vec![
                    Step::Open(KEY_READ, Ok(Some(10))),
                    Step::Read(10, "".into(), Ok(Some(value(1)))),
                    Step::Open(KEY_SET_VALUE, Ok(Some(20))),
                    Step::Read(20, "".into(), Ok(Some(value(1)))),
                    Step::Set(20, "".into(), value(2), Ok(())),
                    Step::Read(20, "".into(), Ok(Some(value(2)))),
                ]
                .into(),
                caller.clone(),
            );
            if use_lease {
                io = io.with_held_lease(&lease.0);
            }
            assert_verified(execute_write_with_io(
                &ready.0,
                use_lease.then_some(lease.0.as_str()),
                &mut io,
            ));
            crate::recovery_lease::validate(&lease.0).unwrap();
            assert!(io.0.is_empty());
            assert!(execute_write_with_io(&ready.0, None, &mut no_write)
                .unwrap_err()
                .contains("missing or already used"));
        }

        for use_lease in [false, true] {
            let ready = prepare_scripted_service();
            let mut steps = service_mutation(SERVICE_CHANGE_CONFIG);
            steps.extend([
                ServiceStep::ChangeType(3, 2, Ok(())),
                ServiceStep::ChangeDelayed(3, true, Ok(())),
                ServiceStep::Query(3, Ok("delayed-auto".into())),
            ]);
            service_finish(&mut steps, true);
            let mut io = ScriptedServiceIo::new(steps);
            if use_lease {
                io = io.with_held_lease(&lease.0);
            }
            assert_verified(execute_service_with_io(
                &ready.0,
                use_lease.then_some(lease.0.as_str()),
                &mut io,
            ));
            crate::recovery_lease::validate(&lease.0).unwrap();
            io.finish();
            assert!(execute_service_with_io(&ready.0, None, &mut no_service)
                .unwrap_err()
                .contains("missing or already used"));
        }
        assert!(no_write.0.is_empty());
        no_service.finish();
        crate::recovery_lease::release(&lease.0).unwrap();
    }

    fn scripted_import(sections: &[RegSection], steps: Vec<Step>) -> Result<OpResult, String> {
        let mut io = ScriptedRegistry::new(steps.into());
        let result = apply_import_sections(&mut io, sections, FIXTURE_SID);
        assert!(io.0.is_empty(), "expected effects not observed: {:?}", io.0);
        result
    }

    fn assert_partial_import(result: Result<OpResult, String>, reason: &str) {
        let result = result.unwrap();
        assert!(!result.ok);
        let error = result.error.unwrap();
        assert!(error.contains(reason), "{error}");
        assert!(
            error.contains("may be partially applied; review state before retrying"),
            "{error}"
        );
    }

    #[test]
    fn import_requires_exact_ordered_readback_and_stops_at_later_failure() {
        let sections = [
            import_section(vec![
                ("first".into(), Some(value(1))),
                ("later".into(), Some(value(2))),
            ]),
            import_section(vec![("last".into(), Some(value(3)))]),
        ];
        let first = || {
            vec![
                Step::Create(Ok(20)),
                Step::Set(20, "first".into(), value(1), Ok(())),
                Step::Read(20, "first".into(), Ok(Some(value(1)))),
            ]
        };
        let mut complete = first();
        complete.extend([
            Step::Set(20, "later".into(), value(2), Ok(())),
            Step::Read(20, "later".into(), Ok(Some(value(2)))),
            Step::Create(Ok(21)),
            Step::Set(21, "last".into(), value(3), Ok(())),
            Step::Read(21, "last".into(), Ok(Some(value(3)))),
        ]);
        assert_verified(scripted_import(&sections, complete));
        let mut later_failure = first();
        later_failure.push(Step::Set(
            20,
            "later".into(),
            value(2),
            Err("later write denied".into()),
        ));
        assert_partial_import(
            scripted_import(&sections, later_failure),
            "later write denied",
        );
        for observation in [Ok(None), Ok(Some(value(9))), Err("read denied".into())] {
            let mut later_unverified = first();
            later_unverified.extend([
                Step::Set(20, "later".into(), value(2), Ok(())),
                Step::Read(20, "later".into(), observation),
            ]);
            assert_partial_import(
                scripted_import(&sections, later_unverified),
                "Registry value import could not be verified",
            );
        }
    }

    #[test]
    fn import_idempotent_value_deletion_requires_observed_absence() {
        let sections = [import_section(vec![("gone".into(), None)])];
        for absent_error in [false, true] {
            for (observation, verified) in [
                (Ok(None), true),
                (Ok(Some(value(1))), false),
                (Err("read denied".into()), false),
            ] {
                let deletion = if absent_error {
                    Err(std::io::Error::from_raw_os_error(2))
                } else {
                    Ok(())
                };
                let result = scripted_import(
                    &sections,
                    vec![
                        Step::Create(Ok(20)),
                        Step::DeleteValue(20, "gone".into(), deletion),
                        Step::Read(20, "gone".into(), observation),
                    ],
                );
                if verified {
                    assert_verified(result);
                } else {
                    assert_partial_import(result, "Registry value import could not be verified");
                }
            }
        }
        assert_partial_import(
            scripted_import(
                &sections,
                vec![
                    Step::Create(Ok(20)),
                    Step::DeleteValue(20, "gone".into(), Err(std::io::Error::from_raw_os_error(5))),
                ],
            ),
            "Registry import outcome uncertain",
        );
    }

    #[test]
    fn import_tree_absence_and_empty_key_creation_are_verified() {
        let deletion = [import_tree_delete()];
        assert_verified(scripted_import(
            &deletion,
            vec![Step::Open(KEY_READ, Ok(None))],
        ));
        assert_partial_import(
            scripted_import(
                &deletion,
                vec![
                    Step::Open(KEY_READ, Ok(Some(20))),
                    Step::DeleteTree(Err("tree delete denied".into())),
                ],
            ),
            "tree delete denied",
        );
        for (observation, verified) in [
            (Ok(None), true),
            (Ok(Some(20)), false),
            (Err("read denied".into()), false),
        ] {
            let result = scripted_import(
                &deletion,
                vec![
                    Step::Open(KEY_READ, Ok(Some(20))),
                    Step::DeleteTree(Ok(())),
                    Step::Open(KEY_READ, observation),
                ],
            );
            if verified {
                assert_verified(result);
            } else {
                assert_partial_import(result, "Registry key deletion could not be verified");
            }
        }
        let creation = [import_section(vec![])];
        assert_partial_import(
            scripted_import(&creation, vec![Step::Create(Err("create denied".into()))]),
            "create denied",
        );
        for (observation, verified) in [
            (Ok(Some(20)), true),
            (Ok(None), false),
            (Err("read denied".into()), false),
        ] {
            let result = scripted_import(
                &creation,
                vec![Step::Create(Ok(20)), Step::Open(KEY_READ, observation)],
            );
            if verified {
                assert_verified(result);
            } else {
                assert_partial_import(result, "Registry key creation could not be verified");
            }
        }
    }

    #[test]
    fn import_preflight_and_later_observation_failure_cannot_report_success() {
        let sections = [
            import_section(vec![("first".into(), Some(value(1)))]),
            RegSection {
                path: r"HKLM\Software\Microsoft\Windows".into(),
                delete: true,
                values: vec![],
            },
        ];
        assert_failure(
            scripted_import(&sections, vec![]),
            "Protected Windows key, left in place",
        );
        let denied_deletion = [import_tree_delete()];
        assert_eq!(
            scripted_import(
                &denied_deletion,
                vec![Step::Open(KEY_READ, Err("open denied".into()))]
            )
            .unwrap_err(),
            "open denied",
        );
        let sections = [import_section(vec![]), import_tree_delete()];
        assert_partial_import(
            scripted_import(
                &sections,
                vec![
                    Step::Create(Ok(20)),
                    Step::Open(KEY_READ, Ok(Some(20))),
                    Step::Open(KEY_READ, Err("open denied".into())),
                ],
            ),
            "open denied",
        );
    }
    // Ordered synthetic SCM observations. The fake handles own only a
    // script, not an SCM handle, service name, or host authorization.
    #[derive(Debug)]
    enum ServiceStep {
        Manager(u32, Result<u32, std::io::Error>),
        Open(u32, u32, Result<u32, std::io::Error>),
        Query(u32, Result<String, String>),
        ChangeType(u32, u32, Result<(), std::io::Error>),
        ChangeDelayed(u32, bool, Result<(), std::io::Error>),
        Delete(u32, Result<(), std::io::Error>),
        Close(u32),
    }

    type ServiceSteps = std::rc::Rc<std::cell::RefCell<std::collections::VecDeque<ServiceStep>>>;

    struct ScriptedServiceHandle {
        id: u32,
        steps: ServiceSteps,
    }

    impl Drop for ScriptedServiceHandle {
        fn drop(&mut self) {
            // Don't double panic when an earlier scripted assertion already
            // diagnosed an unexpected effect.
            if std::thread::panicking() {
                return;
            }
            let next = self.steps.borrow_mut().pop_front();
            assert!(
                matches!(next.as_ref(), Some(ServiceStep::Close(id)) if *id == self.id),
                "unexpected handle close: {next:?}"
            );
        }
    }

    struct ScriptedServiceIo(ServiceSteps, Option<String>);

    impl ScriptedServiceIo {
        fn new(steps: Vec<ServiceStep>) -> Self {
            Self(
                std::rc::Rc::new(std::cell::RefCell::new(steps.into())),
                None,
            )
        }
        fn with_held_lease(mut self, token: &str) -> Self {
            self.1 = Some(token.into());
            self
        }
        fn next(&mut self) -> ServiceStep {
            if let Some(token) = &self.1 {
                assert!(crate::recovery_lease::release(token)
                    .unwrap_err()
                    .contains("retained"));
            }
            self.0
                .borrow_mut()
                .pop_front()
                .expect("unexpected SCM effect")
        }
        fn handle(&self, id: u32) -> ScriptedServiceHandle {
            ScriptedServiceHandle {
                id,
                steps: self.0.clone(),
            }
        }
        fn finish(&self) {
            assert!(
                self.0.borrow().is_empty(),
                "unobserved SCM effects: {:?}",
                self.0.borrow()
            );
        }
    }

    impl ServiceIo for ScriptedServiceIo {
        type Manager = ScriptedServiceHandle;
        type Service = ScriptedServiceHandle;
        fn open_manager(&mut self, access: u32) -> Result<Self::Manager, std::io::Error> {
            match self.next() {
                ServiceStep::Manager(expected, result) => {
                    assert_eq!(access, expected);
                    result.map(|id| self.handle(id))
                }
                other => panic!("unexpected SCM manager open: {other:?}"),
            }
        }
        fn open_service(
            &mut self,
            manager: &Self::Manager,
            name: &str,
            access: u32,
        ) -> Result<Self::Service, std::io::Error> {
            assert_eq!(name, "SyntheticService");
            match self.next() {
                ServiceStep::Open(expected_manager, expected_access, result) => {
                    assert_eq!(manager.id, expected_manager);
                    assert_eq!(access, expected_access);
                    result.map(|id| self.handle(id))
                }
                other => panic!("unexpected service open: {other:?}"),
            }
        }
        fn query_start_mode(&mut self, service: &Self::Service) -> Result<String, String> {
            match self.next() {
                ServiceStep::Query(expected, result) => {
                    assert_eq!(service.id, expected);
                    result
                }
                other => panic!("unexpected service query: {other:?}"),
            }
        }
        fn change_start_type(
            &mut self,
            service: &Self::Service,
            start_type: u32,
        ) -> Result<(), std::io::Error> {
            match self.next() {
                ServiceStep::ChangeType(expected, expected_type, result) => {
                    assert_eq!(service.id, expected);
                    assert_eq!(start_type, expected_type);
                    result
                }
                other => panic!("unexpected service configuration: {other:?}"),
            }
        }
        fn change_delayed_start(
            &mut self,
            service: &Self::Service,
            delayed: bool,
        ) -> Result<(), std::io::Error> {
            match self.next() {
                ServiceStep::ChangeDelayed(expected, expected_delayed, result) => {
                    assert_eq!(service.id, expected);
                    assert_eq!(delayed, expected_delayed);
                    result
                }
                other => panic!("unexpected delayed service configuration: {other:?}"),
            }
        }
        fn delete(&mut self, service: &Self::Service) -> Result<(), std::io::Error> {
            match self.next() {
                ServiceStep::Delete(expected, result) => {
                    assert_eq!(service.id, expected);
                    result
                }
                other => panic!("unexpected service deletion: {other:?}"),
            }
        }
    }

    fn service_manager() -> ServiceStep {
        ServiceStep::Manager(SC_MANAGER_CONNECT, Ok(1))
    }
    fn service_observed(mode: &str) -> Vec<ServiceStep> {
        vec![
            service_manager(),
            ServiceStep::Open(1, SERVICE_QUERY_CONFIG, Ok(2)),
            ServiceStep::Query(2, Ok(mode.into())),
            ServiceStep::Close(2),
        ]
    }
    fn service_mutation(access: u32) -> Vec<ServiceStep> {
        let mut steps = service_observed("demand");
        steps.extend([
            ServiceStep::Open(1, access | SERVICE_QUERY_CONFIG, Ok(3)),
            ServiceStep::Query(3, Ok("demand".into())),
        ]);
        steps
    }
    fn service_finish(steps: &mut Vec<ServiceStep>, mutation: bool) {
        if mutation {
            steps.push(ServiceStep::Close(3));
        }
        steps.push(ServiceStep::Close(1));
    }
    fn scripted_service(
        action: ServiceAction,
        prior: Option<&str>,
        steps: Vec<ServiceStep>,
    ) -> Result<OpResult, String> {
        let mut io = ScriptedServiceIo::new(steps);
        let result = apply_service(
            &mut io,
            "SyntheticService",
            action,
            prior.is_some(),
            prior.map(str::to_string),
        );
        io.finish();
        result
    }
    fn service_set_action() -> ServiceAction {
        ServiceAction::SetStartMode {
            start_type: 2,
            delayed: true,
        }
    }
    fn misleading_service_error() -> std::io::Error {
        std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            "synthetic unrelated error containing 1060 and 1072",
        )
    }

    #[test]
    fn service_observation_accepts_only_typed_missing_status_and_closes_read_handle() {
        for (error, missing) in [
            (
                std::io::Error::from_raw_os_error(ERROR_SERVICE_DOES_NOT_EXIST),
                true,
            ),
            (std::io::Error::from_raw_os_error(5), false),
            (misleading_service_error(), false),
        ] {
            let mut io = ScriptedServiceIo::new(vec![
                service_manager(),
                ServiceStep::Open(1, SERVICE_QUERY_CONFIG, Err(error)),
                ServiceStep::Close(1),
            ]);
            let manager = io.open_manager(SC_MANAGER_CONNECT).unwrap();
            let observation = observe_service(&mut io, &manager, "SyntheticService");
            if missing {
                assert_eq!(observation.unwrap(), (false, None));
            } else {
                assert!(observation.is_err());
            }
            drop(manager);
            io.finish();
        }
        for observation in [Ok("auto".into()), Err("query denied".into())] {
            let expected = observation.clone().map(|mode| (true, Some(mode)));
            let mut io = ScriptedServiceIo::new(vec![
                service_manager(),
                ServiceStep::Open(1, SERVICE_QUERY_CONFIG, Ok(2)),
                ServiceStep::Query(2, observation),
                ServiceStep::Close(2),
                ServiceStep::Close(1),
            ]);
            let manager = io.open_manager(SC_MANAGER_CONNECT).unwrap();
            assert_eq!(
                observe_service(&mut io, &manager, "SyntheticService"),
                expected
            );
            drop(manager);
            io.finish();
        }
    }

    #[test]
    fn service_preparation_recheck_refuses_changed_missing_and_unreadable_state() {
        let mut missing = vec![
            service_manager(),
            ServiceStep::Open(
                1,
                SERVICE_QUERY_CONFIG,
                Err(std::io::Error::from_raw_os_error(
                    ERROR_SERVICE_DOES_NOT_EXIST,
                )),
            ),
        ];
        service_finish(&mut missing, false);
        assert!(
            scripted_service(ServiceAction::Delete, Some("demand"), missing)
                .unwrap_err()
                .contains("state changed after preparation")
        );
        let mut missing = vec![
            service_manager(),
            ServiceStep::Open(
                1,
                SERVICE_QUERY_CONFIG,
                Err(std::io::Error::from_raw_os_error(
                    ERROR_SERVICE_DOES_NOT_EXIST,
                )),
            ),
        ];
        service_finish(&mut missing, false);
        assert_failure(
            scripted_service(ServiceAction::Delete, None, missing),
            "The specified service does not exist as an installed service. (os error 1060)",
        );
        let mut changed = service_observed("disabled");
        service_finish(&mut changed, false);
        assert!(
            scripted_service(service_set_action(), Some("demand"), changed)
                .unwrap_err()
                .contains("state changed after preparation")
        );
        let mut appeared = service_observed("demand");
        service_finish(&mut appeared, false);
        assert!(scripted_service(ServiceAction::Delete, None, appeared)
            .unwrap_err()
            .contains("state changed after preparation"));
        let error = misleading_service_error();
        let expected = error.to_string();
        assert_eq!(
            scripted_service(
                ServiceAction::Delete,
                None,
                vec![
                    service_manager(),
                    ServiceStep::Open(1, SERVICE_QUERY_CONFIG, Err(error)),
                    ServiceStep::Close(1),
                ]
            )
            .unwrap_err(),
            expected
        );
        let error = std::io::Error::from_raw_os_error(5);
        let expected = error.to_string();
        assert_eq!(
            scripted_service(
                service_set_action(),
                Some("demand"),
                vec![ServiceStep::Manager(SC_MANAGER_CONNECT, Err(error)),]
            )
            .unwrap_err(),
            expected
        );
    }

    #[test]
    fn service_mutation_rechecks_same_handle_and_stops_before_any_effect_on_failure() {
        for (action, access, message) in [
            (
                service_set_action(),
                SERVICE_CHANGE_CONFIG,
                "state changed before configuration",
            ),
            (
                ServiceAction::Delete,
                SERVICE_DELETE,
                "state changed before deletion",
            ),
        ] {
            let mut steps = service_observed("demand");
            steps.extend([
                ServiceStep::Open(1, access | SERVICE_QUERY_CONFIG, Ok(3)),
                ServiceStep::Query(3, Ok("disabled".into())),
            ]);
            service_finish(&mut steps, true);
            assert!(scripted_service(action, Some("demand"), steps)
                .unwrap_err()
                .contains(message));
            let mut steps = service_observed("demand");
            steps.extend([
                ServiceStep::Open(1, access | SERVICE_QUERY_CONFIG, Ok(3)),
                ServiceStep::Query(3, Err("query denied".into())),
            ]);
            service_finish(&mut steps, true);
            assert_eq!(
                scripted_service(action, Some("demand"), steps).unwrap_err(),
                "query denied"
            );
            let error = std::io::Error::from_raw_os_error(5);
            let expected = error.to_string();
            let mut steps = service_observed("demand");
            steps.push(ServiceStep::Open(
                1,
                access | SERVICE_QUERY_CONFIG,
                Err(error),
            ));
            service_finish(&mut steps, false);
            assert_failure(scripted_service(action, Some("demand"), steps), &expected);
        }
    }

    #[test]
    fn service_configuration_stops_on_each_failure_and_verifies_same_handle_success() {
        let error = std::io::Error::from_raw_os_error(5);
        let expected = error.to_string();
        let mut steps = service_mutation(SERVICE_CHANGE_CONFIG);
        steps.push(ServiceStep::ChangeType(3, 2, Err(error)));
        service_finish(&mut steps, true);
        assert_failure(
            scripted_service(service_set_action(), Some("demand"), steps),
            &expected,
        );
        let error = std::io::Error::from_raw_os_error(5);
        let expected = format!("Service start mode may have changed, but delayed-start configuration failed: {error}. Review before retrying.");
        let mut steps = service_mutation(SERVICE_CHANGE_CONFIG);
        steps.extend([
            ServiceStep::ChangeType(3, 2, Ok(())),
            ServiceStep::ChangeDelayed(3, true, Err(error)),
        ]);
        service_finish(&mut steps, true);
        assert_failure(
            scripted_service(service_set_action(), Some("demand"), steps),
            &expected,
        );
        for (observation, verified) in [
            (Ok("delayed-auto".into()), true),
            (Ok("auto".into()), false),
            (Err("readback denied".into()), false),
        ] {
            let mut steps = service_mutation(SERVICE_CHANGE_CONFIG);
            steps.extend([
                ServiceStep::ChangeType(3, 2, Ok(())),
                ServiceStep::ChangeDelayed(3, true, Ok(())),
                ServiceStep::Query(3, observation),
            ]);
            service_finish(&mut steps, true);
            let result = scripted_service(service_set_action(), Some("demand"), steps);
            if verified {
                assert_verified(result);
            } else {
                assert_failure(
                    result,
                    "Service start mode could not be verified after the change",
                );
            }
        }
    }

    #[test]
    fn service_delete_success_or_typed_marked_for_delete_only() {
        for (outcome, accepted) in [
            (Ok(()), true),
            (
                Err(std::io::Error::from_raw_os_error(
                    ERROR_SERVICE_MARKED_FOR_DELETE,
                )),
                true,
            ),
            (
                Err(std::io::Error::from_raw_os_error(
                    ERROR_SERVICE_DOES_NOT_EXIST,
                )),
                false,
            ),
            (Err(std::io::Error::from_raw_os_error(5)), false),
            (Err(misleading_service_error()), false),
        ] {
            let expected = outcome.as_ref().err().map(ToString::to_string);
            let mut steps = service_mutation(SERVICE_DELETE);
            steps.push(ServiceStep::Delete(3, outcome));
            service_finish(&mut steps, true);
            let result = scripted_service(ServiceAction::Delete, Some("demand"), steps);
            if accepted {
                assert_verified(result);
            } else {
                assert_failure(result, expected.as_deref().unwrap());
            }
        }
    }
}
