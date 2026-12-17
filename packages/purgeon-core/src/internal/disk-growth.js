// "What grew?" — compare two PurgeonDiskGrowth snapshot files and rank the
// folders by growth. Pure and read-only: this module parses text, checks it,
// and returns a report. It never touches the disk or deletes anything.
//
// The rules match PurgeonDiskGrowth's own compare command:
// - both files must be schema 2 snapshots from the same root folder;
// - an incomplete scan is never ranked — no report, only a plain error.

export const SNAPSHOT_TOOL = 'purgeondiskgrowth';
export const SNAPSHOT_SCHEMA = 2;

const nonNegativeInt = (value) => Number.isSafeInteger(value) && value >= 0;

const invalid = () => new Error('That file is not a PurgeonDiskGrowth snapshot. Pick a snapshot file made by PurgeonDiskGrowth.');

// Parse and validate one snapshot. Throws a plain Error the user can act on.
export function parseSnapshot(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw invalid();
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid();
  if (data.tool !== SNAPSHOT_TOOL) throw invalid();
  if (!Number.isSafeInteger(data.schema_version)) throw invalid();
  if (data.schema_version !== SNAPSHOT_SCHEMA) {
    throw new Error('This snapshot format cannot verify growth. Take two new scans of the folder.');
  }
  const folders = data.folders;
  const valid = typeof data.root === 'string' && data.root.length > 0
    && typeof data.created_at === 'string' && data.created_at.length > 0
    && nonNegativeInt(data.total_bytes) && nonNegativeInt(data.file_count) && nonNegativeInt(data.errors)
    && folders && typeof folders === 'object' && !Array.isArray(folders)
    && folders['.'] === data.total_bytes
    && Object.entries(folders).every(([name, size]) => name.length > 0 && nonNegativeInt(size));
  if (!valid) throw invalid();
  if (data.complete !== true || data.errors !== 0) {
    throw new Error('That scan is incomplete. Incomplete scans cannot be compared. Take a new scan and try again.');
  }
  return {
    root: data.root,
    createdAt: data.created_at,
    totalBytes: data.total_bytes,
    fileCount: data.file_count,
    folders,
  };
}

// Direct subfolders only, like the Python compare: a name with a path
// separator is a nested path, never a direct child. Schema 2 folder names
// always use "/". The "." entry is the root total, not a folder.
function immediateChildren(snapshot) {
  const children = Object.create(null);
  for (const [name, size] of Object.entries(snapshot.folders)) {
    if (name !== '.' && !name.includes('/')) children[name] = size;
  }
  return children;
}

// Compare an older and a newer snapshot of the same root. Returns a report
// whose rows are sorted by growth, biggest first. Throws on any rule above.
export function compareSnapshots(older, newer) {
  if (older.root !== newer.root) {
    throw new Error('Both snapshots must come from the same folder.');
  }
  const oldChildren = immediateChildren(older);
  const newChildren = immediateChildren(newer);
  const names = [...new Set([...Object.keys(oldChildren), ...Object.keys(newChildren)])];
  const rows = names.map((folder) => {
    const oldBytes = oldChildren[folder] ?? 0;
    const newBytes = newChildren[folder] ?? 0;
    const deltaBytes = newBytes - oldBytes;
    return {
      folder,
      oldBytes,
      newBytes,
      deltaBytes,
      // Percent is undefined when the folder started at zero bytes.
      percent: oldBytes > 0 ? (deltaBytes / oldBytes) * 100 : null,
    };
  });
  rows.sort((a, b) => b.deltaBytes - a.deltaBytes || a.folder.localeCompare(b.folder));
  const childSum = (children) => Object.values(children).reduce((n, size) => n + size, 0);
  return {
    root: older.root,
    oldCreatedAt: older.createdAt,
    newCreatedAt: newer.createdAt,
    totalOldBytes: older.totalBytes,
    totalNewBytes: newer.totalBytes,
    totalDeltaBytes: newer.totalBytes - older.totalBytes,
    // Bytes held by files directly in the root, not in any subfolder.
    rootFilesDeltaBytes: (newer.totalBytes - childSum(newChildren)) - (older.totalBytes - childSum(oldChildren)),
    rows,
  };
}

// Full operation on file text: parse both sides, then compare.
export function compareSnapshotTexts(oldText, newText) {
  return compareSnapshots(parseSnapshot(oldText), parseSnapshot(newText));
}
