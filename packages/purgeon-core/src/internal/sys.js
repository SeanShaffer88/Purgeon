import { assertAppAccess } from './ownership.js';
// The system layer the backend logic runs on. In the app it is the Rust core
// (src-tauri/src/lib.rs, see tauri-sys.js); the tests plug in a Node.js version.
//
// runPS(script, input) -> stdout            exec(file, args) -> { ok, code, stdout, stderr }
// runCommandLine(cmd) -> { ok, code }       launch(file, args)
// readDir(p) -> [{ name, dir, file, link }] stat(p) -> { size, dir, created, modified } | null
// exists(p) / readText(p) / writeText(p, s) / makeDir(p) / removePath(p) / trash(p)
// walk(roots, maxDirDepth, maxFileDepth) -> ['D<path>' | 'F<path>']
// folderSize(p, maxEntries, maxMs) -> { bytes, entries, truncated }
// beginScans() -> exclusive token; listJunk(root, maxMs, scanId, maxEntries) -> typed root result;
// cancelScans(scanId), finishScans(scanId) -> matching-token boolean.
// info: { env, home, dataDir, exe }
// acquireRecoveryLease() -> opaque token; releaseRecoveryLease(token).
// runPS(script, input, timeoutMs, recoveryToken) / exec(file, args, recoveryToken)
// explicitly scope recovery subprocesses; omit the token for ordinary reads.
// Registry, service and elevation work uses the typed operations
// (registryQuery, prepareRegistryWrite/executeRegistryWrite,
// prepareRegistryExport/executeRegistryExport, prepareRegistryImport/
// executeRegistryImport, prepareServiceConfig/executeServiceConfig,
// adminCheck); see registry.js for the shapes the core calls.
// Native derives the configured data root. Busy rejects before admission; no expiry.
export const sys = {};

let lowerEnv = {};

export function setSys(impl) {
  assertAppAccess();
  applyHost(impl);
}

export function applyHost(impl) {
  Object.assign(sys, impl);
  lowerEnv = Object.fromEntries(Object.entries(impl.info?.env || {}).map(([k, v]) => [k.toLowerCase(), v]));
}

// Windows environment variables are case-insensitive.
export const env = (name) => lowerEnv[name.toLowerCase()] || '';
export const homeDir = () => sys.info?.home || env('USERPROFILE');
