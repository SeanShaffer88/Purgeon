// Synthetic host only. Production never accepts legacy arrays as scan evidence.
let nextId = 0;
export function junkScanFixture(read) {
  let active = null;
  return {
    beginScans: async () => {
      if (active) throw new Error('scanBusy');
      active = { id: ++nextId, canceled: false };
      return active.id;
    },
    cancelScans: async id => {
      if (active?.id !== id) return false;
      active.canceled = true;
      return true;
    },
    finishScans: async id => {
      if (active?.id !== id) return false;
      active = null;
      return true;
    },
    listJunk: async (root, maxMs, scanId, maxEntries = 4096) => {
      const declined = (status, reason) => ({ schema: 1, root, scanId, status, reason, visited: 0, lookahead: false, entries: [] });
      if (active?.id !== scanId) return declined('failed', 'staleScan');
      if (active.canceled) return declined('canceled', 'canceled');
      const value = await read(root, maxMs, scanId, maxEntries);
      if (active?.id !== scanId || active.canceled) return declined('canceled', 'canceled');
      if (Array.isArray(value)) {
        if (value.length > maxEntries) return { schema: 1, root, scanId, status: 'partial', reason: 'entryBudget', visited: maxEntries, lookahead: true, entries: [] };
        return { schema: 1, root, scanId, status: 'complete', reason: null, visited: value.length, lookahead: false, entries: value.filter(e => e.dir === false) };
      }
      return { schema: 1, root, scanId, lookahead: false, ...value };
    },
  };
}
