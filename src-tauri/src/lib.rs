// Purgeon's native core. Closed native process and Debloat operation families
// coexist with transitional generic commands used by remaining JavaScript
// backend families; the full privilege migration is not complete.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{Emitter, Manager};

mod atomic_file;
mod boot_native;
mod broker;
mod debloat_native;
mod driver_advisor;
mod driver_inventory;
mod driver_native;
mod eventlogs_native;
mod junk_scan;
mod launch_args;
mod native_operations;
mod pe_worker;
mod persistence_trace;
mod process_io;
mod protected_artifacts;
mod protected_driver_package;
mod recovery_lease;
mod recovery_worker;
mod registry_native;
mod registry_recovery;
mod restore_native;
mod security;
mod security_software_native;
mod snapshot;
mod state_store;
mod task_native;
mod task_platform;
mod tracker;
mod transfer_recovery;
mod transfer_undo;
mod updater_native;
mod windows_tools;
static DATA_LOCK: std::sync::OnceLock<fs::File> = std::sync::OnceLock::new();

#[tauri::command]
async fn persistence_trace(
    request: persistence_trace::Request,
) -> Result<persistence_trace::Trace, String> {
    tauri::async_runtime::spawn_blocking(move || persistence_trace::trace(request))
        .await
        .map_err(|_| "Persistence trace is unavailable".into())
}

#[cfg(test)]
mod persistence_trace_binding_tests {
    use super::*;

    #[test]
    fn invalid_run_name_returns_an_empty_unsupported_trace_through_command() {
        let request = serde_json::from_value::<persistence_trace::Request>(serde_json::json!({
            "kind": "run",
            "source": "hkcu-run",
            "name": "",
        }))
        .unwrap();
        let trace = tauri::async_runtime::block_on(persistence_trace(request)).unwrap();

        assert_eq!(
            serde_json::to_value(trace).unwrap(),
            serde_json::json!({"status": "unsupported", "lookbackDays": 7, "events": []})
        );
    }
}

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SecuritySoftwarePlanRequest {
    plan_id: String,
}

async fn security_software_call<T: Send + 'static>(
    call: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(call)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn acknowledge_security_software_removal(
    request: security_software_native::AcknowledgeRequest,
) -> Result<security_software_native::AcknowledgeResult, String> {
    security_software_call(move || security_software_native::acknowledge(request)).await
}
#[tauri::command]
async fn check_security_software_handoff(
    request: security_software_native::HandoffRequest,
) -> Result<security_software_native::HandoffResult, String> {
    security_software_call(move || security_software_native::check_handoff(request)).await
}

#[tauri::command]
async fn security_software_inventory() -> Result<security_software_native::Inventory, String> {
    security_software_call(security_software_native::inventory).await
}
#[tauri::command]
async fn prepare_security_software_removal(
    request: security_software_native::PrepareRequest,
) -> Result<security_software_native::Plan, String> {
    security_software_call(move || security_software_native::prepare(request)).await
}
#[tauri::command]
async fn launch_security_software_removal(
    request: SecuritySoftwarePlanRequest,
) -> Result<security_software_native::LaunchResult, String> {
    security_software_call(move || security_software_native::launch(&request.plan_id)).await
}
#[tauri::command]
async fn cancel_security_software_removal(
    request: SecuritySoftwarePlanRequest,
) -> Result<security_software_native::CancelResult, String> {
    security_software_call(move || security_software_native::cancel(&request.plan_id)).await
}
#[tauri::command]
async fn security_software_removal_status(
    request: SecuritySoftwarePlanRequest,
) -> Result<security_software_native::Status, String> {
    security_software_call(move || security_software_native::status(&request.plan_id)).await
}

#[cfg(test)]
mod security_software_binding_tests {
    use super::*;

    #[test]
    fn requests_are_closed_and_invalid_ids_reach_real_native_validation() {
        assert!(serde_json::from_value::<SecuritySoftwarePlanRequest>(
            serde_json::json!({"planId": "bad", "path": "C:/untrusted"})
        )
        .is_err());
        let request = || {
            serde_json::from_value::<SecuritySoftwarePlanRequest>(
                serde_json::json!({"planId": "../invalid"}),
            )
            .unwrap()
        };
        tauri::async_runtime::block_on(async {
            assert!(
                prepare_security_software_removal(security_software_native::PrepareRequest {
                    product_id: "../invalid".into(),
                })
                .await
                .is_err()
            );
            assert!(
                serde_json::from_value::<security_software_native::AcknowledgeRequest>(
                    serde_json::json!({"reviewId": "bad", "acknowledgment": "removed"})
                )
                .is_err()
            );
            assert!(serde_json::from_value::<security_software_native::AcknowledgeRequest>(
                serde_json::json!({"reviewId": "bad", "acknowledgment": "reviewedUtilityClosed", "path": "C:/untrusted"})
            ).is_err());
            let acknowledgment = serde_json::from_value::<security_software_native::AcknowledgeRequest>(
                serde_json::json!({"reviewId": "../invalid", "acknowledgment": "reviewedUtilityClosed"})
            ).unwrap();
            assert!(acknowledge_security_software_removal(acknowledgment)
                .await
                .is_err());
            let handoff = serde_json::from_value::<security_software_native::HandoffRequest>(
                serde_json::json!({"reviewId": "../invalid"}),
            )
            .unwrap();
            assert!(check_security_software_handoff(handoff).await.is_err());
            assert!(launch_security_software_removal(request()).await.is_err());
            assert!(cancel_security_software_removal(request()).await.is_err());
            assert!(security_software_removal_status(request()).await.is_err());
        });
    }

    #[test]
    fn blocking_boundary_preserves_success_native_error_and_worker_failure() {
        tauri::async_runtime::block_on(async {
            assert_eq!(security_software_call(|| Ok(42)).await.unwrap(), 42);
            assert_eq!(
                security_software_call::<()>(|| Err("native refusal".into()))
                    .await
                    .unwrap_err(),
                "native refusal"
            );
            assert!(
                security_software_call::<()>(|| panic!("inert worker failure"))
                    .await
                    .unwrap_err()
                    .contains("inert worker failure")
            );
        });
    }
}

#[tauri::command]
async fn reserve_update_download(
    expected: updater_native::Expected,
) -> Result<updater_native::Download, String> {
    tauri::async_runtime::spawn_blocking(move || updater_native::reserve(expected))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn cancel_update_download(id: String) -> Result<updater_native::Cancelled, String> {
    tauri::async_runtime::spawn_blocking(move || updater_native::cancel(&id))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn launch_verified_update(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || updater_native::launch(&id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn consume_update_exit_marker() -> bool {
    tauri::async_runtime::spawn_blocking(updater_native::consume_exit_marker)
        .await
        .unwrap_or(false)
}

#[tauri::command]
async fn task_inventory(cursor: Option<String>) -> Result<task_native::Page, String> {
    tauri::async_runtime::spawn_blocking(move || task_native::query(cursor))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
fn task_recovery(journal_id: String) -> Result<serde_json::Value, String> {
    task_native::recovery_status(&journal_id)
}
#[tauri::command]
async fn task_owned_status(role: task_platform::OwnedRole) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || task_native::owned_status(role))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn select_task_program(
    app: tauri::AppHandle,
) -> Result<Option<task_native::ProgramView>, String> {
    tauri::async_runtime::spawn_blocking(move || task_native::select_program(&app))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn prepare_task_operation(
    request: task_native::Request,
) -> Result<task_native::PlanView, String> {
    tauri::async_runtime::spawn_blocking(move || task_native::prepare(request))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn execute_task_operation(plan_id: String) -> Result<task_native::ResultView, String> {
    tauri::async_runtime::spawn_blocking(move || task_native::execute(&plan_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn driver_retirement_advisor() -> Result<driver_advisor::Report, String> {
    tauri::async_runtime::spawn_blocking(driver_advisor::read)
        .await
        .map_err(|_| driver_advisor::FAILURE.to_string())?
}

#[tauri::command]
async fn driver_inventory() -> Result<Vec<driver_native::DriverView>, String> {
    tauri::async_runtime::spawn_blocking(driver_native::list)
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn prepare_driver_operation(
    request: driver_native::Request,
) -> Result<driver_native::PlanView, String> {
    tauri::async_runtime::spawn_blocking(move || driver_native::prepare(request))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn execute_driver_operation(plan_id: String) -> Result<driver_native::ResultView, String> {
    tauri::async_runtime::spawn_blocking(move || driver_native::execute(&plan_id))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
fn driver_recovery(journal_id: String) -> Result<serde_json::Value, String> {
    driver_native::query_recovery(&journal_id)
}

#[tauri::command]
async fn boot_state() -> Result<boot_native::State, String> {
    tauri::async_runtime::spawn_blocking(boot_native::state)
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn prepare_boot_operation(
    request: boot_native::Request,
) -> Result<boot_native::PlanView, String> {
    tauri::async_runtime::spawn_blocking(move || boot_native::prepare(request))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn execute_boot_operation(plan_id: String) -> Result<boot_native::ResultView, String> {
    tauri::async_runtime::spawn_blocking(move || boot_native::execute(&plan_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn prepare_process_operation(
    request: broker::ProcessRequest,
) -> Result<broker::ProcessPlan, String> {
    broker::prepare(request)
}

#[tauri::command]
async fn execute_process_operation(
    app: tauri::AppHandle,
    plan_id: String,
) -> Result<broker::ProcessResult, String> {
    let data = portable_dir()
        .or_else(|| app.path().app_data_dir().ok())
        .ok_or("No application data directory")?;
    tauri::async_runtime::spawn_blocking(move || broker::execute(&plan_id, &data))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn elevate_handoff() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(broker::elevate_handoff)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn debloat_status() -> Result<Vec<debloat_native::Status>, String> {
    debloat_native::list()
}
#[tauri::command]
fn prepare_debloat_operation(
    request: debloat_native::Request,
) -> Result<debloat_native::PlanView, String> {
    debloat_native::prepare(request)
}
#[tauri::command]
fn prepare_debloat_recovery(
    request: debloat_native::RecoveryRequest,
) -> Result<debloat_native::PlanView, String> {
    debloat_native::prepare_recovery(request)
}
#[tauri::command]
async fn execute_debloat_operation(plan_id: String) -> Result<debloat_native::ResultView, String> {
    tauri::async_runtime::spawn_blocking(move || debloat_native::execute(&plan_id))
        .await
        .map_err(|e| e.to_string())?
}

fn registry_data_root(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    portable_dir()
        .or_else(|| app.path().app_data_dir().ok())
        .ok_or_else(|| "Application data folder is unavailable".to_string())
}

#[tauri::command]
fn registry_query(
    request: registry_native::QueryRequest,
) -> Result<registry_native::QueryResult, String> {
    registry_native::query(request)
}
#[tauri::command]
fn prepare_registry_write(
    request: registry_native::WriteRequest,
) -> Result<registry_native::PlanView, String> {
    registry_native::prepare_write(request)
}
#[tauri::command]
async fn execute_registry_write(
    plan_id: String,
    recovery_token: Option<String>,
) -> Result<registry_native::OpResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        registry_native::execute_write(&plan_id, recovery_token.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn prepare_registry_export(
    app: tauri::AppHandle,
    request: registry_native::FileRequest,
) -> Result<registry_native::PlanView, String> {
    let root = registry_data_root(&app)?;
    registry_native::prepare_export(request, &root)
}
#[tauri::command]
async fn execute_registry_export(plan_id: String) -> Result<registry_native::OpResult, String> {
    tauri::async_runtime::spawn_blocking(move || registry_native::execute_export(&plan_id))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
fn prepare_registry_import(
    app: tauri::AppHandle,
    request: registry_native::FileRequest,
) -> Result<registry_native::PlanView, String> {
    let root = registry_data_root(&app)?;
    registry_native::prepare_import(request, &root)
}
#[tauri::command]
async fn execute_registry_import(
    plan_id: String,
    recovery_token: Option<String>,
) -> Result<registry_native::OpResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        registry_native::execute_import(&plan_id, recovery_token.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn prepare_service_config(
    request: registry_native::ServiceRequest,
) -> Result<registry_native::PlanView, String> {
    registry_native::prepare_service(request)
}
#[tauri::command]
async fn execute_service_config(
    plan_id: String,
    recovery_token: Option<String>,
) -> Result<registry_native::OpResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        registry_native::execute_service(&plan_id, recovery_token.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod typed_registry_binding_tests {
    use super::*;

    #[test]
    fn invalid_registry_service_requests_and_unissued_plans_refuse_at_command_boundary() {
        let query = registry_native::QueryRequest {
            key: "HKCU\\Software\\PrivateFixture".into(),
            names: Some(vec!["value\0alias".into()]),
        };
        assert!(registry_query(query).unwrap_err().contains("NUL"));
        let write = registry_native::WriteRequest::DeleteValue {
            key: "HKCU\\Software\\PrivateFixture".into(),
            name: Some("value\0alias".into()),
        };
        assert!(prepare_registry_write(write).unwrap_err().contains("NUL"));
        assert!(
            prepare_service_config(registry_native::ServiceRequest::Delete {
                name: "invalid\0alias".into(),
            })
            .unwrap_err()
            .contains("Invalid service name")
        );
        assert!(
            prepare_service_config(registry_native::ServiceRequest::SetStartMode {
                name: "PrivateFixture".into(),
                mode: "not-a-mode".into(),
            })
            .unwrap_err()
            .contains("Unsupported service start mode")
        );

        // The invented ID cannot be issued by the native random-ID budget.
        // These actual async wrappers must refuse before opening any system
        // registry or service handle and before any recovery-token validation.
        let id = || "synthetic-unissued-plan-fixture".to_string();
        let token = || Some("synthetic-invalid-recovery-token".to_string());
        tauri::async_runtime::block_on(async {
            assert!(execute_registry_write(id(), token())
                .await
                .unwrap_err()
                .contains("missing"));
            assert!(execute_registry_export(id())
                .await
                .unwrap_err()
                .contains("missing"));
            assert!(execute_registry_import(id(), token())
                .await
                .unwrap_err()
                .contains("missing"));
            assert!(execute_service_config(id(), token())
                .await
                .unwrap_err()
                .contains("missing"));
        });
    }
}

#[tauri::command]
fn admin_check() -> bool {
    registry_native::admin_check()
}

#[tauri::command]
async fn query_operation(
    request: native_operations::QueryRequest,
) -> Result<native_operations::QueryResult, String> {
    tauri::async_runtime::spawn_blocking(move || native_operations::query(request))
        .await
        .map_err(|error| error.to_string())?
}
#[tauri::command]
async fn select_resource(
    app: tauri::AppHandle,
    selection: native_operations::SelectionKind,
) -> Result<Option<native_operations::SelectionView>, String> {
    tauri::async_runtime::spawn_blocking(move || native_operations::select(&app, selection))
        .await
        .map_err(|error| error.to_string())?
}
#[tauri::command]
async fn prepare_operation(
    request: native_operations::OperationRequest,
) -> Result<native_operations::PlanView, String> {
    tauri::async_runtime::spawn_blocking(move || native_operations::prepare(request))
        .await
        .map_err(|error| error.to_string())?
}
#[tauri::command]
async fn execute_operation(plan_id: String) -> Result<native_operations::OperationResult, String> {
    tauri::async_runtime::spawn_blocking(move || native_operations::execute(&plan_id))
        .await
        .map_err(|error| error.to_string())?
}
#[tauri::command]
async fn recover_operation(
    request: native_operations::RecoveryRequest,
) -> Result<native_operations::PlanView, String> {
    tauri::async_runtime::spawn_blocking(move || native_operations::recover(request))
        .await
        .map_err(|error| error.to_string())?
}
#[tauri::command]
async fn cancel_operation(plan_id: String) -> Result<native_operations::CancelResult, String> {
    tauri::async_runtime::spawn_blocking(move || native_operations::cancel(&plan_id))
        .await
        .map_err(|error| error.to_string())?
}

#[derive(serde::Deserialize, Serialize, Default)]
struct SecretRing {
    current: String,
    previous: Vec<String>,
}
static SECRET_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn secret_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use sha2::{Digest, Sha256};
    let local = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let effective = portable_dir().unwrap_or_else(|| local.clone());
    fs::create_dir_all(&effective).map_err(|e| e.to_string())?;
    let identity = effective
        .canonicalize()
        .map_err(|e| e.to_string())?
        .to_string_lossy()
        .to_lowercase();
    let hash = Sha256::digest(identity.as_bytes());
    let key: String = hash.iter().map(|b| format!("{b:02x}")).collect();
    Ok(local.join(format!("backup-secret-{key}.dpapi")))
}

fn read_secret_ring(app: &tauri::AppHandle) -> Result<SecretRing, String> {
    let p = secret_path(app)?;
    if !p.exists() {
        return Ok(SecretRing::default());
    }
    use std::io::Read;
    let file = fs::File::open(p).map_err(|e| e.to_string())?;
    if file.metadata().map_err(|e| e.to_string())?.len() > 65536 {
        return Err("Protected secret exceeds size limit".into());
    }
    let mut bytes = Vec::new();
    file.take(65537)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > 65536 {
        return Err("Protected secret exceeds size limit".into());
    }
    serde_json::from_slice(&security::protect(&bytes, true)?).map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_get(app: tauri::AppHandle) -> Result<String, String> {
    let _lock = SECRET_LOCK.lock().map_err(|e| e.to_string())?;
    Ok(read_secret_ring(&app)?.current)
}

#[tauri::command]
fn secret_keys(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let _lock = SECRET_LOCK.lock().map_err(|e| e.to_string())?;
    let ring = read_secret_ring(&app)?;
    let mut keys = ring.previous;
    if !ring.current.is_empty() {
        keys.insert(0, ring.current);
    }
    keys.dedup();
    Ok(keys)
}

#[tauri::command]
fn secret_set(app: tauri::AppHandle, value: String) -> Result<(), String> {
    let _lock = SECRET_LOCK.lock().map_err(|e| e.to_string())?;
    if value.len() > 4096 {
        return Err("Secret exceeds size limit".into());
    }
    let target = secret_path(&app)?;
    let dir = target.parent().ok_or("No secret directory")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut ring = read_secret_ring(&app)?;
    if ring.current == value {
        return Ok(());
    }
    if !ring.current.is_empty() && !ring.previous.contains(&ring.current) {
        ring.previous.push(ring.current.clone());
    }
    if ring.previous.len() > 8 {
        return Err("Secret rotation limit reached. Preserve and migrate old encrypted backups before changing the key again.".into());
    }
    ring.previous.retain(|key| key != &value);
    ring.current = value;
    let plain = serde_json::to_vec(&ring).map_err(|e| e.to_string())?;
    let encoded = security::protect(&plain, false)?;
    atomic_file::write(target.to_str().ok_or("Invalid secret path")?, &encoded)
}

#[tauri::command]
async fn copy_file_checked(source: String, target: String) -> Result<u64, String> {
    security::checked_path(&source)?;
    security::checked_path(&target)?;
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::{Seek, SeekFrom};
        use std::os::windows::fs::OpenOptionsExt;
        let mut input = fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(&source)
            .map_err(|e| e.to_string())?;
        security::verify_handle_path(&input, &source)?;
        if !input.metadata().map_err(|e| e.to_string())?.is_file() {
            return Err("Source is not a regular file".into());
        }
        if let Some(parent) = Path::new(&target).parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        security::checked_path(&target)?;
        let mut output = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(0)
            .create_new(true)
            .open(&target)
            .map_err(|e| e.to_string())?;
        security::verify_handle_path(&output, &target)?;
        let (copied, source_hash) = process_io::copy_hash(&mut input, &mut output)?;
        output.sync_all().map_err(|e| e.to_string())?;
        output.seek(SeekFrom::Start(0)).map_err(|e| e.to_string())?;
        if source_hash != process_io::hash_reader(&mut output)? {
            return Err("Copied file failed SHA-256 verification".into());
        }
        Ok(copied)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
struct ExecResult {
    ok: bool,
    code: i32,
    stdout: String,
    stderr: String,
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

#[tauri::command]
fn acquire_recovery_lease(app: tauri::AppHandle) -> Result<String, String> {
    let data = portable_dir()
        .or_else(|| app.path().app_data_dir().ok())
        .ok_or("No application data directory")?;
    // Same data identity as sys_info/initBackend, never a renderer-supplied path.
    recovery_lease::acquire(&data)
}
#[tauri::command]
fn release_recovery_lease(token: String) -> Result<(), String> {
    recovery_lease::release(&token)
}

/// Runs a PowerShell script (Windows PowerShell 5.1, always present) with optional stdin.
/// Fails with stderr when the script exits with an error.
#[tauri::command]
async fn run_ps(
    script: String,
    input: Option<String>,
    timeout_ms: Option<u64>,
    recovery_token: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        process_io::validate_input(input.as_deref())?;
        let wrapped = format!("$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;{script}");
        let utf16: Vec<u8> = wrapped.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
        // A PSModulePath inherited from PowerShell 7 stops Windows PowerShell loading its own modules.
        let mut command = Command::new(windows_tools::command("powershell.exe"));
        command
            .env_remove("PSModulePath")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &STANDARD.encode(utf16)])
            .creation_flags(CREATE_NO_WINDOW);
        let limit = Duration::from_millis(timeout_ms.unwrap_or(60000).clamp(1000, 1800000));
        let output = match recovery_token {
            Some(token) => recovery_worker::execute(&token, &command, input, limit)?,
            None => process_io::execute(&mut command, input, limit)?,
        };
        if output.status.success() {
            Ok(text(&output.stdout))
        } else {
            let err = text(&output.stderr);
            Err(if err.trim().is_empty() { format!("PowerShell exited with {}", output.status) } else { err })
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Runs a program directly (no shell), e.g. reg.exe, sc.exe or net.exe.
fn dispatch_exec(
    command: &mut Command,
    recovery_token: Option<&str>,
    timeout: Duration,
) -> Result<std::process::Output, String> {
    match recovery_token {
        Some(token) => recovery_worker::execute(token, command, None, timeout),
        None => command.output().map_err(|e| e.to_string()),
    }
}

/// The generic `exec` command accepts only the executable basenames the
/// JavaScript core actually names, derived from the `sys.exec` / `execFile`
/// call sites in packages/purgeon-core/src/internal: dism.exe (health.js,
/// junk.js), sfc.exe (health.js), cleanmgr.exe (junk.js), powercfg
/// (power.js), vssadmin.exe (restoremgr.js), and winget (winget.js).
/// Registry, service and elevation calls no longer appear here: they run
/// through the typed native operations in registry_native.rs. Callers pass
/// bare names only — windows_tools::command resolves the known tools under
/// the OS system directory — so any name carrying a path, and any other
/// basename, is refused before spawn.
const EXEC_ALLOWLIST: &[&str] = &[
    "cleanmgr.exe",
    "dism.exe",
    "powercfg",
    "powercfg.exe",
    "sfc.exe",
    "vssadmin.exe",
    "winget",
    "winget.exe",
];

fn exec_allowed(file: &str) -> bool {
    !file.contains(['\\', '/', ':', '\0'])
        && EXEC_ALLOWLIST
            .iter()
            .any(|name| file.eq_ignore_ascii_case(name))
}

#[cfg(test)]
mod exec_allowlist_tests {
    use super::*;

    #[test]
    fn allows_only_the_basenames_the_core_names() {
        for name in [
            "dism.exe",
            "Dism.exe",
            "sfc.exe",
            "cleanmgr.exe",
            "vssadmin.exe",
            "powercfg",
            "powercfg.exe",
            "winget",
        ] {
            assert!(exec_allowed(name), "{name} should be allowed");
        }
        for name in [
            "reg.exe",
            "REG.EXE",
            "sc.exe",
            "net.exe",
            "powershell.exe",
            "cmd.exe",
            "explorer.exe",
            "msiexec.exe",
            "C:\\Tools\\reg.exe",
            "tools\\reg.exe",
            "./reg.exe",
            "reg.exe:stream",
            "",
        ] {
            assert!(!exec_allowed(name), "{name} should be refused");
        }
    }
}

#[tauri::command]
async fn exec(file: String, args: Vec<String>, recovery_token: Option<String>) -> ExecResult {
    tauri::async_runtime::spawn_blocking(move || {
        if !exec_allowed(&file) {
            return ExecResult {
                ok: false,
                code: -1,
                stdout: String::new(),
                stderr: format!("Executable is not on the native allowlist: {file}"),
            };
        }
        let mut command = Command::new(windows_tools::command(&file));
        command.args(&args).creation_flags(CREATE_NO_WINDOW);
        match dispatch_exec(
            &mut command,
            recovery_token.as_deref(),
            Duration::from_secs(120),
        ) {
            Ok(o) => ExecResult {
                ok: o.status.success(),
                code: o.status.code().unwrap_or(-1),
                stdout: text(&o.stdout),
                stderr: text(&o.stderr),
            },
            Err(e) => ExecResult {
                ok: false,
                code: -1,
                stdout: String::new(),
                stderr: e.to_string(),
            },
        }
    })
    .await
    .unwrap_or(ExecResult {
        ok: false,
        code: -1,
        stdout: String::new(),
        stderr: "task failed".into(),
    })
}

/// Runs an uninstall command line exactly as stored in the registry (through cmd, as Windows
/// does) and waits for it. The uninstaller's own windows still appear.
#[tauri::command]
async fn run_command_line(command_line: String) -> ExecResult {
    tauri::async_runtime::spawn_blocking(move || {
        match Command::new(windows_tools::command("cmd.exe"))
            .raw_arg(format!("/d /s /c \"{command_line}\""))
            .creation_flags(CREATE_NO_WINDOW)
            .status()
        {
            Ok(s) => ExecResult {
                ok: s.success(),
                code: s.code().unwrap_or(-1),
                stdout: String::new(),
                stderr: String::new(),
            },
            Err(e) => ExecResult {
                ok: false,
                code: -1,
                stdout: String::new(),
                stderr: e.to_string(),
            },
        }
    })
    .await
    .unwrap_or(ExecResult {
        ok: false,
        code: -1,
        stdout: String::new(),
        stderr: "task failed".into(),
    })
}

/// Starts a program or document without waiting (installers, regedit).
#[tauri::command]
fn launch(file: String, args: Vec<String>) -> Result<(), String> {
    Command::new(windows_tools::command(&file))
        .args(args)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
struct Entry {
    name: String,
    dir: bool,
    file: bool,
    link: bool,
}

#[tauri::command]
fn read_dir(path: String) -> Vec<Entry> {
    let Ok(rd) = fs::read_dir(&path) else {
        return vec![];
    };
    rd.flatten()
        .filter_map(|e| {
            let t = e.file_type().ok()?;
            Some(Entry {
                name: e.file_name().to_string_lossy().into_owned(),
                dir: t.is_dir(),
                file: t.is_file(),
                link: t.is_symlink(),
            })
        })
        .collect()
}

#[derive(Serialize)]
struct Stat {
    size: u64,
    dir: bool,
    created: f64,
    modified: f64,
}

fn millis(t: std::io::Result<std::time::SystemTime>) -> f64 {
    t.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}

#[tauri::command]
fn stat(path: String) -> Option<Stat> {
    let m = fs::metadata(&path).ok()?;
    Some(Stat {
        size: m.len(),
        dir: m.is_dir(),
        created: millis(m.created()),
        modified: millis(m.modified()),
    })
}

#[tauri::command]
fn exists(path: String) -> bool {
    Path::new(&path).exists()
}

#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_text(path: String, contents: String) -> Result<(), String> {
    atomic_file::write_in_place(&path, contents.as_bytes(), false)
}

#[tauri::command]
async fn write_text_atomic(path: String, contents: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || atomic_file::write(&path, contents.as_bytes()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn commit_staged_file(source: String, target: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || atomic_file::commit_staged(&source, &target))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn read_optional_text(path: String) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
async fn list_restore_points() -> Result<Vec<restore_native::Point>, String> {
    tauri::async_runtime::spawn_blocking(restore_native::list)
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn prepare_restore_removal(
    request: restore_native::Request,
) -> Result<restore_native::PlanView, String> {
    tauri::async_runtime::spawn_blocking(move || restore_native::prepare(request))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn execute_restore_removal(plan_id: String) -> Result<restore_native::ResultView, String> {
    tauri::async_runtime::spawn_blocking(move || restore_native::execute(&plan_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn make_dir(path: String) -> Result<(), String> {
    security::checked_path(path.trim_end_matches('\\'))?;
    fs::create_dir_all(path).map_err(|e| e.to_string())
}

/// Deletes Purgeon's own data (backups, records). Program leftovers go to the
/// Recycle Bin through the JavaScript side instead.
#[tauri::command]
fn remove_path(app: tauri::AppHandle, path: String) -> Result<(), String> {
    security::checked_path(&path)?;
    let mut roots = Vec::new();
    if let Ok(data) = app.path().app_data_dir() {
        roots.push(data);
    }
    if let Some(data) = portable_dir() {
        roots.push(data);
    }
    remove_owned_path(&path, &roots, updater_native::exit_marker_path().as_deref())
}

fn remove_owned_path(path: &str, roots: &[PathBuf], marker: Option<&Path>) -> Result<(), String> {
    let owned = |target: &str| {
        let target = target.trim_end_matches('\\').to_lowercase();
        roots.iter().any(|root| {
            target
                .starts_with(&(root.to_string_lossy().trim_end_matches('\\').to_lowercase() + "\\"))
        })
    };
    let p = Path::new(path);
    if !owned(path) {
        return Err("Permanent deletion is restricted to Purgeon's own state. User files must go to the Recycle Bin.".into());
    }
    if marker.is_some_and(|marker| {
        let contains_marker = |candidate: &str| {
            marker
                .ancestors()
                .any(|ancestor| candidate.eq_ignore_ascii_case(&ancestor.to_string_lossy()))
        };
        contains_marker(path)
            || (owned(&marker.to_string_lossy())
                && fs::canonicalize(p).is_ok_and(|resolved| {
                    contains_marker(resolved.to_string_lossy().trim_start_matches(r"\\?\"))
                }))
    }) {
        return Err("The installer exit marker is reserved for the native updater.".into());
    }
    if !p.exists() {
        return Ok(());
    }
    if p.is_dir() {
        fs::remove_dir_all(p)
    } else {
        fs::remove_file(p)
    }
    .map_err(|e| e.to_string())
}

#[cfg(test)]
#[test]
fn update_exit_marker_is_not_generically_removable_even_under_owned_state() {
    let root = std::env::temp_dir().join(format!(
        "purgeon-marker-policy-{}",
        broker::random_id().unwrap()
    ));
    fs::create_dir(&root).unwrap();
    let owned = root.join("state");
    fs::create_dir(&owned).unwrap();
    let install = owned.join("install");
    fs::create_dir(&install).unwrap();
    let marker = install.join("exit-for-update");
    let child = marker.join("untouched");
    fs::create_dir(&marker).unwrap();
    fs::write(&child, b"sentinel").unwrap();
    let roots = [owned];
    assert!(
        remove_owned_path(marker.to_str().unwrap(), &roots, Some(&marker))
            .unwrap_err()
            .contains("reserved for the native updater")
    );
    assert!(remove_owned_path(marker.to_str().unwrap(), &[], Some(&marker)).is_err());
    assert!(
        remove_owned_path(install.to_str().unwrap(), &roots, Some(&marker))
            .unwrap_err()
            .contains("reserved for the native updater")
    );
    assert_eq!(fs::read(&child).unwrap(), b"sentinel");
    let ordinary = roots[0].join("ordinary");
    let file = roots[0].join("file");
    fs::create_dir(&ordinary).unwrap();
    fs::write(ordinary.join("nested"), b"ordinary").unwrap();
    fs::write(&file, b"ordinary").unwrap();
    for target in [&file, &ordinary, &file] {
        remove_owned_path(target.to_str().unwrap(), &roots, Some(&marker)).unwrap();
        assert!(!target.exists());
    }
    fs::remove_file(child).unwrap();
    fs::remove_dir(marker).unwrap();
    fs::remove_dir(install).unwrap();
    fs::remove_dir(&roots[0]).unwrap();
    fs::remove_dir(root).unwrap();
}

/// Moves a leftover file or folder to the Recycle Bin, without any Windows dialogs.
#[tauri::command]
async fn move_to_trash(path: String) -> Result<(), String> {
    security::checked_path(&path)?;
    tauri::async_runtime::spawn_blocking(move || trash::delete(&path).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn capture_transfer_replacement(
    target: String,
    directory: bool,
) -> Result<transfer_recovery::Receipt, String> {
    tauri::async_runtime::spawn_blocking(move || transfer_recovery::capture(&target, directory))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn validate_transfer_replacement(
    target: String,
    receipt: transfer_recovery::Receipt,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || transfer_recovery::validate(&target, &receipt))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn restore_transfer_replacement(
    target: String,
    receipt: transfer_recovery::Receipt,
) -> Result<transfer_recovery::Restored, String> {
    tauri::async_runtime::spawn_blocking(move || transfer_recovery::restore(&target, &receipt))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn observe_transfer_target(
    target: transfer_undo::Target,
) -> Result<transfer_undo::State, String> {
    tauri::async_runtime::spawn_blocking(move || transfer_undo::observe(&target))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn acquire_transfer_undo(app: tauri::AppHandle, id: String) -> Result<String, String> {
    let root = portable_dir()
        .or_else(|| app.path().app_data_dir().ok())
        .ok_or("No application data directory")?
        .join("transfers");
    tauri::async_runtime::spawn_blocking(move || transfer_undo::acquire(&root, &id))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn reserve_transfer_restore(
    app: tauri::AppHandle,
) -> Result<transfer_undo::Reservation, String> {
    let root = portable_dir()
        .or_else(|| app.path().app_data_dir().ok())
        .ok_or("No application data directory")?
        .join("transfers");
    tauri::async_runtime::spawn_blocking(move || transfer_undo::reserve(&root))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
fn release_transfer_undo(token: String) -> Result<(), String> {
    transfer_undo::release(&token)
}
#[tauri::command]
async fn pin_transfer_registry_export(
    token: String,
    name: String,
) -> Result<transfer_undo::PinnedExport, String> {
    tauri::async_runtime::spawn_blocking(move || transfer_undo::pin_export(&token, &name))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn import_transfer_registry_export(
    token: String,
    pin: String,
) -> Result<transfer_undo::ImportedExport, String> {
    tauri::async_runtime::spawn_blocking(move || transfer_undo::import_export(&token, &pin))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn stage_transfer_undo(
    token: String,
    id: String,
    step: u32,
    target: transfer_undo::Target,
    expected: transfer_undo::State,
    apply: bool,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        transfer_undo::stage(&token, &id, step, &target, &expected, apply)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn saved_transfer_undo_stage(
    token: String,
    id: String,
    step: u32,
    target: transfer_undo::Target,
    expected: transfer_undo::State,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        transfer_undo::staged(&token, &id, step, &target, &expected)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn transfer_original_at_target(
    target: String,
    receipt: transfer_recovery::Receipt,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        transfer_recovery::original_at_target(&target, &receipt)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Lists folders to `max_dir_depth` and files to `max_file_depth` under each root, as
/// "D<path>" / "F<path>" lines, for installation snapshots. Links are not followed.
#[tauri::command]
async fn walk(roots: Vec<String>, max_dir_depth: u32, max_file_depth: u32) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut out = Vec::new();
        fn go(dir: &Path, depth: u32, md: u32, mf: u32, out: &mut Vec<String>) {
            let Ok(rd) = fs::read_dir(dir) else { return };
            for e in rd.flatten() {
                let Ok(t) = e.file_type() else { continue };
                if t.is_symlink() {
                    continue;
                }
                let p = e.path();
                if t.is_dir() {
                    out.push(format!("D{}", p.display()));
                    if depth < md {
                        go(&p, depth + 1, md, mf, out);
                    }
                } else if t.is_file() && depth <= mf {
                    out.push(format!("F{}", p.display()));
                }
            }
        }
        for r in roots {
            go(Path::new(&r), 1, max_dir_depth, max_file_depth, &mut out);
        }
        out
    })
    .await
    .unwrap_or_default()
}

#[derive(Serialize)]
struct FolderSize {
    bytes: u64,
    entries: u64,
    truncated: bool,
}

/// Total size of a folder, skipping links, stopping at an entry and time budget.
#[tauri::command]
async fn folder_size(path: String, max_entries: u64, max_ms: u64) -> FolderSize {
    tauri::async_runtime::spawn_blocking(move || {
        let start = Instant::now();
        let (mut bytes, mut entries, mut truncated) = (0u64, 0u64, false);
        let mut stack: Vec<PathBuf> = vec![PathBuf::from(path)];
        while let Some(dir) = stack.pop() {
            if entries > max_entries || start.elapsed() > Duration::from_millis(max_ms) {
                truncated = true;
                break;
            }
            let Ok(rd) = fs::read_dir(&dir) else { continue };
            for e in rd.flatten() {
                entries += 1;
                let Ok(t) = e.file_type() else { continue };
                if t.is_symlink() {
                    continue;
                }
                if t.is_dir() {
                    stack.push(e.path());
                } else if t.is_file() {
                    bytes += e.metadata().map(|m| m.len()).unwrap_or(0);
                }
            }
        }
        FolderSize {
            bytes,
            entries,
            truncated,
        }
    })
    .await
    .unwrap_or(FolderSize {
        bytes: 0,
        entries: 0,
        truncated: true,
    })
}

/// SHA-256 of each file, as lowercase hex; empty for a file that cannot be read.
#[tauri::command]
async fn sha256_files(paths: Vec<String>) -> Vec<String> {
    use sha2::{Digest, Sha256};
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .iter()
            .map(|p| {
                let Ok(mut f) = fs::File::open(p) else {
                    return String::new();
                };
                let mut h = Sha256::new();
                let mut buf = vec![0u8; 64 * 1024];
                loop {
                    match std::io::Read::read(&mut f, &mut buf) {
                        Ok(0) => break,
                        Ok(n) => h.update(&buf[..n]),
                        Err(_) => return String::new(),
                    }
                }
                h.finalize().iter().map(|b| format!("{b:02x}")).collect()
            })
            .collect()
    })
    .await
    .unwrap_or_default()
}

/// Appends text to a file (the command log), creating it and its folder if needed.
#[tauri::command]
fn append_text(path: String, contents: String) -> Result<(), String> {
    atomic_file::write_in_place(&path, contents.as_bytes(), true)
}
/// When each uninstall entry was last written (ms since 1970), keyed like the program list
/// ("HKLM\SOFTWARE\...\Uninstall\X"). Programs written within a minute or two of each other were
/// usually installed together.
#[tauri::command]
fn uninstall_key_times() -> std::collections::HashMap<String, f64> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};
    use winreg::RegKey;
    let mut out = std::collections::HashMap::new();
    let roots = [
        (
            HKEY_LOCAL_MACHINE,
            "HKLM",
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
        ),
        (
            HKEY_LOCAL_MACHINE,
            "HKLM",
            "SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
        ),
        (
            HKEY_CURRENT_USER,
            "HKCU",
            "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
        ),
    ];
    for (hive, label, path) in roots {
        let Ok(root) =
            RegKey::predef(hive).open_subkey_with_flags(path, KEY_READ | KEY_WOW64_64KEY)
        else {
            continue;
        };
        for name in root.enum_keys().flatten() {
            let Ok(key) = root.open_subkey_with_flags(&name, KEY_READ | KEY_WOW64_64KEY) else {
                continue;
            };
            let Ok(info) = key.query_info() else { continue };
            let ft = &info.last_write_time;
            let ticks = ((ft.dwHighDateTime as u64) << 32) | ft.dwLowDateTime as u64;
            if ticks > 116_444_736_000_000_000 {
                out.insert(
                    format!("{label}\\{path}\\{name}"),
                    ((ticks - 116_444_736_000_000_000) / 10_000) as f64,
                );
            }
        }
    }
    out
}
#[derive(Serialize)]
struct RegHit {
    kind: &'static str,
    path: String,
    name: String,
    data: String,
}

#[derive(Serialize)]
struct RegSearch {
    results: Vec<RegHit>,
    #[serde(rename = "timedOut")]
    timed_out: bool,
    full: bool,
}

/// Registry keys whose name contains `term`, and values whose name or text mentions it, under
/// HKCU\Software and HKLM\SOFTWARE (Classes is left out: it is huge and shared).
#[tauri::command]
async fn search_registry(term: String, max: usize, max_ms: u64) -> RegSearch {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};
    use winreg::{RegKey, RegValue};
    tauri::async_runtime::spawn_blocking(move || {
        let needle = term.to_lowercase();
        let start = Instant::now();
        let mut out = Vec::new();
        let mut timed_out = false;
        fn text(v: &RegValue) -> Option<String> {
            match v.vtype {
                winreg::enums::RegType::REG_SZ
                | winreg::enums::RegType::REG_EXPAND_SZ
                | winreg::enums::RegType::REG_MULTI_SZ => {
                    Some(snapshot::utf16(&v.bytes).replace('\0', " | "))
                }
                _ => None,
            }
        }
        let mut stack: Vec<(RegKey, String, u32)> = Vec::new();
        for (hive, name, path) in [
            (HKEY_CURRENT_USER, "HKEY_CURRENT_USER", "Software"),
            (HKEY_LOCAL_MACHINE, "HKEY_LOCAL_MACHINE", "SOFTWARE"),
        ] {
            if let Ok(k) =
                RegKey::predef(hive).open_subkey_with_flags(path, KEY_READ | KEY_WOW64_64KEY)
            {
                stack.push((k, format!("{name}\\{path}"), 0));
            }
        }
        while let Some((key, full, depth)) = stack.pop() {
            if out.len() >= max {
                break;
            }
            if start.elapsed() > Duration::from_millis(max_ms) {
                timed_out = true;
                break;
            }
            let leaf = full.rsplit('\\').next().unwrap_or("").to_lowercase();
            if depth > 0 && leaf.contains(&needle) {
                out.push(RegHit {
                    kind: "key",
                    path: full.clone(),
                    name: String::new(),
                    data: String::new(),
                });
                continue; // the key covers everything inside it
            }
            for (vname, value) in key.enum_values().flatten() {
                let data = text(&value).unwrap_or_default();
                if vname.to_lowercase().contains(&needle) || data.to_lowercase().contains(&needle) {
                    out.push(RegHit {
                        kind: "value",
                        path: full.clone(),
                        name: vname,
                        data: data.chars().take(200).collect(),
                    });
                }
            }
            if depth < 14 {
                for sub in key.enum_keys().flatten() {
                    if depth == 0 && sub.eq_ignore_ascii_case("Classes") {
                        continue;
                    }
                    if let Ok(k) = key.open_subkey_with_flags(&sub, KEY_READ | KEY_WOW64_64KEY) {
                        stack.push((k, format!("{full}\\{sub}"), depth + 1));
                    }
                }
            }
        }
        let full = out.len() >= max;
        RegSearch {
            results: out,
            timed_out,
            full,
        }
    })
    .await
    .unwrap_or(RegSearch {
        results: vec![],
        timed_out: true,
        full: false,
    })
}
/// Moves several items to the Recycle Bin; one entry per path, empty when it worked.
#[tauri::command]
async fn move_many_to_trash(paths: Vec<String>) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .iter()
            .map(|p| {
                security::checked_path(p)
                    .and_then(|()| trash::delete(p).map_err(|e| e.to_string()))
                    .err()
                    .unwrap_or_default()
            })
            .collect()
    })
    .await
    .unwrap_or_default()
}

/// Exclusive process-local Cleaner batch; stale cancellation cannot affect a new batch.
#[tauri::command]
fn begin_scans() -> Result<u64, String> {
    junk_scan::begin().map_err(str::to_string)
}

#[tauri::command]
fn cancel_scans(scan_id: u64) -> bool {
    junk_scan::cancel(scan_id)
}

#[tauri::command]
fn finish_scans(scan_id: u64) -> bool {
    junk_scan::finish(scan_id)
}

/// Bounded ordinary immediate file leaves, with explicit scan completeness.
#[tauri::command]
async fn list_junk(root: String, max_ms: u64, scan_id: u64, max_entries: usize) -> junk_scan::Scan {
    let mut result = match junk_scan::claim(scan_id, max_entries) {
        Ok(claim) => {
            let failed_root = root.clone();
            tauri::async_runtime::spawn_blocking(move || claim.scan(root, max_ms))
                .await
                .unwrap_or_else(|_| {
                    junk_scan::Scan::new(
                        failed_root,
                        junk_scan::Status::Failed,
                        Some("workerFailed"),
                    )
                })
        }
        Err(reason) => junk_scan::Scan::new(
            root,
            if reason == "batchEntryBudget" {
                junk_scan::Status::Partial
            } else {
                junk_scan::Status::Failed
            },
            Some(reason),
        ),
    };
    result.scan_id = scan_id;
    result
}
/// Starts live installation tracking (administrator only).
#[tauri::command]
async fn track_start() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(tracker::start)
        .await
        .map_err(|error| error.to_string())?
}

/// Starts an installer as a child of Purgeon, so it and everything it starts are
/// tracked. .msi packages go through msiexec. Returns the process id.
#[tauri::command]
async fn track_launch(file: String) -> Result<u32, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let lower = file.to_lowercase();
        let mut cmd = if lower.ends_with(".msi") {
            let mut c = Command::new(windows_tools::command("msiexec.exe"));
            c.args(["/i", &file]);
            c
        } else if lower.ends_with(".bat") || lower.ends_with(".cmd") {
            let mut c = Command::new(windows_tools::command("cmd.exe"));
            c.args(["/c", &file]);
            c
        } else {
            Command::new(&file)
        };
        // The installer gets no share of Purgeon's console or output.
        let child = cmd
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| e.to_string())?;
        let pid = child.id();
        tracker::add_pid(pid, file);
        Ok(pid)
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Waits for a process to exit; false when it is still running after `timeout_ms`.
#[tauri::command]
async fn wait_process(pid: u32, timeout_ms: u32) -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut std::ffi::c_void;
        fn WaitForSingleObject(handle: *mut std::ffi::c_void, ms: u32) -> u32;
        fn CloseHandle(handle: *mut std::ffi::c_void) -> i32;
    }
    const SYNCHRONIZE: u32 = 0x0010_0000;
    tauri::async_runtime::spawn_blocking(move || unsafe {
        let h = OpenProcess(SYNCHRONIZE, 0, pid);
        if h.is_null() {
            return true; // already gone
        }
        let r = WaitForSingleObject(h, timeout_ms);
        CloseHandle(h);
        r == 0
    })
    .await
    .unwrap_or(false)
}

/// The processor each program file is built for, from its PE header: "x64", "x86", "arm64",
/// "arm", or "" when the file can't be read.
#[tauri::command]
async fn exe_arch(paths: Vec<String>) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || pe_worker::read(paths))
        .await
        .map_err(|_| pe_worker::FAILURE.to_string())?
}

#[cfg(test)]
#[test]
fn exe_arch_command_preserves_the_worker_result_order() {
    let executable = std::env::current_exe().unwrap();
    let path = executable.to_str().unwrap();
    let missing = executable.with_extension("nonexistent-fixture");
    assert_eq!(
        tauri::async_runtime::block_on(exe_arch(vec![
            missing.to_str().unwrap().to_owned(),
            path.to_owned()
        ]))
        .unwrap(),
        ["", "x64"]
    );
}

#[derive(Serialize)]
struct ProcessInfo {
    pid: u32,
    ppid: u32,
    name: String,
    session: u32,
}

/// Every running process (id, parent id, exe name, session), cheaply, for spotting installers
/// as they start.
#[tauri::command]
fn list_processes() -> Vec<ProcessInfo> {
    #[repr(C)]
    struct ProcessEntry32W {
        size: u32,
        usage: u32,
        pid: u32,
        heap: usize,
        module: u32,
        threads: u32,
        ppid: u32,
        priority: i32,
        flags: u32,
        exe: [u16; 260],
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> isize;
        fn Process32FirstW(snap: isize, entry: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(snap: isize, entry: *mut ProcessEntry32W) -> i32;
        fn ProcessIdToSessionId(pid: u32, session: *mut u32) -> i32;
        fn CloseHandle(handle: *mut std::ffi::c_void) -> i32;
    }
    const TH32CS_SNAPPROCESS: u32 = 2;
    let mut out = Vec::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == -1 {
            return out;
        }
        let mut e: ProcessEntry32W = std::mem::zeroed();
        e.size = std::mem::size_of::<ProcessEntry32W>() as u32;
        let mut ok = Process32FirstW(snap, &mut e);
        while ok != 0 {
            let len = e.exe.iter().position(|&c| c == 0).unwrap_or(e.exe.len());
            let mut session = u32::MAX;
            ProcessIdToSessionId(e.pid, &mut session);
            out.push(ProcessInfo {
                pid: e.pid,
                ppid: e.ppid,
                name: String::from_utf16_lossy(&e.exe[..len]),
                session,
            });
            ok = Process32NextW(snap, &mut e);
        }
        CloseHandle(snap as *mut std::ffi::c_void);
    }
    out
}

#[tauri::command]
fn track_running() -> bool {
    tracker::is_running()
}

#[tauri::command]
fn track_peek() -> Result<tracker::TrackProgress, String> {
    tracker::peek()
}

#[tauri::command]
async fn track_stop() -> Result<tracker::TrackResult, String> {
    tauri::async_runtime::spawn_blocking(tracker::stop)
        .await
        .map_err(|error| error.to_string())?
}

/// Takes a snapshot of files/folders and registry keys/values into a compressed file.
#[tauri::command]
async fn take_snapshot(
    out: String,
    name: String,
    file_roots: Vec<String>,
    file_depth: u32,
    reg_roots: Vec<snapshot::RegRoot>,
    excludes: Vec<String>,
) -> Result<snapshot::SnapshotStats, String> {
    tauri::async_runtime::spawn_blocking(move || {
        snapshot::take(&out, &name, &file_roots, file_depth, &reg_roots, &excludes)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Compares two snapshots: what was added, removed and changed from `before` to `after`.
#[tauri::command]
async fn compare_snapshots(
    before: String,
    after: String,
    limit: usize,
) -> Result<snapshot::Comparison, String> {
    tauri::async_runtime::spawn_blocking(move || snapshot::compare(&before, &after, limit))
        .await
        .map_err(|e| e.to_string())?
}

/// Asks an in-progress snapshot take or compare to stop at its next check.
#[tauri::command]
fn cancel_snapshot() {
    snapshot::request_cancel();
}

static ERASE_CANCELLED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[cfg(test)]
mod file_mutation_tests;

/// Asks an in-progress secure erase to stop; the file being erased is left
/// partially overwritten and is NOT deleted.
#[tauri::command]
fn cancel_erase() {
    ERASE_CANCELLED.store(true, std::sync::atomic::Ordering::SeqCst);
}

/// Securely erases one file: overwrites its full length once per entry in
/// `passes` ("zero" or "random"), flushing to disk after each pass, then
/// deletes it. Links are refused (erase the real file instead) and so is
/// anything that is not a plain file. Random bytes come from a small
/// xorshift generator seeded from the clock and process id — good enough to
/// overwrite with, and it keeps the crate free of a random-number dependency.
#[tauri::command]
async fn secure_erase_file(path: String, passes: Vec<String>) -> Result<(), String> {
    ERASE_CANCELLED.store(false, std::sync::atomic::Ordering::SeqCst);
    security::checked_path(&path)?;
    tauri::async_runtime::spawn_blocking(move || erase_file_inner(path, passes))
        .await
        .map_err(|e| e.to_string())?
}

fn erase_file_inner(path: String, passes: Vec<String>) -> Result<(), String> {
    erase_file_with_hooks(
        path,
        passes,
        || ERASE_CANCELLED.load(std::sync::atomic::Ordering::SeqCst),
        || {},
        || {},
    )
}

fn erase_file_with_hooks(
    path: String,
    passes: Vec<String>,
    cancelled: impl Fn() -> bool,
    before_open: impl FnOnce(),
    after_flush: impl FnOnce(),
) -> Result<(), String> {
    use std::io::{Seek, SeekFrom, Write};
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::AsRawHandle;
    if passes.is_empty()
        || passes.len() > 3
        || passes
            .iter()
            .any(|p| !["zero", "random"].contains(&p.as_str()))
    {
        return Err("Invalid erase pattern".into());
    }
    let md = std::fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
    if md.file_type().is_symlink() {
        return Err("Links are not erased — erase the real file instead".to_string());
    }
    if !md.is_file() {
        return Err("Not a file".to_string());
    }
    before_open();
    let _parent = atomic_file::pin_existing_parent(Path::new(&path))?;
    let mut seed = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0x9e37_79b9_7f4a_7c15)
        ^ (std::process::id() as u64) << 32
        ^ 0x2545_f491_4f6c_dd1d;
    let mut next_random = move || {
        seed ^= seed >> 12;
        seed ^= seed << 25;
        seed ^= seed >> 27;
        seed.wrapping_mul(0x2545_f491_4f6c_dd1d)
    };
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .access_mode(0x4001_0080)
        .share_mode(0)
        .custom_flags(0x0020_0000)
        .open(&path)
        .map_err(|e| e.to_string())?;
    #[repr(C)]
    struct FileInfo {
        attributes: u32,
        creation: [u32; 2],
        access: [u32; 2],
        write: [u32; 2],
        volume: u32,
        size_high: u32,
        size_low: u32,
        links: u32,
        index_high: u32,
        index_low: u32,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetFileInformationByHandle(handle: *mut std::ffi::c_void, info: *mut FileInfo) -> i32;
    }
    let mut info: FileInfo = unsafe { std::mem::zeroed() };
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    if info.links != 1 || info.attributes & 0x400 != 0 {
        return Err("Hardlinks and reparse points cannot be erased".into());
    }
    security::verify_handle_path(&file, &path)?;
    let len = file.metadata().map_err(|e| e.to_string())?.len();
    let mut buf = vec![0u8; 1 << 20];
    for pass in &passes {
        if cancelled() {
            return Err("cancelled".to_string());
        }
        file.seek(SeekFrom::Start(0)).map_err(|e| e.to_string())?;
        let mut written: u64 = 0;
        while written < len {
            if cancelled() {
                return Err("cancelled".to_string());
            }
            let n = ((len - written).min(buf.len() as u64)) as usize;
            if pass == "random" {
                for chunk in buf[..n].chunks_mut(8) {
                    let bytes = next_random().to_le_bytes();
                    chunk.copy_from_slice(&bytes[..chunk.len()]);
                }
            } else {
                buf[..n].fill(0);
            }
            file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            written += n as u64;
        }
        file.sync_all().map_err(|e| e.to_string())?;
    }
    after_flush();
    if cancelled() {
        return Err("cancelled".into());
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn SetFileInformationByHandle(
            handle: *mut std::ffi::c_void,
            class: u32,
            info: *const std::ffi::c_void,
            size: u32,
        ) -> i32;
    }
    let delete = 1u8;
    if unsafe {
        SetFileInformationByHandle(file.as_raw_handle(), 4, (&delete as *const u8).cast(), 1)
    } == 0
    {
        return Err(std::io::Error::last_os_error().to_string());
    }
    drop(file);
    Ok(())
}

/// All keys and values at or under `key` in a snapshot.
#[tauri::command]
async fn snapshot_subtree(path: String, key: String) -> Result<snapshot::Subtree, String> {
    tauri::async_runtime::spawn_blocking(move || snapshot::subtree(&path, &key))
        .await
        .map_err(|e| e.to_string())?
}

/// If the program sits in a PortableApps.com package layout, return the
/// package's `Data` folder: either the payload executable under
/// `App\<name>` with a `Data` folder at the package root, or the
/// package-root launcher copy with `App` and `Data` beside it. The
/// PortableApps installer replaces `App` on upgrade and preserves
/// `Data`, so package data belongs in `Data`, not beside the payload.
fn paf_data_root(exe_dir: &Path) -> Option<PathBuf> {
    if exe_dir.join("App").is_dir() && exe_dir.join("Data").is_dir() {
        return Some(exe_dir.join("Data"));
    }
    let app_dir = exe_dir.parent()?;
    if app_dir
        .file_name()?
        .to_string_lossy()
        .eq_ignore_ascii_case("App")
    {
        let root = app_dir.parent()?;
        if root.join("Data").is_dir() {
            return Some(root.join("Data"));
        }
    }
    None
}

/// Portable mode: when the program file's name contains "portable" (as the portable release's
/// does) or a file named "portable" sits next to it, all data is kept in a "Purgeon Data"
/// folder beside it instead of in the user's profile. Falls back to normal mode when that
/// folder cannot be created (a read-only location).
fn portable_dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let named = exe
        .file_stem()?
        .to_string_lossy()
        .to_lowercase()
        .contains("portable");
    if !named && !dir.join("portable").exists() {
        return None;
    }
    // In a PortableApps.com package the data belongs in the package's
    // Data folder: the installer replaces App on upgrade and preserves Data.
    if let Some(data_root) = paf_data_root(dir) {
        let data = data_root.join("Purgeon Data");
        if fs::create_dir_all(&data).is_ok() {
            return Some(data);
        }
    }
    // A portable copy from before the rename keeps using its "SweepUninstall Data" folder.
    let old = dir.join("SweepUninstall Data");
    let data = if old.is_dir() && !dir.join("Purgeon Data").exists() {
        old
    } else {
        dir.join("Purgeon Data")
    };
    fs::create_dir_all(&data).ok().map(|_| data)
}

/// CLI requests, including typos, run without a window and are validated before dispatch.
fn cli_args() -> Vec<String> {
    let args = broker::application_args();
    if launch_args::is_window_request(&args) {
        vec![]
    } else {
        args
    }
}

/// Reads one string value from HKEY_LOCAL_MACHINE; "" when missing or not a string.
/// Used for the basic PC specs shown in the status bar (processor name, Windows edition).
fn reg_string(key_path: &str, value_name: &str) -> String {
    #[link(name = "advapi32")]
    extern "system" {
        fn RegOpenKeyExW(
            key: isize,
            sub_key: *const u16,
            options: u32,
            sam_desired: u32,
            result: *mut isize,
        ) -> i32;
        fn RegQueryValueExW(
            key: *mut std::ffi::c_void,
            value_name: *const u16,
            reserved: *mut u32,
            value_type: *mut u32,
            data: *mut u8,
            data_len: *mut u32,
        ) -> i32;
        fn RegCloseKey(key: isize) -> i32;
    }
    const HKEY_LOCAL_MACHINE: isize = -2147483646; // 0x80000002 as a signed handle
    const KEY_READ: u32 = 0x20019;
    let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() };
    let key_wide = wide(key_path);
    let name_wide = wide(value_name);
    unsafe {
        let mut key: isize = 0;
        if RegOpenKeyExW(HKEY_LOCAL_MACHINE, key_wide.as_ptr(), 0, KEY_READ, &mut key) != 0 {
            return String::new();
        }
        let mut value_type: u32 = 0;
        let mut buffer = [0u8; 1024];
        let mut data_len = buffer.len() as u32;
        let status = RegQueryValueExW(
            key as *mut std::ffi::c_void,
            name_wide.as_ptr(),
            std::ptr::null_mut(),
            &mut value_type,
            buffer.as_mut_ptr(),
            &mut data_len,
        );
        RegCloseKey(key);
        // REG_SZ (1) or REG_EXPAND_SZ (2), with at least one UTF-16 code unit.
        if status != 0 || !matches!(value_type, 1 | 2) || data_len < 2 {
            return String::new();
        }
        let units: Vec<u16> = buffer[..data_len as usize]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| u16::from_le_bytes(*pair))
            .take_while(|&u| u != 0)
            .collect();
        String::from_utf16_lossy(&units)
    }
}

/// Total physical memory in bytes; 0 when it cannot be read.
fn total_ram_bytes() -> u64 {
    #[repr(C)]
    struct MemoryStatusEx {
        length: u32,
        memory_load: u32,
        total_phys: u64,
        avail_phys: u64,
        total_page_file: u64,
        avail_page_file: u64,
        total_virtual: u64,
        avail_virtual: u64,
        avail_extended_virtual: u64,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalMemoryStatusEx(status: *mut MemoryStatusEx) -> i32;
    }
    let mut status: MemoryStatusEx = unsafe { std::mem::zeroed() };
    status.length = std::mem::size_of::<MemoryStatusEx>() as u32;
    if unsafe { GlobalMemoryStatusEx(&mut status) } != 0 {
        status.total_phys
    } else {
        0
    }
}

#[derive(Serialize)]
struct SysInfo {
    pid: u32,
    env: std::collections::HashMap<String, String>,
    home: String,
    data_dir: String,
    exe: String,
    portable: bool,
    args: Vec<String>,
    /// All start-up arguments, for requests the window handles (--resume-queue, --who-owns, --uninstall-target).
    launch: Vec<String>,
    /// Friendly processor name from the registry, for the status bar's PC specs.
    cpu: String,
    /// Total physical memory in bytes, for the status bar's PC specs.
    ram_bytes: u64,
    /// Operating system name as Windows reports it, e.g. "Windows 11 Pro".
    os_name: String,
    /// Display version such as "24H2" ("" when absent).
    os_version: String,
    /// OS build number (0 when unreadable).
    os_build: u32,
    /// This build's own version (Cargo package version), for the update checker.
    version: String,
}

/// The current user's SID as a typed native value. Install monitoring used
/// to run the fixed PowerShell script
/// `[Security.Principal.WindowsIdentity]::GetCurrent().User.Value` for this;
/// the broker already resolves the same identity from the process token, so
/// the script call is replaced by this operation (no script text crosses IPC).
#[tauri::command]
fn current_user_sid() -> Result<String, String> {
    broker::current_sid()
}

#[tauri::command]
fn sys_info(app: tauri::AppHandle) -> SysInfo {
    let portable = portable_dir();
    let os_key = "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion";
    let os_build: u32 = reg_string(os_key, "CurrentBuildNumber")
        .parse()
        .unwrap_or(0);
    let mut os_name = reg_string(os_key, "ProductName");
    // The registry still says "Windows 10" on many Windows 11 machines; the build
    // number is the reliable tell (Windows 11 starts at build 22000).
    if os_build >= 22000 {
        os_name = os_name.replacen("Windows 10", "Windows 11", 1);
    }
    SysInfo {
        pid: std::process::id(),
        env: windows_tools::environment(),
        home: std::env::var("USERPROFILE").unwrap_or_default(),
        data_dir: portable
            .clone()
            .or_else(|| app.path().app_data_dir().ok())
            .map(|p| p.display().to_string())
            .unwrap_or_default(),
        exe: std::env::current_exe()
            .map(|p| p.display().to_string())
            .unwrap_or_default(),
        portable: portable.is_some(),
        args: cli_args(),
        launch: broker::application_args(),
        cpu: reg_string(
            "HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0",
            "ProcessorNameString",
        )
        .trim()
        .to_string(),
        ram_bytes: total_ram_bytes(),
        os_name,
        os_version: reg_string(os_key, "DisplayVersion"),
        os_build,
        version: env!("CARGO_PKG_VERSION").to_string(),
    }
}

#[tauri::command]
fn quit(app: tauri::AppHandle, code: Option<i32>) {
    app.exit(code.unwrap_or(0));
}

#[link(name = "kernel32")]
extern "system" {
    fn AttachConsole(process_id: u32) -> i32;
    fn GetStdHandle(which: u32) -> isize;
    fn SetStdHandle(which: u32, handle: isize) -> i32;
}

/// Connects to the console the program was started from, unless output is already redirected.
/// Error output is switched off: the browser engine logs harmless window-class messages there,
/// and command-line errors are printed to standard output instead.
fn attach_console() {
    const STD_OUTPUT_HANDLE: u32 = -11i32 as u32;
    const STD_ERROR_HANDLE: u32 = -12i32 as u32;
    const ATTACH_PARENT_PROCESS: u32 = u32::MAX;
    unsafe {
        let h = GetStdHandle(STD_OUTPUT_HANDLE);
        if h == 0 || h == -1 {
            AttachConsole(ATTACH_PARENT_PROCESS);
        }
        SetStdHandle(STD_ERROR_HANDLE, 0);
    }
}

/// Writes command-line output to the console (or to wherever output is redirected).
#[tauri::command]
fn cli_print(text: String) {
    let mut out = std::io::stdout();
    let _ = out.write_all(text.as_bytes());
    let _ = out.flush();
}

// ---- tray icon ----------------------------------------------------------------------------
// The close button asks whether to exit or keep running in the tray (where installer detection and
// new-startup-entry alerts keep working), unless a choice was remembered; View › Minimize
// to Tray hides the window there when it is minimized; View › Start Minimized to Tray starts it
// there. The tray icon shows while any of these is on. A left click on it shows the window again;
// a right click opens its menu.
// What the close button does: 0 ask (the page shows the question), 1 hide to the tray, 2 exit.
static CLOSE_MODE: AtomicU8 = AtomicU8::new(0);
// Set while the question is showing: a second close then exits, so a page that stopped
// responding can never keep the window from closing.
static CLOSE_ASKING: AtomicBool = AtomicBool::new(false);
// Set by the page once it has loaded and registered its close-question listener.
// While it is unset, a close is never intercepted: a page that failed to load must
// not be able to trap the window open.
static FRONTEND_READY: AtomicBool = AtomicBool::new(false);
static MINIMIZE_TO_TRAY: AtomicBool = AtomicBool::new(false);

fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        // Restore first, then show: showing a still-minimized window and then restoring it leaves
        // the page at the minimized size.
        if w.is_minimized().unwrap_or(false) {
            let _ = w.unminimize();
        }
        if !w.is_visible().unwrap_or(true) {
            let _ = w.show();
        }
        let _ = w.set_focus();
        refit(&w);
    }
}

// A window hidden while minimized comes back "restored" but still at Windows' minimized spot
// (160×28 at -32000,-32000), and every later restore returns there. Windows still remembers the
// real size in the window's placement, so put it back there.
// The window's last normal (not minimized or maximized) position and size, kept as it moves.
static LAST_NORMAL: std::sync::Mutex<Option<[i32; 4]>> = std::sync::Mutex::new(None);
// Whether the window is currently maximized (its normal rect stays in LAST_NORMAL).
static WINDOW_MAXIMIZED: AtomicBool = AtomicBool::new(false);

#[link(name = "user32")]
extern "system" {
    fn GetWindowRect(hwnd: isize, r: *mut [i32; 4]) -> i32;
    fn IsIconic(hwnd: isize) -> i32;
    fn IsZoomed(hwnd: isize) -> i32;
}

fn sane(r: &[i32; 4]) -> bool {
    r[0] > -30000 && r[1] > -30000 && r[2] - r[0] >= 300 && r[3] - r[1] >= 150
}

fn remember_normal(w: &tauri::WebviewWindow) {
    let Ok(hwnd) = w.hwnd() else { return };
    let hwnd = hwnd.0 as isize;
    let mut r = [0i32; 4];
    unsafe {
        if IsIconic(hwnd) != 0 || IsZoomed(hwnd) != 0 || GetWindowRect(hwnd, &mut r) == 0 {
            return;
        }
    }
    if sane(&r) {
        *LAST_NORMAL.lock().unwrap() = Some(r);
    }
}

fn refit(w: &tauri::WebviewWindow) {
    #[repr(C)]
    struct Placement {
        length: u32,
        flags: u32,
        show_cmd: u32,
        min_pos: [i32; 2],
        max_pos: [i32; 2],
        normal: [i32; 4],
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetWindowPlacement(hwnd: isize, p: *mut Placement) -> i32;
        fn SetWindowPlacement(hwnd: isize, p: *const Placement) -> i32;
    }
    const SW_SHOWNORMAL: u32 = 1;
    let Ok(hwnd) = w.hwnd() else { return };
    let hwnd = hwnd.0 as isize;
    unsafe {
        let mut rect = [0i32; 4];
        if IsIconic(hwnd) != 0 || GetWindowRect(hwnd, &mut rect) == 0 {
            return;
        }
        if sane(&rect) {
            return;
        }
        let mut p: Placement = std::mem::zeroed();
        p.length = std::mem::size_of::<Placement>() as u32;
        if GetWindowPlacement(hwnd, &mut p) == 0 {
            return;
        }
        // Windows' remembered size can be the minimized one too: then use the last size the
        // window had on screen, or a normal size.
        if !sane(&p.normal) {
            p.normal = LAST_NORMAL
                .lock()
                .unwrap()
                .unwrap_or([100, 100, 100 + 960, 100 + 720]);
        }
        p.flags = 0;
        p.show_cmd = SW_SHOWNORMAL;
        SetWindowPlacement(hwnd, &p);
    }
}

/// The page found itself smaller than its window (see refit).
#[tauri::command]
fn refit_window(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        refit(&w);
    }
}

/// Hides the window in the tray (the close question's "Minimize to Tray"); the tray icon shows
/// so there is a way back. Hidden windows have no taskbar button.
#[tauri::command]
fn hide_to_tray(app: tauri::AppHandle) {
    if let Some(t) = app.tray_by_id("main") {
        let _ = t.set_visible(true);
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
}

#[tauri::command]
fn set_tray(app: tauri::AppHandle, close: String, minimize: bool, visible: bool) {
    CLOSE_MODE.store(
        match close.as_str() {
            "tray" => 1,
            "exit" => 2,
            _ => 0,
        },
        Ordering::SeqCst,
    );
    let close = close == "tray";
    MINIMIZE_TO_TRAY.store(minimize, Ordering::SeqCst);
    let hidden = app
        .get_webview_window("main")
        .map(|w| !w.is_visible().unwrap_or(true))
        .unwrap_or(false);
    if let Some(t) = app.tray_by_id("main") {
        // Never hide the icon while the window is hidden: it is the only way back.
        let _ = t.set_visible(close || minimize || visible || hidden);
    }
}

/// The close question was answered (or dismissed): the next close asks again.
#[tauri::command]
fn close_answered() {
    CLOSE_ASKING.store(false, Ordering::SeqCst);
}

/// The page has loaded and is listening for the close question.
#[tauri::command]
fn frontend_ready() {
    FRONTEND_READY.store(true, Ordering::SeqCst);
}

/// Brings the window back (from the tray too), for questions that need an answer now.
#[tauri::command]
fn show_window(app: tauri::AppHandle) {
    show_main(&app);
}

#[tauri::command]
fn set_on_top(app: tauri::AppHandle, on: bool) -> Result<(), String> {
    let w = app.get_webview_window("main").ok_or("no window")?;
    w.set_always_on_top(on).map_err(|e| e.to_string())
}

// Whether to start hidden in the tray: "--tray" on the command line, or the startInTray setting
// (the settings file is read here, before the window would first show).
fn start_in_tray(app: &tauri::App) -> bool {
    if std::env::args().any(|a| a.eq_ignore_ascii_case("--tray")) {
        return true;
    }
    let dir = portable_dir().or_else(|| app.path().app_data_dir().ok());
    dir.and_then(|d| std::fs::read_to_string(d.join("settings.json")).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("startInTray").and_then(|b| b.as_bool()))
        .unwrap_or(false)
}

// The remembered close behaviour, read from the settings file before the page
// loads: the first close of a launch must already honour the choice the user
// remembered, without waiting for the page's own settings load to apply it.
fn init_close_mode(app: &tauri::App) {
    let dir = portable_dir().or_else(|| app.path().app_data_dir().ok());
    let value = dir
        .and_then(|d| fs::read_to_string(d.join("settings.json")).ok())
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok());
    let Some(v) = value else { return };
    let close = match v.get("closeAction").and_then(|c| c.as_str()) {
        Some("tray") => 1,
        Some("exit") => 2,
        _ if v.get("tray").and_then(|b| b.as_bool()) == Some(true) => 1,
        _ => 0,
    };
    CLOSE_MODE.store(close, Ordering::SeqCst);
    if let Some(m) = v.get("minimizeToTray").and_then(|b| b.as_bool()) {
        MINIMIZE_TO_TRAY.store(m, Ordering::SeqCst);
    }
}

// The last saved window geometry, so a launch reopens where the user left the
// window. The rect is the normal (not minimized or maximized) one, in physical
// pixels; `maximized` says to maximize again on top of it.
static LAST_SAVED_GEOMETRY: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

fn save_window_state(data: &std::path::Path) {
    let Some(r) = *LAST_NORMAL.lock().unwrap() else {
        return;
    };
    if !sane(&r) {
        return;
    }
    let text = serde_json::json!({
        "x": r[0],
        "y": r[1],
        "w": r[2] - r[0],
        "h": r[3] - r[1],
        "maximized": WINDOW_MAXIMIZED.load(Ordering::SeqCst),
    })
    .to_string();
    let mut saved = LAST_SAVED_GEOMETRY.lock().unwrap();
    if saved.as_deref() == Some(text.as_str()) {
        return;
    }
    let path = data.join("window-state.json");
    if atomic_file::write(&path.to_string_lossy(), text.as_bytes()).is_ok() {
        *saved = Some(text);
    }
}

fn track_window_state(w: &tauri::WebviewWindow, data: &std::path::Path) {
    if let Ok(hwnd) = w.hwnd() {
        let zoomed = unsafe { IsZoomed(hwnd.0 as isize) } != 0;
        WINDOW_MAXIMIZED.store(zoomed, Ordering::SeqCst);
    }
    save_window_state(data);
}

fn restore_window_state(window: &tauri::WebviewWindow, data: &std::path::Path) -> bool {
    let Ok(text) = fs::read_to_string(data.join("window-state.json")) else {
        return false;
    };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else {
        return false;
    };
    let (Some(x), Some(y), Some(w), Some(h)) = (
        v.get("x").and_then(|n| n.as_i64()),
        v.get("y").and_then(|n| n.as_i64()),
        v.get("w").and_then(|n| n.as_i64()),
        v.get("h").and_then(|n| n.as_i64()),
    ) else {
        return false;
    };
    let rect = [x as i32, y as i32, (x + w) as i32, (y + h) as i32];
    if !sane(&rect) {
        return false;
    }
    // The saved spot must still be on a connected screen.
    let Ok(monitors) = window.available_monitors() else {
        return false;
    };
    let visible = monitors.iter().any(|m| {
        let p = m.position();
        let size = m.size();
        rect[0] < p.x + size.width as i32
            && rect[2] > p.x
            && rect[1] < p.y + size.height as i32
            && rect[3] > p.y
    });
    if !visible {
        return false;
    }
    let _ = window.set_position(tauri::PhysicalPosition::new(rect[0], rect[1]));
    let _ = window.set_size(tauri::PhysicalSize::new(
        (rect[2] - rect[0]) as u32,
        (rect[3] - rect[1]) as u32,
    ));
    *LAST_NORMAL.lock().unwrap() = Some(rect);
    if v.get("maximized").and_then(|b| b.as_bool()) == Some(true) {
        WINDOW_MAXIMIZED.store(true, Ordering::SeqCst);
        let _ = window.maximize();
    }
    true
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    let open = MenuItem::with_id(app, "open", "Show Purgeon", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let monitor = MenuItem::with_id(
        app,
        "monitor",
        "Monitor an Installation...",
        true,
        None::<&str>,
    )?;
    let junk = MenuItem::with_id(app, "junk", "Cleaner", true, None::<&str>)?;
    let startup = MenuItem::with_id(app, "startup", "Startup && Services", true, None::<&str>)?;
    let updates = MenuItem::with_id(app, "updates", "Program Updates", true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Exit Purgeon", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &open, &sep1, &monitor, &junk, &startup, &updates, &sep2, &quit,
        ],
    )?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Purgeon\nLeft-click: show the window\nRight-click: menu")
        .menu(&menu)
        .show_menu_on_left_click(false);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    let icon = tray
        .on_menu_event(|app, e| match e.id().as_ref() {
            "quit" => app.exit(0),
            id => {
                show_main(app);
                let _ = app.emit("tray", id.to_string());
            }
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = e
            {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    icon.set_visible(false)?;
    Ok(())
}

/// Single-instance wake-up. The instance that holds the data-directory lock
/// also waits on a named auto-reset event (named for the data directory, so
/// an installed and a portable copy with different data roots stay separate
/// instances). A second instance that finds the lock held signals the event
/// and exits quietly; the holder's wait thread foregrounds its window,
/// including restoring it from the tray or a minimized state (show_main).
/// The signal is only trusted when the event already existed — created by
/// the running instance. A fresh event means the lock holder predates this
/// mechanism (or is not Purgeon), and the caller falls back to the message.
struct InstanceWake {
    handle: *mut std::ffi::c_void,
    existed: bool,
}

fn wake_event_name(data: &Path) -> String {
    use sha2::Digest;
    let digest = sha2::Sha256::digest(data.to_string_lossy().to_lowercase().as_bytes());
    let hex: String = digest.iter().take(16).map(|b| format!("{b:02x}")).collect();
    format!("Local\\Purgeon-Wake-{hex}")
}

fn create_wake_event(name: &str) -> Option<InstanceWake> {
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateEventW(
            attributes: *mut std::ffi::c_void,
            manual_reset: i32,
            initial_state: i32,
            name: *const u16,
        ) -> *mut std::ffi::c_void;
    }
    let wide: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
    let handle = unsafe { CreateEventW(std::ptr::null_mut(), 0, 0, wide.as_ptr()) };
    if handle.is_null() {
        return None;
    }
    // ERROR_ALREADY_EXISTS (183) is reported through the last-error value even
    // though the call succeeded and returned the existing event.
    let existed = std::io::Error::last_os_error().raw_os_error() == Some(183);
    Some(InstanceWake { handle, existed })
}

fn signal_wake_event(handle: *mut std::ffi::c_void) -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn SetEvent(handle: *mut std::ffi::c_void) -> i32;
    }
    unsafe { SetEvent(handle) != 0 }
}

fn wait_for_wake(handle: *mut std::ffi::c_void, app: tauri::AppHandle) {
    #[link(name = "kernel32")]
    extern "system" {
        fn WaitForSingleObject(handle: *mut std::ffi::c_void, milliseconds: u32) -> u32;
    }
    // Auto-reset: each signal wakes exactly one wait, which foregrounds the
    // window. A failed wait (handle closed/invalid) ends the thread; the
    // instance keeps running, just without wake-up.
    while unsafe { WaitForSingleObject(handle, u32::MAX) } == 0 {
        show_main(&app);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    pe_worker::qualification_entry();
    match recovery_worker::private_mode() {
        Ok(true) => return,
        Ok(false) => {}
        Err(error) => {
            eprintln!("Recovery worker failed: {error}");
            std::process::exit(2);
        }
    }
    match broker::private_mode() {
        Ok(true) => return,
        Ok(false) => {}
        Err(error) => {
            eprintln!("Purgeon private operation failed: {error}");
            std::process::exit(2);
        }
    }
    // Valid help never initializes Tauri, WebView, the data directory, backend,
    // or instance lock. All extra/invalid help arguments retain CLI validation.
    if launch_args::is_help_request(&broker::application_args()) {
        attach_console();
        match launch_args::help_text() {
            Ok(help) => cli_print(format!("\r\n{}", help.replace('\n', "\r\n"))),
            Err(error) => {
                cli_print(format!("\r\nError: {error}\r\n"));
                std::process::exit(1);
            }
        }
        return;
    }
    let cli = !cli_args().is_empty();
    if cli {
        attach_console();
    }
    tauri::Builder::default()
        .setup(move |app| {
            use std::os::windows::fs::OpenOptionsExt;
            let data = portable_dir().or_else(|| app.path().app_data_dir().ok()).ok_or("No application data directory")?;
            fs::create_dir_all(&data)?;
            let wake = create_wake_event(&wake_event_name(&data));
            let lock = match fs::OpenOptions::new().write(true).create(true).truncate(false).share_mode(0).open(data.join("instance.lock")) {
                Ok(lock) => {
                    if let Some(wake) = wake {
                        let handle = wake.handle as usize;
                        let app_handle = app.handle().clone();
                        std::thread::spawn(move || {
                            wait_for_wake(handle as *mut std::ffi::c_void, app_handle)
                        });
                    }
                    lock
                }
                Err(error) => {
                    // A running Purgeon created the wake event before taking
                    // the lock: signal it to foreground its window and leave
                    // quietly. Otherwise (older holder, or not Purgeon) keep
                    // the explanatory message below.
                    if !cli
                        && wake.as_ref().is_some_and(|w| w.existed && signal_wake_event(w.handle))
                    {
                        app.handle().exit(0);
                        return Ok(());
                    }
                    let message = format!("Purgeon is busy or its data directory is unavailable. Close the other instance and retry. No operation was started. ({error})");
                    if cli { println!("{message}"); } else {
                        #[link(name = "user32")]
                        extern "system" { fn MessageBoxW(window: *mut std::ffi::c_void, text: *const u16, title: *const u16, kind: u32) -> i32; }
                        let text: Vec<u16> = message.encode_utf16().chain(Some(0)).collect();
                        let title: Vec<u16> = "Purgeon".encode_utf16().chain(Some(0)).collect();
                        unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), 0x40); }
                    }
                    app.handle().exit(2);
                    return Ok(());
                }
            };
            let _ = DATA_LOCK.set(lock);
            init_close_mode(app);
            // The window is created here so that in portable mode the browser data goes in the
            // portable data folder too.
            let config = app
                .config()
                .app
                .windows
                .first()
                .cloned()
                .ok_or("no window configured")?;
            let mut builder = tauri::WebviewWindowBuilder::from_config(app, &config)?;
            if let Some(dir) = portable_dir() {
                builder = builder.data_directory(dir.join("WebView"));
            }
            let window = builder.build()?;
            if cli {
                return Ok(());
            }
            build_tray(app)?;
            let hide = window.clone();
            let event_data = data.clone();
            window.on_window_event(move |e| match e {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    track_window_state(&hide, &event_data);
                    match CLOSE_MODE.load(Ordering::SeqCst) {
                        0 if !FRONTEND_READY.load(Ordering::SeqCst) => {}
                        1 => {
                            api.prevent_close();
                            let _ = hide.hide();
                        }
                        0 if !CLOSE_ASKING.swap(true, Ordering::SeqCst) => {
                            api.prevent_close();
                            let _ = hide.emit("close-requested", ());
                        }
                        _ => {}
                    }
                }
                // Minimizing shows up as a resize; with Minimize to Tray the window then hides
                // so it leaves the taskbar, and the tray icon brings it back.
                // (Purgeon's own minimize button hides straight to the tray instead; this
                // covers Win+Down and the taskbar.) The hide waits until the minimize has finished:
                // hiding from inside its resize event leaves the page at the minimized size later.
                tauri::WindowEvent::Resized(_)
                    if MINIMIZE_TO_TRAY.load(Ordering::SeqCst)
                        && hide.is_minimized().unwrap_or(false) =>
                {
                    let w = hide.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_millis(150));
                        let _ = w.hide();
                    });
                }
                tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_) => {
                    remember_normal(&hide);
                    track_window_state(&hide, &event_data);
                }
                _ => {}
            });
            let in_tray = start_in_tray(app);
            // Reopen where the user left the window; only a first run (or a saved
            // spot that no longer exists) falls back to the default size below.
            if !restore_window_state(&window, &data) {
            // Size the window to the screen it opens on (in Windows' scaled units, so the
            // display scale setting is respected), then show it.
            if let Ok(Some(monitor)) = window.current_monitor() {
                let scale = monitor.scale_factor();
                let area = monitor.work_area();
                let (w, h) = (
                    area.size.width as f64 / scale,
                    area.size.height as f64 / scale,
                );
                let width = (w * 0.5).clamp(760.0, 1500.0).min(w * 0.95);
                let height = (h * 0.7).clamp(560.0, 1100.0).min(h * 0.92);
                let _ = window.set_size(tauri::LogicalSize::new(width, height));
                let _ = window.center();
            }
            }
            // Window events start after setup, so record the starting size here.
            remember_normal(&window);
            if in_tray {
                if let Some(t) = app.tray_by_id("main") {
                    let _ = t.set_visible(true);
                }
            } else {
                let _ = window.show();
            }
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            persistence_trace,
            acknowledge_security_software_removal,
            check_security_software_handoff,
            security_software_inventory,
            prepare_security_software_removal,
            launch_security_software_removal,
            cancel_security_software_removal,
            security_software_removal_status,
            task_inventory,
            task_recovery,
            task_owned_status,
            select_task_program,
            prepare_task_operation,
            execute_task_operation,
            driver_inventory,
            driver_retirement_advisor,
            prepare_driver_operation,
            execute_driver_operation,
            driver_recovery,
            boot_state,
            prepare_boot_operation,
            execute_boot_operation,
            query_operation,
            select_resource,
            prepare_operation,
            execute_operation,
            recover_operation,
            cancel_operation,
            prepare_process_operation,
            execute_process_operation,
            elevate_handoff,
            debloat_status,
            prepare_debloat_operation,
            prepare_debloat_recovery,
            execute_debloat_operation,
            registry_query,
            prepare_registry_write,
            execute_registry_write,
            prepare_registry_export,
            execute_registry_export,
            prepare_registry_import,
            execute_registry_import,
            prepare_service_config,
            execute_service_config,
            admin_check,
            secret_get,
            secret_keys,
            secret_set,
            copy_file_checked,
            run_ps,
            acquire_recovery_lease,
            release_recovery_lease,
            exec,
            run_command_line,
            launch,
            reserve_update_download,
            cancel_update_download,
            launch_verified_update,
            consume_update_exit_marker,
            read_dir,
            stat,
            exists,
            read_text,
            write_text,
            write_text_atomic,
            commit_staged_file,
            read_optional_text,
            list_restore_points,
            prepare_restore_removal,
            execute_restore_removal,
            make_dir,
            remove_path,
            move_to_trash,
            capture_transfer_replacement,
            validate_transfer_replacement,
            restore_transfer_replacement,
            observe_transfer_target,
            acquire_transfer_undo,
            reserve_transfer_restore,
            release_transfer_undo,
            pin_transfer_registry_export,
            import_transfer_registry_export,
            stage_transfer_undo,
            saved_transfer_undo_stage,
            transfer_original_at_target,
            move_many_to_trash,
            list_junk,
            walk,
            folder_size,
            take_snapshot,
            compare_snapshots,
            cancel_snapshot,
            secure_erase_file,
            cancel_erase,
            begin_scans,
            cancel_scans,
            finish_scans,
            snapshot_subtree,
            sys_info,
            current_user_sid,
            quit,
            cli_print,
            track_start,
            track_launch,
            track_running,
            track_peek,
            track_stop,
            wait_process,
            sha256_files,
            append_text,
            uninstall_key_times,
            set_tray,
            set_on_top,
            show_window,
            hide_to_tray,
            close_answered,
            frontend_ready,
            refit_window,
            list_processes,
            exe_arch,
            search_registry
        ])
        .run(tauri::generate_context!())
        .expect("error while running Purgeon");
}

#[cfg(test)]
mod paf_data_root_tests {
    use super::paf_data_root;
    use std::fs;
    use std::path::PathBuf;

    fn scratch(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("purgeon-paf-test-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn payload_layout_resolves_package_data() {
        let root = scratch("payload");
        let payload = root.join("App").join("Purgeon");
        fs::create_dir_all(&payload).unwrap();
        fs::create_dir_all(root.join("Data")).unwrap();
        assert_eq!(paf_data_root(&payload), Some(root.join("Data")));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn root_layout_resolves_package_data() {
        let root = scratch("root");
        fs::create_dir_all(root.join("App")).unwrap();
        fs::create_dir_all(root.join("Data")).unwrap();
        assert_eq!(paf_data_root(&root), Some(root.join("Data")));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn plain_folder_is_not_a_package() {
        let dir = scratch("plain");
        assert_eq!(paf_data_root(&dir), None);
        let nested = dir.join("App").join("Purgeon");
        fs::create_dir_all(&nested).unwrap();
        // An App folder alone, with no package Data folder, is not a package.
        assert_eq!(paf_data_root(&nested), None);
        let _ = fs::remove_dir_all(&dir);
    }
}
