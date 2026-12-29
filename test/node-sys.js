// A Node.js version of the system layer (src/backend/sys.js) so the backend logic can be
// tested, and scripted, outside the app. It mirrors the Rust core in src-tauri/src/lib.rs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { recoveryLeaseFixture } from './recovery-lease-fixture.js';
import { junkScanFixture } from './junk-scan-fixture.js';

// Like the Rust core, without a PSModulePath inherited from PowerShell 7.
const { PSModulePath, ...childEnv } = process.env;
const run = (file, args, input) =>
  new Promise((resolve) => {
    const child = execFile(file, args, { maxBuffer: 512 * 1024 * 1024, windowsHide: true, env: childEnv }, (err, stdout, stderr) =>
      resolve({ ok: !err, code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, stdout, stderr: stderr || (err && !stderr ? err.message : '') })
    );
    if (input !== undefined && input !== null) child.stdin.write(input);
    child.stdin.end();
  });

function folderSize(dir, maxEntries, maxMs) {
  const start = Date.now();
  let bytes = 0;
  let entries = 0;
  let truncated = false;
  const stack = [dir];
  while (stack.length) {
    if (entries > maxEntries || Date.now() - start > maxMs) {
      truncated = true;
      break;
    }
    let list = [];
    try {
      list = fs.readdirSync(stack.pop(), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of list) {
      entries++;
      const full = path.join(e.parentPath ?? e.path, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) bytes += fs.statSync(full, { throwIfNoEntry: false })?.size || 0;
    }
  }
  return { bytes, entries, truncated };
}

export function createNodeSys(dataDir = path.join(os.tmpdir(), 'purgeon-test-data')) {
  return {
    ...recoveryLeaseFixture(),
    ...junkScanFixture(listJunk),
    info: { env: { ...process.env }, home: os.homedir(), dataDir, exe: process.execPath },
    // Scheduler APIs are always fake here; tests must never enumerate/mutate
    // the host scheduler. Dedicated task tests supply explicit fixture behavior.
    reserveUpdateDownload: async () => { throw new Error('Native update reservation is not mocked'); },
    captureTransferReplacement: async () => { throw new Error('Native replacement capture is not mocked'); },
    observeTransferTarget: async () => { throw new Error('Native undo observation is not mocked'); },
    acquireTransferUndo: async () => { throw new Error('Native undo lease is not mocked'); },
    reserveTransferRestore: async () => { throw new Error('Native transfer reservation is not mocked'); },
    releaseTransferUndo: async () => { throw new Error('Native undo lease is not mocked'); },
    pinTransferRegistryExport: async () => { throw new Error('Native registry export pin is not mocked'); },
    importTransferRegistryExport: async () => { throw new Error('Native pinned registry import is not mocked'); },
    registryQuery: async () => { throw new Error('Native registry query is not mocked'); },
    prepareRegistryWrite: async () => { throw new Error('Native registry write is not mocked'); },
    executeRegistryWrite: async () => { throw new Error('Native registry write is not mocked'); },
    prepareRegistryExport: async () => { throw new Error('Native registry export is not mocked'); },
    executeRegistryExport: async () => { throw new Error('Native registry export is not mocked'); },
    prepareRegistryImport: async () => { throw new Error('Native registry import is not mocked'); },
    executeRegistryImport: async () => { throw new Error('Native registry import is not mocked'); },
    prepareServiceConfig: async () => { throw new Error('Native service config is not mocked'); },
    executeServiceConfig: async () => { throw new Error('Native service config is not mocked'); },
    adminCheck: async () => { throw new Error('Native admin check is not mocked'); },
    stageTransferUndo: async () => { throw new Error('Native undo staging is not mocked'); },
    savedTransferUndoStage: async () => { throw new Error('Native undo staging proof is not mocked'); },
    transferOriginalAtTarget: async () => { throw new Error('Native original identity is not mocked'); },
    validateTransferReplacement: async () => { throw new Error('Native replacement validation is not mocked'); },
    restoreTransferReplacement: async () => { throw new Error('Native exact replacement restore is not mocked'); },
    cancelUpdateDownload: async () => { throw new Error('Native update cancellation is not mocked'); },
    launchVerifiedUpdate: async () => { throw new Error('Native verified update launch is not mocked'); },
    taskInventory: async () => ({ rows: [], nextCursor: null }),
    taskOwnedStatus: async () => ({ registered: false, enabled: false, owned: true, nextRun: '', lastRun: '', lastResult: null }),
    selectTaskProgram: async () => null,
    prepareTask: async () => { throw new Error('Native scheduled-task fixture was not configured'); },
    executeTask: async () => { throw new Error('Native scheduled-task fixture was not configured'); },
    taskRecovery: async () => { throw new Error('Native task recovery fixture was not configured'); },
    async runPS(script, input) {
      const wrapped = `$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;${script}`;
      const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(wrapped, 'utf16le').toString('base64')], input ?? '');
      if (!r.ok) throw new Error(r.stderr || `PowerShell exited with ${r.code}`);
      return r.stdout;
    },
    exec: (file, args) => run(file, args),
    runCommandLine: (commandLine) =>
      new Promise((resolve) => {
        const child = spawn(commandLine, { shell: true, windowsHide: true });
        child.on('error', (e) => resolve({ ok: false, code: -1, stderr: e.message }));
        child.on('exit', (code) => resolve({ ok: code === 0, code, stderr: '' }));
      }),
    launch: async (file, args = []) => {
      spawn(file, args, { detached: true, stdio: 'ignore' }).unref();
    },
    readDir: async (p) => {
      try {
        return fs.readdirSync(p, { withFileTypes: true }).map((e) => ({ name: e.name, dir: e.isDirectory(), file: e.isFile(), link: e.isSymbolicLink() }));
      } catch {
        return [];
      }
    },
    stat: async (p) => {
      const s = fs.statSync(p, { throwIfNoEntry: false });
      return s ? { size: s.size, dir: s.isDirectory(), created: s.birthtimeMs, modified: s.mtimeMs } : null;
    },
    exists: async (p) => fs.existsSync(p),
    readText: async (p) => fs.readFileSync(p, 'utf8'),
    readOptionalText: async (p) => { try { return fs.readFileSync(p, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } },
    writeText: async (p, s) => {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, s);
    },
    // A faithful local stand-in for the native secure erase: overwrite the
    // file's full length per pass, then delete it. Links are refused.
    secureErase: async (p, passes) => {
      const st = fs.lstatSync(p);
      if (st.isSymbolicLink()) throw new Error('Links are not erased — erase the real file instead');
      if (!st.isFile()) throw new Error('Not a file');
      const len = st.size;
      const fd = fs.openSync(p, 'r+');
      try {
        for (const pass of passes) {
          const buf = Buffer.alloc(Math.min(len, 1 << 20));
          if (pass === 'random') for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
          let written = 0;
          while (written < len) {
            const n = Math.min(buf.length, len - written);
            fs.writeSync(fd, buf, 0, n, written);
            written += n;
          }
          fs.fsyncSync(fd);
        }
      } finally {
        fs.closeSync(fd);
      }
      fs.unlinkSync(p);
    },
    cancelErase: async () => {},
    writeTextAtomic: async (p, s) => {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      const tmp = `${p}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, s);
      // Mirror the native command: on Windows the rename can fail with
      // EPERM while another process holds the target open for a moment
      // (test files share one data folder), so retry briefly.
      let lastErr = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        try {
          fs.renameSync(tmp, p);
          return;
        } catch (e) {
          lastErr = e;
          if (attempt < 5) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40);
        }
      }
      throw lastErr;
    },
    makeDir: async (p) => {
      fs.mkdirSync(p, { recursive: true });
    },
    removePath: async (p) => fs.rmSync(p, { recursive: true, force: true }),
    // Tests never use the Recycle Bin; scripts that need it pass their own trashItem.
    trash: async () => {
      throw new Error('trash is not available outside the app');
    },
    walk: async (roots, maxDirDepth, maxFileDepth) => {
      const out = [];
      const go = (dir, depth) => {
        let list = [];
        try {
          list = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of list) {
          if (e.isSymbolicLink()) continue;
          const full = path.join(dir, e.name);
          if (e.isDirectory()) {
            out.push('D' + full);
            if (depth < maxDirDepth) go(full, depth + 1);
          } else if (e.isFile() && depth <= maxFileDepth) out.push('F' + full);
        }
      };
      for (const r of roots) go(r, 1);
      return out;
    },
    folderSize: async (p, maxEntries, maxMs) => folderSize(p, maxEntries, maxMs),
    sha256Files: async (paths) => paths.map((p) => { try { return createHash('sha256').update(fs.readFileSync(p)).digest('hex'); } catch { return ''; } }),
    appendText: async (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.appendFileSync(p, s); },
    quit: async () => {},
  };
}

// Read only direct regular leaves in the synthetic test filesystem.
function listJunk(root) {
  const failed = (status, reason, visited = 0) => ({ status, reason, visited, entries: [] });
  let rows;
  try {
    if (fs.lstatSync(root).isSymbolicLink()) return failed('failed', 'reparseRoot');
    rows = fs.readdirSync(root, { withFileTypes: true });
  } catch (e) {
    return failed(e.code === 'ENOENT' ? 'missing' : 'failed', e.code === 'ENOENT' ? 'missingRoot' : 'rootReadFailed');
  }
  if (rows.length > 4096) return failed('partial', 'entryBudget', 4096);
  const entries = [];
  for (const row of rows) {
    const full = path.join(root, row.name);
    try {
      const meta = fs.lstatSync(full);
      if (meta.isSymbolicLink()) return failed('partial', 'reparseEntry', rows.length);
      if (meta.isDirectory()) continue;
      if (!meta.isFile()) return failed('partial', 'unsupportedEntry', rows.length);
      entries.push({ path: full, dir: false, bytes: meta.size, newest: Math.trunc(meta.mtimeMs) });
    } catch { return failed('partial', 'metadataFailed', rows.length); }
  }
  return { status: 'complete', reason: null, visited: rows.length, entries };
}