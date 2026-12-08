//! Native checks shared by filesystem mutations. Reparse points are rejected,
//! including ancestors, rather than relying on renderer path spelling.
use std::fs;
use std::os::windows::fs::MetadataExt;
use std::path::{Component, Path};

/// The plain drive-letter form of `path`, for validation. The extended-length
/// spelling `\\?\X:\...` names the same plain path and is validated as that
/// path, so callers holding a canonicalized (extended) spelling are not
/// refused for the prefix alone. Every other `\\`-prefixed spelling stays
/// refused: extended UNC (`\\?\UNC\...`), device paths (`\\?\Volume{...}`,
/// `\\.\...`), and plain UNC paths are not local drive paths.
fn plain_form(path: &str) -> Result<&str, String> {
    if let Some(rest) = path.strip_prefix("\\\\?\\") {
        let bytes = rest.as_bytes();
        if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return Ok(rest);
        }
        return Err("Use an absolute local path without traversal or alternate streams".into());
    }
    Ok(path)
}

pub fn checked_path(path: &str) -> Result<(), String> {
    let path = plain_form(path)?;
    let p = Path::new(path);
    if !p.is_absolute()
        || path.starts_with("\\\\")
        || path.contains('\0')
        || path.get(2..3) != Some("\\")
        || p.components()
            .any(|c| matches!(c, Component::ParentDir | Component::CurDir))
        || path.get(2..).unwrap_or("").contains(':')
    {
        return Err("Use an absolute local path without traversal or alternate streams".into());
    }
    let n = path.trim_end_matches('\\').to_lowercase();
    if n.len() <= 3 {
        return Err("Drive roots are protected".into());
    }
    for segment in path.get(3..).unwrap_or("").split('\\') {
        let base = segment.split('.').next().unwrap_or("").to_ascii_lowercase();
        if segment.is_empty()
            || segment.ends_with(['.', ' '])
            || segment.contains('/')
            || ["con", "prn", "aux", "nul", "conin$", "conout$"].contains(&base.as_str())
            || ((base.starts_with("com") || base.starts_with("lpt"))
                && base.len() == 4
                && base.as_bytes()[3].is_ascii_digit())
        {
            return Err("Windows path aliases are not accepted for mutations".into());
        }
    }
    for name in [
        "SystemRoot",
        "windir",
        "USERPROFILE",
        "PUBLIC",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "ProgramData",
        "APPDATA",
        "LOCALAPPDATA",
    ] {
        if let Ok(value) = std::env::var(name) {
            let v = value.trim_end_matches('\\').to_lowercase();
            if n == v
                || (name == "USERPROFILE"
                    && ["\\documents", "\\desktop", "\\appdata"]
                        .iter()
                        .any(|suffix| n == format!("{v}{suffix}")))
                || (["SystemRoot", "windir"].contains(&name) && n.starts_with(&(v + "\\")))
            {
                return Err("Protected Windows location".into());
            }
        }
    }
    if n.get(2..)
        .is_some_and(|s| s == "\\windows" || s.starts_with("\\windows\\"))
    {
        return Err("Protected Windows location".into());
    }
    for ancestor in p.ancestors() {
        match fs::symlink_metadata(ancestor) {
            Ok(m) if m.file_attributes() & 0x400 != 0 => {
                return Err("Reparse points are not accepted for mutations".into())
            }
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.to_string()),
        }
    }
    Ok(())
}

pub fn verify_handle_path(file: &fs::File, expected: &str) -> Result<(), String> {
    use std::os::windows::io::AsRawHandle;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetFinalPathNameByHandleW(
            handle: *mut std::ffi::c_void,
            path: *mut u16,
            length: u32,
            flags: u32,
        ) -> u32;
    }
    let mut buffer = vec![0u16; 32768];
    let size = unsafe {
        GetFinalPathNameByHandleW(
            file.as_raw_handle(),
            buffer.as_mut_ptr(),
            buffer.len() as u32,
            0,
        )
    };
    if size == 0 || size as usize >= buffer.len() {
        return Err("Could not verify opened file identity".into());
    }
    let final_path = String::from_utf16_lossy(&buffer[..size as usize]);
    if !final_path
        .trim_start_matches("\\\\?\\")
        .eq_ignore_ascii_case(expected)
    {
        return Err("Opened file resolves outside the approved path".into());
    }
    checked_path(expected)
}

#[repr(C)]
struct Blob {
    len: u32,
    data: *mut u8,
}
#[link(name = "crypt32")]
extern "system" {
    fn CryptProtectData(
        input: *const Blob,
        description: *const u16,
        entropy: *const Blob,
        reserved: *mut std::ffi::c_void,
        prompt: *mut std::ffi::c_void,
        flags: u32,
        out: *mut Blob,
    ) -> i32;
    fn CryptUnprotectData(
        input: *const Blob,
        description: *mut *mut u16,
        entropy: *const Blob,
        reserved: *mut std::ffi::c_void,
        prompt: *mut std::ffi::c_void,
        flags: u32,
        out: *mut Blob,
    ) -> i32;
}
#[link(name = "kernel32")]
extern "system" {
    fn LocalFree(memory: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
}

pub fn protect(bytes: &[u8], decrypt: bool) -> Result<Vec<u8>, String> {
    if bytes.len() > 65536 {
        return Err("Secret exceeds size limit".into());
    }
    let input = Blob {
        len: bytes.len() as u32,
        data: bytes.as_ptr() as *mut u8,
    };
    let mut out = Blob {
        len: 0,
        data: std::ptr::null_mut(),
    };
    let ok = unsafe {
        if decrypt {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                1,
                &mut out,
            )
        } else {
            CryptProtectData(
                &input,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                1,
                &mut out,
            )
        }
    };
    if ok == 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    let result = if out.len == 0 {
        Vec::new()
    } else if out.data.is_null() {
        return Err("Windows returned invalid protected data".into());
    } else {
        unsafe { std::slice::from_raw_parts(out.data, out.len as usize).to_vec() }
    };
    unsafe {
        LocalFree(out.data.cast());
    }
    Ok(result)
}

/// A kill-on-close job bounds the lifetime of a PowerShell command and descendants.
/// Assignment follows std::process spawn; no claim of sandbox isolation is made.
pub struct ProcessJob(*mut std::ffi::c_void);
impl ProcessJob {
    pub fn recovery_name() -> Result<String, String> {
        Ok(format!(
            "Global\\Purgeon-Recovery-{}",
            crate::broker::random_id()?
        ))
    }

    pub fn valid_recovery_name(name: &str) -> bool {
        name.strip_prefix("Global\\Purgeon-Recovery-")
            .is_some_and(|s| s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit()))
    }

    /// Observation never adopts or terminates the job. Inaccessible objects
    /// remain unknown, including across a change in elevation/user identity.
    pub fn recovery_closed(name: &str) -> Result<bool, String> {
        if !Self::valid_recovery_name(name) {
            return Err("Invalid recovery job name".into());
        }
        #[link(name = "kernel32")]
        extern "system" {
            fn OpenJobObjectW(access: u32, inherit: i32, name: *const u16)
                -> *mut std::ffi::c_void;
        }
        let name: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
        let handle = unsafe { OpenJobObjectW(0x100004, 0, name.as_ptr()) };
        if handle.is_null() {
            let error = std::io::Error::last_os_error();
            return Self::missing_job(error.raw_os_error()).map_err(|_| error.to_string());
        }
        let observer = Self(handle);
        observer.active().map(|count| count == 0)
    }

    fn missing_job(error: Option<i32>) -> Result<bool, String> {
        match error {
            Some(2) => Ok(true),
            _ => Err("Recovery job observation unknown".into()),
        }
    }

    fn active(&self) -> Result<u32, String> {
        #[repr(C)]
        #[derive(Default)]
        struct Accounting {
            times: [i64; 4],
            faults: u32,
            total: u32,
            active: u32,
            terminated: u32,
        }
        #[link(name = "kernel32")]
        extern "system" {
            fn QueryInformationJobObject(
                job: *mut std::ffi::c_void,
                class: i32,
                info: *mut std::ffi::c_void,
                length: u32,
                returned: *mut u32,
            ) -> i32;
        }
        let mut info = Accounting::default();
        if unsafe {
            QueryInformationJobObject(
                self.0,
                1,
                (&mut info as *mut Accounting).cast(),
                std::mem::size_of::<Accounting>() as u32,
                std::ptr::null_mut(),
            )
        } == 0
        {
            return Err(std::io::Error::last_os_error().to_string());
        }
        Ok(info.active)
    }
    /// Keep the handle open until Windows reports every member gone. A root
    /// process exit or successful TerminateJobObject alone is not that evidence.
    pub fn terminate_and_confirm(&self, deadline: std::time::Instant) -> Result<(), String> {
        #[link(name = "kernel32")]
        extern "system" {
            fn TerminateJobObject(job: *mut std::ffi::c_void, code: u32) -> i32;
        }
        Self::confirm_termination(
            || {
                if unsafe { TerminateJobObject(self.0, 1) } == 0 {
                    Err(std::io::Error::last_os_error().to_string())
                } else {
                    Ok(())
                }
            },
            || self.active(),
            || std::time::Instant::now() >= deadline,
            || std::thread::sleep(std::time::Duration::from_millis(10)),
        )
    }

    fn confirm_termination(
        terminate: impl FnOnce() -> Result<(), String>,
        mut active: impl FnMut() -> Result<u32, String>,
        mut expired: impl FnMut() -> bool,
        mut pause: impl FnMut(),
    ) -> Result<(), String> {
        let failure = terminate().err();
        loop {
            let active = active().map_err(|error| {
                format!("Job accounting failed: {error}; termination error: {failure:?}")
            })?;
            if active == 0 {
                return Ok(());
            }
            if expired() {
                return Err(format!(
                    "Job still has {active} active processes; termination error: {failure:?}"
                ));
            }
            pause();
        }
    }

    pub fn assign(child: &std::process::Child) -> Result<Self, String> {
        let job = Self::create(None)?;
        job.assign_child(child)?;
        Ok(job)
    }

    #[cfg(test)]
    pub(crate) fn confirm_member(
        &self,
        process: &std::os::windows::io::OwnedHandle,
    ) -> Result<(), String> {
        use std::os::windows::io::AsRawHandle;
        #[link(name = "kernel32")]
        extern "system" {
            fn IsProcessInJob(
                process: *mut std::ffi::c_void,
                job: *mut std::ffi::c_void,
                member: *mut i32,
            ) -> i32;
        }
        let mut member = 0;
        if unsafe { IsProcessInJob(process.as_raw_handle(), self.0, &mut member) } == 0 {
            return Err(format!(
                "descendant job membership query: {}",
                std::io::Error::last_os_error()
            ));
        }
        if member == 0 {
            return Err("descendant is outside the exact owned job".into());
        }
        Ok(())
    }

    pub fn assign_child(&self, child: &std::process::Child) -> Result<(), String> {
        use std::os::windows::io::AsRawHandle;
        #[link(name = "kernel32")]
        extern "system" {
            fn AssignProcessToJobObject(
                job: *mut std::ffi::c_void,
                process: *mut std::ffi::c_void,
            ) -> i32;
        }
        if unsafe { AssignProcessToJobObject(self.0, child.as_raw_handle()) } == 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        Ok(())
    }

    pub fn create(name: Option<&str>) -> Result<Self, String> {
        if name.is_some_and(|s| !Self::valid_recovery_name(s)) {
            return Err("Invalid recovery job name".into());
        }
        #[repr(C)]
        struct Basic {
            process_time: i64,
            job_time: i64,
            flags: u32,
            min_working_set: usize,
            max_working_set: usize,
            active_processes: u32,
            affinity: usize,
            priority: u32,
            scheduling: u32,
        }
        #[repr(C)]
        struct Limits {
            basic: Basic,
            io: [u64; 6],
            process_memory: usize,
            job_memory: usize,
            peak_process_memory: usize,
            peak_job_memory: usize,
        }
        #[link(name = "kernel32")]
        extern "system" {
            fn CreateJobObjectW(
                attributes: *const std::ffi::c_void,
                name: *const u16,
            ) -> *mut std::ffi::c_void;
            fn SetInformationJobObject(
                job: *mut std::ffi::c_void,
                class: i32,
                info: *const std::ffi::c_void,
                length: u32,
            ) -> i32;
        }
        let wide = name.map(|s| s.encode_utf16().chain(Some(0)).collect::<Vec<_>>());
        // NULL security attributes give a noninheritable handle and the token's
        // default DACL. No weaker ACL is installed for cross-user observation.
        let handle = unsafe {
            CreateJobObjectW(
                std::ptr::null(),
                wide.as_ref().map_or(std::ptr::null(), |s| s.as_ptr()),
            )
        };
        let creation_error = std::io::Error::last_os_error();
        if handle.is_null() {
            return Err(creation_error.to_string());
        }
        let job = Self(handle);
        if creation_error.raw_os_error() == Some(183) {
            return Err("Recovery job name collision".into());
        }
        let mut limits: Limits = unsafe { std::mem::zeroed() };
        limits.basic.flags = 0x2000;
        if unsafe {
            SetInformationJobObject(
                handle,
                9,
                (&limits as *const Limits).cast(),
                std::mem::size_of::<Limits>() as u32,
            )
        } == 0
        {
            return Err(std::io::Error::last_os_error().to_string());
        }
        Ok(job)
    }
}
impl Drop for ProcessJob {
    fn drop(&mut self) {
        #[link(name = "kernel32")]
        extern "system" {
            fn CloseHandle(handle: *mut std::ffi::c_void) -> i32;
        }
        unsafe {
            CloseHandle(self.0);
        }
    }
}

#[cfg(test)]
mod checked_path_tests {
    use super::*;

    // A data-directory path well past the legacy 260-character limit, built
    // from ordinary segments only. The drive is fictional; missing ancestors
    // are tolerated by checked_path, and no protected tree is named.
    fn long_data_path() -> String {
        let mut path = String::from("D:\\PurgeonData");
        for index in 0..12 {
            path.push_str(&format!(
                "\\recordings\\segment-{index:02}-with-a-long-name"
            ));
        }
        path.push_str("\\manifest.json");
        assert!(path.len() > 260);
        path
    }

    #[test]
    fn long_paths_are_accepted_in_plain_and_extended_spellings() {
        let plain = long_data_path();
        checked_path(&plain).unwrap();
        checked_path(&format!("\\\\?\\{plain}")).unwrap();
    }

    #[test]
    fn extended_spelling_does_not_weaken_any_rejection() {
        // Protected tree, in both spellings.
        assert!(checked_path("C:\\Windows\\System32\\drivers\\etc\\hosts").is_err());
        assert!(checked_path("\\\\?\\C:\\Windows\\System32\\drivers\\etc\\hosts").is_err());
        // Traversal and alternate data streams, in extended spelling.
        assert!(checked_path("\\\\?\\D:\\PurgeonData\\..\\Windows\\file.txt").is_err());
        assert!(checked_path("\\\\?\\D:\\PurgeonData\\file.txt:stream").is_err());
        // DOS device segment, in extended spelling.
        assert!(checked_path("\\\\?\\D:\\PurgeonData\\con").is_err());
        // Drive root, in extended spelling.
        assert!(checked_path("\\\\?\\D:\\").is_err());
    }

    #[test]
    fn non_drive_prefixed_spellings_stay_refused() {
        assert!(checked_path("\\\\server\\share\\file.txt").is_err());
        assert!(checked_path("\\\\?\\UNC\\server\\share\\file.txt").is_err());
        assert!(
            checked_path("\\\\?\\Volume{12345678-1234-1234-1234-1234567890ab}\\file.txt").is_err()
        );
        assert!(checked_path("\\\\.\\C:\\PurgeonData\\file.txt").is_err());
    }
}

#[cfg(test)]
mod recovery_job_tests {
    use super::*;
    #[test]
    fn file_handle_reports_native_job_termination_and_accounting_errors() {
        use std::os::windows::io::IntoRawHandle;
        let file = std::fs::File::open(std::env::current_exe().unwrap()).unwrap();
        // Transfer sole ownership; Windows rejects this file as a job object.
        let job = ProcessJob(file.into_raw_handle());
        let accounting_error = job.active().unwrap_err();
        let error = job
            .terminate_and_confirm(std::time::Instant::now())
            .unwrap_err();
        assert!(error.starts_with(&format!("Job accounting failed: {accounting_error};")));
        assert!(error.contains("termination error: Some(\""));
    }

    #[test]
    fn membership_rejects_file_handle_and_process_outside_exact_job() {
        use std::os::windows::io::{FromRawHandle, OwnedHandle};
        #[link(name = "kernel32")]
        extern "system" {
            fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut std::ffi::c_void;
        }
        let job = ProcessJob::create(None).unwrap();
        let file: OwnedHandle = std::fs::File::open(std::env::current_exe().unwrap())
            .unwrap()
            .into();
        assert!(job
            .confirm_member(&file)
            .unwrap_err()
            .starts_with("descendant job membership query: "));
        // QUERY_LIMITED_INFORMATION observes only; never assign or terminate self.
        let handle = unsafe { OpenProcess(0x1000, 0, std::process::id()) };
        assert!(!handle.is_null(), "{}", std::io::Error::last_os_error());
        let process = unsafe { OwnedHandle::from_raw_handle(handle) };
        assert_eq!(
            job.confirm_member(&process).unwrap_err(),
            "descendant is outside the exact owned job"
        );
    }

    #[test]
    fn termination_accounting_failures_and_deadlines_are_bounded() {
        let query_error = ProcessJob::confirm_termination(
            || Err("terminate denied".into()),
            || Err("query denied".into()),
            || panic!("query failure must return before deadline check"),
            || panic!("query failure must not wait"),
        )
        .unwrap_err();
        assert_eq!(
            query_error,
            "Job accounting failed: query denied; termination error: Some(\"terminate denied\")"
        );
        for termination in [Ok(()), Err("terminate denied".into())] {
            let expected = termination.clone().err();
            let error = ProcessJob::confirm_termination(
                || termination,
                || Ok(2),
                || true,
                || panic!("expired deadline must not wait"),
            )
            .unwrap_err();
            assert_eq!(
                error,
                format!("Job still has 2 active processes; termination error: {expected:?}")
            );
        }
        assert!(ProcessJob::confirm_termination(
            || Ok(()),
            || Ok(0),
            || panic!("zero accounting must succeed immediately"),
            || panic!("zero accounting must not wait"),
        )
        .is_ok());
        let mut observations = [Ok(1), Ok(1), Ok(0)].into_iter();
        let mut pauses = 0;
        let mut deadlines = 0;
        assert!(ProcessJob::confirm_termination(
            || Err("already terminating".into()),
            || observations
                .next()
                .expect("unexpected extra accounting query"),
            || {
                deadlines += 1;
                assert!(deadlines <= 2);
                false
            },
            || {
                pauses += 1;
                assert!(pauses <= 2);
            },
        )
        .is_ok());
        assert_eq!(pauses, 2);
        assert_eq!(deadlines, 2);
        assert!(observations.next().is_none());
    }
    #[test]
    fn missing_denied_collision_and_real_lifetime() {
        assert!(ProcessJob::missing_job(Some(2)).unwrap());
        for code in [Some(5), Some(6), Some(87), None] {
            assert!(ProcessJob::missing_job(code).is_err());
        }
        assert!(ProcessJob::recovery_closed("Local\\untrusted").is_err());
        let name = ProcessJob::recovery_name().unwrap();
        assert!(ProcessJob::recovery_closed(&name).unwrap());
        let job = ProcessJob::create(Some(&name)).unwrap();
        assert!(ProcessJob::create(Some(&name)).is_err());
        let mut child = std::process::Command::new(crate::windows_tools::command("powershell.exe"))
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Start-Sleep -Seconds 30",
            ])
            .spawn()
            .unwrap();
        job.assign_child(&child).unwrap();
        assert!(!ProcessJob::recovery_closed(&name).unwrap());
        drop(job);
        child.wait().unwrap();
        assert!(ProcessJob::recovery_closed(&name).unwrap());
        // The successor can now create this exact name without overlapping the
        // first job's process lifetime, and observation handles did not pin it.
        let successor = ProcessJob::create(Some(&name)).unwrap();
        drop(successor);
    }
}
