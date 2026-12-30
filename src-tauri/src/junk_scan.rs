//! Cleaner-specific direct-file scan. Results describe the selected root only.
//! No recursive reads, mutations, or claim of held identity across later actions.
use serde::Serialize;
use std::fs;
use std::io::ErrorKind;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, UNIX_EPOCH};

const MAX_ENTRIES: usize = 4096;
const MAX_BATCH_ENTRIES: usize = 8192;
const MAX_MS: u64 = 8000;
const SAFE_INT: u64 = (1 << 53) - 1;

struct Batch {
    id: u64,
    canceled: Arc<AtomicBool>,
    in_flight: bool,
    finish_requested: bool,
    remaining: usize,
}
static BATCH: Mutex<Option<Batch>> = Mutex::new(None);
static NEXT: AtomicU64 = AtomicU64::new(1);

pub(crate) fn begin() -> Result<u64, &'static str> {
    let mut state = BATCH.lock().map_err(|_| "scanStateFailed")?;
    if state.is_some() {
        return Err("scanBusy");
    }
    // All allocation is under BATCH's mutex; begin is the sole NEXT writer.
    // Keep the token representable in JavaScript and refuse before wrap.
    let id = NEXT.load(Ordering::Relaxed);
    if id >= SAFE_INT {
        return Err("scanIdExhausted");
    }
    NEXT.store(id + 1, Ordering::Relaxed);
    *state = Some(Batch {
        id,
        canceled: Arc::new(AtomicBool::new(false)),
        in_flight: false,
        finish_requested: false,
        remaining: MAX_BATCH_ENTRIES,
    });
    Ok(id)
}

pub(crate) fn cancel(id: u64) -> bool {
    let Ok(state) = BATCH.lock() else {
        return false;
    };
    let Some(batch) = state.as_ref().filter(|batch| batch.id == id) else {
        return false;
    };
    batch.canceled.store(true, Ordering::SeqCst);
    true
}

pub(crate) fn finish(id: u64) -> bool {
    let Ok(mut state) = BATCH.lock() else {
        return false;
    };
    let Some(batch) = state.as_mut().filter(|batch| batch.id == id) else {
        return false;
    };
    if batch.in_flight {
        batch.finish_requested = true;
        batch.canceled.store(true, Ordering::SeqCst);
    } else {
        *state = None;
    }
    true
}

pub(crate) struct Claim {
    id: u64,
    canceled: Arc<AtomicBool>,
    limit: usize,
    refund: Option<usize>,
}
impl Claim {
    pub(crate) fn canceled(&self) -> bool {
        self.canceled.load(Ordering::SeqCst)
    }
    pub(crate) fn scan(mut self, root: String, max_ms: u64) -> Scan {
        let result = scan_bounded(root, max_ms, self.limit, || self.canceled());
        // At most one metadata-free lookahead row is fetched to distinguish
        // exactly N rows from N+1. Its capacity was reserved before I/O.
        self.refund =
            Some((self.limit + 1).saturating_sub(result.visited + usize::from(result.lookahead)));
        result
    }
}
impl Drop for Claim {
    fn drop(&mut self) {
        if let Ok(mut state) = BATCH.lock() {
            if let Some(batch) = state.as_mut().filter(|batch| batch.id == self.id) {
                batch.in_flight = false;
                // Only a completed observation refunds unused capacity.
                // A panic/aborted worker before settlement consumes the full
                // reservation instead of granting more work.
                if let Some(refund) = self.refund {
                    batch.remaining = batch
                        .remaining
                        .saturating_add(refund)
                        .min(MAX_BATCH_ENTRIES);
                }
                if batch.finish_requested {
                    *state = None;
                }
            }
        }
    }
}
pub(crate) fn claim(id: u64, requested: usize) -> Result<Claim, &'static str> {
    let mut state = BATCH.lock().map_err(|_| "scanStateFailed")?;
    let batch = state
        .as_mut()
        .filter(|batch| batch.id == id && !batch.finish_requested)
        .ok_or("staleScan")?;
    if batch.in_flight {
        return Err("scanBusy");
    }
    if batch.remaining == 0 {
        return Err("batchEntryBudget");
    }
    let limit = requested.min(MAX_ENTRIES).min(batch.remaining - 1);
    batch.remaining -= limit + 1;
    batch.in_flight = true;
    Ok(Claim {
        id,
        canceled: Arc::clone(&batch.canceled),
        limit,
        refund: None,
    })
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Status {
    Complete,
    Missing,
    Partial,
    Canceled,
    Failed,
}
#[derive(Debug, Serialize)]
pub(crate) struct Entry {
    pub(crate) path: String,
    pub(crate) dir: bool,
    pub(crate) bytes: u64,
    pub(crate) newest: u64,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Scan {
    pub(crate) schema: u8,
    pub(crate) scan_id: u64,
    pub(crate) root: String,
    pub(crate) status: Status,
    pub(crate) reason: Option<&'static str>,
    pub(crate) visited: usize,
    pub(crate) lookahead: bool,
    pub(crate) entries: Vec<Entry>,
}
impl Scan {
    pub(crate) fn new(root: String, status: Status, reason: Option<&'static str>) -> Self {
        Self {
            schema: 1,
            scan_id: 0,
            root,
            status,
            reason,
            visited: 0,
            lookahead: false,
            entries: Vec::new(),
        }
    }
    fn stop(mut self, status: Status, reason: &'static str) -> Self {
        self.status = status;
        self.reason = Some(reason);
        self.entries.clear();
        self
    }
}

fn ordinary_component(component: &str) -> bool {
    let base = component
        .split('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    !component.is_empty()
        && !component.ends_with(['.', ' '])
        && !component
            .chars()
            .any(|c| c.is_control() || "/~<>\":|?*".contains(c))
        && !["con", "prn", "aux", "nul", "conin$", "conout$"].contains(&base.as_str())
        && !((base.starts_with("com") || base.starts_with("lpt"))
            && base.chars().count() == 4
            && base
                .chars()
                .last()
                .is_some_and(|c| "0123456789¹²³".contains(c)))
}

fn ordinary_root(root: &str) -> bool {
    let bytes = root.as_bytes();
    bytes.len() >= 4
        && bytes.len() <= 1024
        && bytes[0].is_ascii_alphabetic()
        && &bytes[1..3] == b":\\"
        && root[3..].split('\\').all(ordinary_component)
}

fn ordinary_volume_target(target: &str) -> bool {
    let lower = target.to_ascii_lowercase();
    lower
        .strip_prefix(r"\device\harddiskvolume")
        .is_some_and(|suffix| !suffix.is_empty() && suffix.bytes().all(|c| c.is_ascii_digit()))
}

fn drive_mapping(root: &str) -> Option<String> {
    if !ordinary_root(root) {
        return None;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDriveTypeW(root: *const u16) -> u32;
        fn QueryDosDeviceW(name: *const u16, target: *mut u16, max: u32) -> u32;
    }
    let drive: Vec<u16> = root[..3].encode_utf16().chain(Some(0)).collect();
    // No path I/O on mapped network/removable/device roots or DOS aliases.
    if unsafe { GetDriveTypeW(drive.as_ptr()) } != 3 {
        return None;
    }
    let name: Vec<u16> = root[..2].encode_utf16().chain(Some(0)).collect();
    let mut target = [0u16; 4096];
    let len = unsafe { QueryDosDeviceW(name.as_ptr(), target.as_mut_ptr(), target.len() as u32) }
        as usize;
    if len == 0 || len > target.len() {
        return None;
    }
    let end = target[..len].iter().position(|&c| c == 0)?;
    let value = String::from_utf16(&target[..end]).ok()?;
    ordinary_volume_target(&value).then_some(value.to_ascii_lowercase())
}

fn reparse(meta: &fs::Metadata) -> bool {
    meta.file_attributes() & 0x400 != 0
}

#[derive(Debug, PartialEq, Eq)]
enum StatError {
    Missing,
    Denied,
    Reparse,
    Other,
}
fn io_stat_error(error: std::io::Error) -> StatError {
    match error.kind() {
        ErrorKind::NotFound => StatError::Missing,
        ErrorKind::PermissionDenied => StatError::Denied,
        _ => StatError::Other,
    }
}

fn attributes(path: &Path) -> Result<u32, StatError> {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetFileAttributesW(path: *const u16) -> u32;
    }
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let attrs = unsafe { GetFileAttributesW(wide.as_ptr()) };
    if attrs == u32::MAX {
        return Err(io_stat_error(std::io::Error::last_os_error()));
    }
    ordinary_attributes(attrs)?;
    Ok(attrs)
}

fn ordinary_attributes(attrs: u32) -> Result<(), StatError> {
    if attrs & 0x400 != 0 {
        Err(StatError::Reparse)
    } else {
        Ok(())
    }
}

fn checked_metadata(path: &Path) -> Result<fs::Metadata, StatError> {
    // GetFileAttributesW detects even non-name-surrogate reparse points before
    // symlink_metadata can resolve them. Check again after observing metadata.
    attributes(path)?;
    let meta = fs::symlink_metadata(path).map_err(|e| {
        let e = io_stat_error(e);
        if e == StatError::Missing {
            StatError::Other
        } else {
            e
        }
    })?;
    if reparse(&meta) {
        return Err(StatError::Reparse);
    }
    attributes(path).map_err(|e| {
        if e == StatError::Missing {
            StatError::Other
        } else {
            e
        }
    })?;
    Ok(meta)
}

// Check every component from the drive root out before reading the directory.
// This is a point-in-time observation, not a held-handle race protection.
fn root_state(path: &Path) -> Result<(), (Status, &'static str)> {
    let ancestors: Vec<_> = path.ancestors().collect();
    for ancestor in ancestors.into_iter().rev() {
        match checked_metadata(ancestor) {
            Ok(meta) if !meta.is_dir() => return Err((Status::Failed, "notDirectory")),
            Ok(_) => {}
            Err(StatError::Reparse) => return Err((Status::Failed, "reparseRoot")),
            Err(StatError::Missing) => return Err((Status::Missing, "missingRoot")),
            Err(StatError::Denied) => return Err((Status::Failed, "accessDenied")),
            Err(StatError::Other) => return Err((Status::Failed, "rootReadFailed")),
        }
    }
    Ok(())
}
fn same_mapping<T>(
    expected: &str,
    observed: Option<&str>,
    result: Result<T, (Status, &'static str)>,
) -> Result<T, (Status, &'static str)> {
    if observed != Some(expected) {
        Err((Status::Partial, "rootChanged"))
    } else {
        result
    }
}
#[cfg(test)]
fn scan(root: String, max_ms: u64, canceled: impl Fn() -> bool) -> Scan {
    scan_bounded(root, max_ms, MAX_ENTRIES, canceled)
}

fn scan_bounded(
    root: String,
    max_ms: u64,
    max_entries: usize,
    canceled: impl Fn() -> bool,
) -> Scan {
    let start = Instant::now();
    let budget = Duration::from_millis(max_ms.clamp(1, MAX_MS));
    scan_bounded_with(root, max_entries, canceled, drive_mapping, || {
        start.elapsed() >= budget
    })
}

// Private observation seam, with all filesystem reads and decision ordering
// retained. Production uses the actual mapping and the original elapsed limit.
fn scan_bounded_with(
    root: String,
    max_entries: usize,
    canceled: impl Fn() -> bool,
    mapping_probe: impl Fn(&str) -> Option<String>,
    budget_exhausted: impl Fn() -> bool,
) -> Scan {
    let mut result = Scan::new(root.clone(), Status::Complete, None);
    if canceled() {
        return result.stop(Status::Canceled, "canceled");
    }
    let Some(mapping) = mapping_probe(&root) else {
        return result.stop(Status::Failed, "invalidRoot");
    };
    let path = PathBuf::from(&root);
    let observed_root = root_state(&path);
    if canceled() {
        return result.stop(Status::Canceled, "canceled");
    }
    if let Err((status, reason)) =
        same_mapping(&mapping, mapping_probe(&root).as_deref(), observed_root)
    {
        return result.stop(status, reason);
    }
    if canceled() {
        return result.stop(Status::Canceled, "canceled");
    }
    if budget_exhausted() {
        return result.stop(Status::Partial, "timeBudget");
    }
    if mapping_probe(&root).as_deref() != Some(mapping.as_str()) {
        return result.stop(Status::Partial, "rootChanged");
    }
    let root_iter = fs::read_dir(&path);
    if canceled() {
        return result.stop(Status::Canceled, "canceled");
    }
    if mapping_probe(&root).as_deref() != Some(mapping.as_str()) {
        return result.stop(Status::Partial, "rootChanged");
    }
    let mut iter = match root_iter {
        Ok(iter) => iter,
        Err(e) if e.kind() == ErrorKind::PermissionDenied => {
            return result.stop(Status::Failed, "accessDenied")
        }
        Err(_) => return result.stop(Status::Failed, "rootReadFailed"),
    };
    let mut total = 0u64;
    let mut names = std::collections::HashSet::new();
    loop {
        if canceled() {
            return result.stop(Status::Canceled, "canceled");
        }
        if budget_exhausted() {
            return result.stop(Status::Partial, "timeBudget");
        }
        let Some(row) = iter.next() else {
            break;
        };
        if result.visited >= max_entries {
            result.lookahead = true;
            return if canceled() {
                result.stop(Status::Canceled, "canceled")
            } else {
                result.stop(Status::Partial, "entryBudget")
            };
        }
        result.visited += 1;
        if canceled() {
            return result.stop(Status::Canceled, "canceled");
        }
        if budget_exhausted() {
            return result.stop(Status::Partial, "timeBudget");
        }
        let entry = match row {
            Ok(entry) => entry,
            Err(_) => return result.stop(Status::Partial, "entryReadFailed"),
        };
        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            return result.stop(Status::Partial, "invalidName");
        };
        if !ordinary_component(name) || name.len() > 1024 {
            return result.stop(Status::Partial, "invalidName");
        }
        if !names.insert(name.to_lowercase()) {
            return result.stop(Status::Partial, "ambiguousName");
        }
        let observed = checked_metadata(&entry.path());
        if canceled() {
            return result.stop(Status::Canceled, "canceled");
        }
        if budget_exhausted() {
            return result.stop(Status::Partial, "timeBudget");
        }
        let meta = match observed {
            Ok(meta) => meta,
            Err(StatError::Reparse) => return result.stop(Status::Partial, "reparseEntry"),
            Err(_) => return result.stop(Status::Partial, "metadataFailed"),
        };
        if reparse(&meta) {
            return result.stop(Status::Partial, "reparseEntry");
        }
        // Direct-file-only scope. Ordinary directories are deliberately unvisited.
        if meta.is_dir() {
            continue;
        }
        if !meta.is_file() {
            return result.stop(Status::Partial, "unsupportedEntry");
        }
        let newest = match meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        {
            Some(t) if t.as_millis() > 0 && t.as_millis() <= u128::from(SAFE_INT) => {
                t.as_millis() as u64
            }
            _ => return result.stop(Status::Partial, "modifiedUnavailable"),
        };
        let Some(sum) = total.checked_add(meta.len()).filter(|sum| *sum <= SAFE_INT) else {
            return result.stop(Status::Partial, "sizeBudget");
        };
        total = sum;
        let path = format!("{root}\\{name}");
        result.entries.push(Entry {
            path,
            dir: false,
            bytes: meta.len(),
            newest,
        });
    }
    if canceled() {
        return result.stop(Status::Canceled, "canceled");
    }
    if budget_exhausted() {
        return result.stop(Status::Partial, "timeBudget");
    }
    if mapping_probe(&root).as_deref() != Some(mapping.as_str())
        || root_state(&path).is_err()
        || mapping_probe(&root).as_deref() != Some(mapping.as_str())
    {
        return result.stop(Status::Partial, "rootChanged");
    }
    if canceled() {
        return result.stop(Status::Canceled, "canceled");
    }
    if budget_exhausted() {
        return result.stop(Status::Partial, "timeBudget");
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};
    static SERIAL: AtomicU64 = AtomicU64::new(0);
    struct Scratch(PathBuf);
    impl Scratch {
        fn new() -> Self {
            // CI's inherited TEMP may be an 8.3 spelling or cross a reparse
            // point. The scanner must reject those in production. Use only a
            // fresh, ordinary checkout-owned fixture, never an inherited user
            // folder, and verify its path before creating any test data.
            let manifest = env!("CARGO_MANIFEST_DIR").replace('/', "\\");
            let mapping = drive_mapping(&manifest).expect("ordinary fixture drive mapping");
            let parent = PathBuf::from(&manifest);
            assert_eq!(root_state(&parent), Ok(()), "ordinary fixture ancestors");
            let canonical = fs::canonicalize(&parent).expect("canonical fixture parent");
            let text = canonical.to_str().expect("Unicode fixture parent");
            let text = text.strip_prefix(r"\\?\").unwrap_or(text);
            assert!(
                text.eq_ignore_ascii_case(&manifest),
                "fixture parent aliases are refused"
            );
            assert_eq!(drive_mapping(text).as_deref(), Some(mapping.as_str()));
            assert_eq!(root_state(Path::new(text)), Ok(()));
            assert_eq!(drive_mapping(text).as_deref(), Some(mapping.as_str()));
            let root = PathBuf::from(text).join(format!(
                "purgeon-cleaner-scan-{}-{}",
                std::process::id(),
                SERIAL.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir(&root).expect("fresh synthetic fixture directory");
            Self(root)
        }
        fn root(&self) -> String {
            self.0.to_str().unwrap().to_string()
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }
    #[test]
    fn direct_files_only_empty_and_missing_distinct() {
        let s = Scratch::new();
        let empty = scan(s.root(), MAX_MS, || false);
        assert_eq!(
            empty.status,
            Status::Complete,
            "scan reason: {:?}",
            empty.reason
        );
        assert!(empty.entries.is_empty());
        let missing = scan(
            s.0.join("missing").to_str().unwrap().to_string(),
            MAX_MS,
            || false,
        );
        assert_eq!(
            missing.status,
            Status::Missing,
            "scan reason: {:?}",
            missing.reason
        );
        fs::write(s.0.join("file.tmp"), b"abc").unwrap();
        fs::create_dir(s.0.join("folder")).unwrap();
        fs::write(
            s.0.join("folder").join("unvisited"),
            b"outside direct scope",
        )
        .unwrap();
        let result = scan(s.root(), MAX_MS, || false);
        assert_eq!(
            result.status,
            Status::Complete,
            "scan reason: {:?}",
            result.reason
        );
        assert_eq!(result.visited, 2);
        assert_eq!(result.entries.len(), 1);
        assert_eq!(result.entries[0].bytes, 3);
        assert!(!result.entries[0].dir);
    }
    #[test]
    fn flat_budget_and_cancellation_discard_rows() {
        let s = Scratch::new();
        fs::write(s.0.join("one"), b"x").unwrap();
        let exact = scan_bounded(s.root(), MAX_MS, 1, || false);
        assert_eq!(
            exact.status,
            Status::Complete,
            "scan reason: {:?}",
            exact.reason
        );
        assert!(!exact.lookahead);
        fs::write(s.0.join("two"), b"y").unwrap();
        let clipped = scan_bounded(s.root(), MAX_MS, 1, || false);
        assert_eq!(
            clipped.status,
            Status::Partial,
            "scan reason: {:?}",
            clipped.reason
        );
        assert_eq!(clipped.reason, Some("entryBudget"));
        assert_eq!(clipped.visited, 1);
        assert!(clipped.lookahead);
        assert!(clipped.entries.is_empty());
        let polls = std::cell::Cell::new(0);
        let stopped = scan(s.root(), MAX_MS, || {
            polls.set(polls.get() + 1);
            polls.get() >= 4
        });
        assert_eq!(
            stopped.status,
            Status::Canceled,
            "scan reason: {:?}",
            stopped.reason
        );
        assert!(stopped.entries.is_empty());
    }
    #[test]
    fn cancellation_at_each_observed_scan_checkpoint_never_returns_partial_rows() {
        let s = Scratch::new();
        fs::write(s.0.join("first"), b"one").unwrap();
        fs::write(s.0.join("second"), b"two").unwrap();
        let count = std::cell::Cell::new(0);
        let complete = scan(s.root(), MAX_MS, || {
            count.set(count.get() + 1);
            false
        });
        assert_eq!(complete.status, Status::Complete);
        assert_eq!(complete.entries.len(), 2);
        assert!(count.get() > 1);
        for stop_at in 1..=count.get() {
            let polls = std::cell::Cell::new(0);
            let stopped = scan(s.root(), MAX_MS, || {
                polls.set(polls.get() + 1);
                polls.get() >= stop_at
            });
            assert_eq!(stopped.status, Status::Canceled, "checkpoint {stop_at}");
            assert_eq!(stopped.reason, Some("canceled"));
            assert!(stopped.entries.is_empty());
            assert_eq!(fs::read(s.0.join("first")).unwrap(), b"one");
            assert_eq!(fs::read(s.0.join("second")).unwrap(), b"two");
        }
    }

    // Exercise every observed production checkpoint on ordinary scratch
    // files, substituting only the mapping observation and the clock
    // predicate. No real drive remapping, sleep or blocked-I/O test.
    #[test]
    fn mapping_changes_and_time_budget_never_return_accumulated_rows() {
        let s = Scratch::new();
        fs::write(s.0.join("one"), b"first").unwrap();
        fs::write(s.0.join("two"), b"second").unwrap();
        let root = s.root();
        let volume = drive_mapping(&root).expect("ordinary scratch mapping");
        let other = if volume == r"\device\harddiskvolume999999" {
            r"\device\harddiskvolume999998"
        } else {
            r"\device\harddiskvolume999999"
        };
        let mapping_polls = std::cell::Cell::new(0);
        let time_polls = std::cell::Cell::new(0);
        let complete = scan_bounded_with(
            root.clone(),
            MAX_ENTRIES,
            || false,
            |observed| {
                assert_eq!(observed, root);
                mapping_polls.set(mapping_polls.get() + 1);
                Some(volume.clone())
            },
            || {
                time_polls.set(time_polls.get() + 1);
                false
            },
        );
        assert_eq!(complete.status, Status::Complete);
        assert_eq!(complete.visited, 2);
        assert_eq!(complete.entries.len(), 2);
        assert!(mapping_polls.get() > 2);
        assert!(time_polls.get() > 2);
        let unchanged = || {
            assert_eq!(fs::read(s.0.join("one")).unwrap(), b"first");
            assert_eq!(fs::read(s.0.join("two")).unwrap(), b"second");
        };
        for lost in [false, true] {
            for stop_at in 2..=mapping_polls.get() {
                let polls = std::cell::Cell::new(0);
                let stopped = scan_bounded_with(
                    root.clone(),
                    MAX_ENTRIES,
                    || false,
                    |observed| {
                        assert_eq!(observed, root);
                        polls.set(polls.get() + 1);
                        if polls.get() == stop_at {
                            if lost {
                                None
                            } else {
                                Some(other.into())
                            }
                        } else {
                            Some(volume.clone())
                        }
                    },
                    || false,
                );
                assert_eq!(
                    stopped.status,
                    Status::Partial,
                    "mapping checkpoint {stop_at}"
                );
                assert_eq!(stopped.reason, Some("rootChanged"));
                assert!(stopped.entries.is_empty());
                if stop_at == mapping_polls.get() {
                    assert_eq!(stopped.visited, 2, "late mapping change after both rows");
                }
                unchanged();
            }
        }
        let missing = s.0.join("missing").to_str().unwrap().to_string();
        let polls = std::cell::Cell::new(0);
        let result = scan_bounded_with(
            missing.clone(),
            MAX_ENTRIES,
            || false,
            |observed| {
                assert_eq!(observed, missing);
                polls.set(polls.get() + 1);
                (polls.get() == 1).then(|| volume.clone())
            },
            || false,
        );
        assert_eq!(result.status, Status::Partial);
        assert_eq!(result.reason, Some("rootChanged"));
        assert!(result.entries.is_empty());

        for stop_at in 1..=time_polls.get() {
            let polls = std::cell::Cell::new(0);
            let stopped = scan_bounded_with(
                root.clone(),
                MAX_ENTRIES,
                || false,
                |_| Some(volume.clone()),
                || {
                    polls.set(polls.get() + 1);
                    polls.get() >= stop_at
                },
            );
            assert_eq!(stopped.status, Status::Partial, "time checkpoint {stop_at}");
            assert_eq!(stopped.reason, Some("timeBudget"));
            assert!(stopped.entries.is_empty());
            if stop_at == time_polls.get() {
                assert_eq!(stopped.visited, 2, "late budget refusal after both rows");
            }
            unchanged();
        }
    }

    fn command_scan(root: &str, id: u64, limit: usize) -> serde_json::Value {
        serde_json::to_value(tauri::async_runtime::block_on(crate::list_junk(
            root.to_string(),
            MAX_MS,
            id,
            limit,
        )))
        .unwrap()
    }

    fn command_empty_scan(
        root: &str,
        id: u64,
        status: &str,
        reason: &str,
        visited: usize,
        lookahead: bool,
    ) -> serde_json::Value {
        serde_json::json!({
            "schema": 1, "scanId": id, "root": root, "status": status,
            "reason": reason, "visited": visited, "lookahead": lookahead, "entries": []
        })
    }

    // Called only inside the one global-batch test, keeping the real
    // process-local batch serialized with every existing ownership case.
    fn exercise_scan_commands(scratch: &Scratch, stale: u64) {
        let root = scratch.root();
        let active = crate::begin_scans().unwrap();
        assert_ne!(active, stale);
        assert_eq!(crate::begin_scans().unwrap_err(), "scanBusy");
        assert!(!crate::cancel_scans(stale));
        assert!(!crate::finish_scans(stale));
        assert_eq!(
            command_scan(&root, stale, MAX_ENTRIES),
            command_empty_scan(&root, stale, "failed", "staleScan", 0, false),
        );
        let held = claim(active, MAX_ENTRIES).unwrap();
        assert_eq!(
            command_scan(&root, active, MAX_ENTRIES),
            command_empty_scan(&root, active, "failed", "scanBusy", 0, false),
        );
        assert!(!held.canceled());
        assert!(crate::finish_scans(active));
        assert!(held.canceled());
        assert_eq!(crate::begin_scans().unwrap_err(), "scanBusy");
        drop(held);

        // A new command batch is unaffected by the old cancellation.
        let id = crate::begin_scans().unwrap();
        fs::write(
            scratch.0.join("unvisited").join("nested"),
            b"outside direct scope",
        )
        .unwrap();
        let direct = scratch.0.join("direct");
        let modified = fs::metadata(&direct)
            .unwrap()
            .modified()
            .unwrap()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64;
        assert_eq!(
            command_scan(&root, id, MAX_ENTRIES),
            serde_json::json!({
                "schema": 1, "scanId": id, "root": root, "status": "complete",
                "reason": null, "visited": 2, "lookahead": false,
                "entries": [{"path": direct.to_str().unwrap(), "dir": false, "bytes": 7, "newest": modified}]
            }),
        );
        let missing = scratch.0.join("missing").to_str().unwrap().to_string();
        assert_eq!(
            command_scan(&missing, id, MAX_ENTRIES),
            command_empty_scan(&missing, id, "missing", "missingRoot", 0, false),
        );
        assert_eq!(
            command_scan(&root, id, 1),
            command_empty_scan(&root, id, "partial", "entryBudget", 1, true),
        );
        assert!(crate::cancel_scans(id));
        assert_eq!(
            command_scan(&root, id, MAX_ENTRIES),
            command_empty_scan(&root, id, "canceled", "canceled", 0, false),
        );
        assert!(crate::finish_scans(id));
        assert!(!crate::finish_scans(id));
        assert_eq!(
            command_scan(&root, id, 1),
            command_empty_scan(&root, id, "failed", "staleScan", 0, false),
        );
        assert_eq!(fs::read(direct).unwrap(), b"fixture");
        assert_eq!(
            fs::read(scratch.0.join("unvisited").join("nested")).unwrap(),
            b"outside direct scope"
        );
    }

    #[test]
    fn malformed_or_non_directory_root_refuses() {
        let s = Scratch::new();
        fs::write(s.0.join("file"), b"x").unwrap();
        for root in [
            "relative",
            r"\\server\share",
            r"\\?\C:\x",
            r"C:\x:stream",
            r"C:\x\..\y",
            r"C:\CON",
            r"C:\x.",
        ] {
            assert_eq!(scan(root.into(), MAX_MS, || false).status, Status::Failed);
        }
        assert_eq!(
            scan(
                s.0.join("file").to_str().unwrap().to_string(),
                MAX_MS,
                || false
            )
            .status,
            Status::Failed
        );
    }
    #[test]
    fn native_batch_ownership_cancellation_and_busy_are_exact() {
        let first = begin().unwrap();
        let claim1 = claim(first, MAX_ENTRIES).unwrap();
        assert!(begin().is_err());
        assert!(claim(first, MAX_ENTRIES).is_err());
        assert!(!cancel(first + 1));
        assert!(!claim1.canceled());
        assert!(cancel(first));
        assert!(claim1.canceled());
        assert!(finish(first));
        assert!(begin().is_err(), "claimed worker still owns the slot");
        drop(claim1);
        let second = begin().unwrap();
        assert_ne!(first, second);
        assert!(!cancel(first));
        let claim2 = claim(second, MAX_ENTRIES).unwrap();
        assert!(!claim2.canceled());
        drop(claim2);
        assert!(finish(second));
        assert!(!finish(second), "completed token is stale");
        assert!(matches!(claim(second, MAX_ENTRIES), Err("staleScan")));

        // Actual completed observations refund only unused entry capacity.
        let scratch = Scratch::new();
        fs::write(scratch.0.join("direct"), b"fixture").unwrap();
        fs::create_dir(scratch.0.join("unvisited")).unwrap();
        let observed = begin().unwrap();
        let result = claim(observed, MAX_ENTRIES)
            .unwrap()
            .scan(scratch.root(), MAX_MS);
        assert_eq!(result.status, Status::Complete);
        assert_eq!(result.visited, 2);
        assert_eq!(result.entries.len(), 1);
        assert!(!result.lookahead);
        let a = claim(observed, MAX_ENTRIES).unwrap();
        assert_eq!(a.limit, 4096);
        drop(a);
        let b = claim(observed, MAX_ENTRIES).unwrap();
        assert_eq!(b.limit, 4092, "only the two visited entries were spent");
        drop(b);
        assert!(matches!(
            claim(observed, MAX_ENTRIES),
            Err("batchEntryBudget")
        ));
        assert!(finish(observed));

        // A pre-canceled worker reports no findings and releases its slot.
        let stopped = begin().unwrap();
        let claimed = claim(stopped, MAX_ENTRIES).unwrap();
        assert!(cancel(stopped));
        let result = claimed.scan(scratch.root(), MAX_MS);
        assert_eq!(result.status, Status::Canceled);
        assert_eq!(result.visited, 0);
        assert!(result.entries.is_empty());
        assert!(finish(stopped));

        // An uncompleted worker consumes its reservation conservatively.
        let bounded = begin().unwrap();
        let a = claim(bounded, MAX_ENTRIES).unwrap();
        assert_eq!(a.limit, 4096);
        drop(a);
        let b = claim(bounded, MAX_ENTRIES).unwrap();
        assert_eq!(b.limit, 4094);
        drop(b);
        assert!(matches!(
            claim(bounded, MAX_ENTRIES),
            Err("batchEntryBudget")
        ));
        assert_eq!(
            command_scan(&scratch.root(), bounded, MAX_ENTRIES),
            command_empty_scan(
                &scratch.root(),
                bounded,
                "partial",
                "batchEntryBudget",
                0,
                false
            ),
        );
        assert!(crate::finish_scans(bounded));
        exercise_scan_commands(&scratch, bounded);
    }
    #[test]
    fn real_scratch_junction_root_ancestor_and_child_refuse() {
        let outside = Scratch::new();
        let inside = Scratch::new();
        fs::write(outside.0.join("sentinel"), b"untouched").unwrap();
        fs::create_dir(outside.0.join("nested")).unwrap();
        fs::write(inside.0.join("valid"), b"valid").unwrap();
        let junction = inside.0.join("junction");
        let made = std::process::Command::new(crate::windows_tools::command("cmd.exe"))
            .args(["/d", "/c", "mklink", "/J"])
            .arg(&junction)
            .arg(&outside.0)
            .output()
            .unwrap();
        assert!(
            made.status.success(),
            "scratch junction fixture could not be created"
        );
        let as_root = scan(junction.to_str().unwrap().into(), MAX_MS, || false);
        let as_ancestor = scan(
            junction.join("nested").to_str().unwrap().into(),
            MAX_MS,
            || false,
        );
        let as_child = scan(inside.root(), MAX_MS, || false);
        fs::remove_dir(&junction).unwrap();
        assert_eq!(
            as_root.status,
            Status::Failed,
            "scan reason: {:?}",
            as_root.reason
        );
        assert_eq!(
            as_ancestor.status,
            Status::Failed,
            "scan reason: {:?}",
            as_ancestor.reason
        );
        assert_eq!(
            as_child.status,
            Status::Partial,
            "scan reason: {:?}",
            as_child.reason
        );
        assert_eq!(as_root.reason, Some("reparseRoot"));
        assert_eq!(as_ancestor.reason, Some("reparseRoot"));
        assert_eq!(as_child.reason, Some("reparseEntry"));
        assert!(as_child.entries.is_empty());
        assert_eq!(fs::read(outside.0.join("sentinel")).unwrap(), b"untouched");
    }
    #[test]
    fn volume_targets_and_pre_stat_reparse_are_fail_closed() {
        for target in [r"\Device\HarddiskVolume7", r"\device\HARDDISKVOLUME123"] {
            assert!(ordinary_volume_target(target));
        }
        for target in [
            r"\??\C:\folder",
            r"\Device\Mup\server",
            r"\Device\HarddiskVolume7\folder",
            r"\Device\HarddiskVolume",
            r"\Device\HarddiskVolume7x",
            "",
        ] {
            assert!(!ordinary_volume_target(target));
        }
        assert_eq!(ordinary_attributes(0x10), Ok(()));
        assert_eq!(ordinary_attributes(0x410), Err(StatError::Reparse));
        assert_eq!(ordinary_attributes(0x400), Err(StatError::Reparse));
    }
    #[test]
    fn early_missing_or_failed_root_cannot_survive_changed_drive_mapping() {
        let volume = r"\device\harddiskvolume1";
        let other = r"\device\harddiskvolume2";
        let missing = Err::<(), _>((Status::Missing, "missingRoot"));
        let denied = Err::<(), _>((Status::Failed, "accessDenied"));
        assert_eq!(same_mapping(volume, Some(volume), missing), missing);
        assert_eq!(
            same_mapping(volume, Some(other), missing),
            Err((Status::Partial, "rootChanged"))
        );
        assert_eq!(
            same_mapping(volume, None, denied),
            Err((Status::Partial, "rootChanged"))
        );
        assert_eq!(
            same_mapping(volume, Some(other), Ok(())),
            Err((Status::Partial, "rootChanged"))
        );
    }
}
