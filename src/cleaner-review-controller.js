// Unconnected Cleaner review-only UI controller. No production backend or native API.
import { REVIEW_LIMITS } from '../packages/purgeon-core/src/internal/cleaner-review-plan.js';
export const REVIEW_PAGE_SIZE = 20;
const freeze = Object.freeze;
const page = (rows, index) => {
  const pages = Math.max(1, Math.ceil(rows.length / REVIEW_PAGE_SIZE));
  const current = Math.max(0, Math.min(pages - 1, index));
  const start = current * REVIEW_PAGE_SIZE;
  return freeze({ index: current, pages, first: rows.length ? start + 1 : 0, last: Math.min(rows.length, start + REVIEW_PAGE_SIZE), total: rows.length, rows: freeze(rows.slice(start, start + REVIEW_PAGE_SIZE)) });
};
export function createCleanerReviewController({ store, scan, now = () => performance.now(), schedule = (fn, delay) => setTimeout(fn, delay), unschedule = clearTimeout }) {
  let owner = store, scope = scan;
  let phase = 'selection', chosen = new Set(), filter = '', candidateIndex = 0, reviewIndex = 0, seenPages = new Set(), review = null, receipt = null, timer = null, epoch = 0;
  let snapshot;
  const listeners = new Set();
  function discard() {
    epoch++;
    if (timer !== null) { unschedule(timer); timer = null; }
    owner.discardReview(); review = null; receipt = null; seenPages = new Set(); reviewIndex = 0;
  }
  function project() {
    const query = filter.trim().toLowerCase();
    const visibleIds = scope.rows.filter(row => !query || `${row.categoryId} ${row.path}`.toLowerCase().includes(query)).map(row => row.id);
    return owner.projectSelection({ scanId: scope.scanId, selectedIds: [...chosen], visibleIds });
  }
  function publish() {
    let selection;
    try { selection = project(); }
    catch { discard(); phase = 'invalidated'; chosen = new Set(); selection = { visibleRows: [], selectedRows: [], selectedCount: 0, selectedBytes: 0, hiddenSelectedCount: 0 }; }
    const candidatePage = page(selection.visibleRows, candidateIndex);
    const reviewedPage = page(review?.selectedRows || [], reviewIndex);
    candidateIndex = candidatePage.index; reviewIndex = reviewedPage.index;
    if (phase === 'ready') seenPages.add(reviewedPage.index);
    snapshot = freeze({ phase, filter, candidatePage, reviewPage: reviewedPage, selectedIds: freeze(selection.selectedRows.map(row => row.id)),
      selectedCount: selection.selectedCount, selectedBytes: selection.selectedBytes, hiddenSelectedCount: selection.hiddenSelectedCount,
      openedReviewPageCount: phase === 'ready' ? seenPages.size : 0,
      review, receipt, canPrepare: phase === 'selection' && selection.selectedCount > 0,
      canAcknowledge: phase === 'ready' && seenPages.size === reviewedPage.pages, reviewOnly: true });
    for (const listener of listeners) listener();
  }
  function selectionReset() { discard(); phase = 'selection'; chosen = new Set(); filter = ''; candidateIndex = 0; publish(); }
  function replaceScope(nextStore, nextScan) { discard(); owner = nextStore; scope = nextScan; selectionReset(); }
  function setFilter(value) {
    if (phase !== 'selection' || typeof value !== 'string') return;
    filter = value.slice(0, 256); candidateIndex = 0; publish();
  }
  function changeCandidatePage(index) {
    if (phase === 'selection' && Number.isInteger(index)) { candidateIndex = index; publish(); }
  }
  function toggle(id) {
    if (phase !== 'selection' || !snapshot.candidatePage.rows.some(row => row.id === id)) return;
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id); else if (next.size < REVIEW_LIMITS.selectedRows) next.add(id); else return;
    // Every actual selection edit invalidates any earlier or pending review.
    discard(); chosen = next; publish();
  }
  function clearSelection() { if (phase === 'selection') { discard(); chosen = new Set(); publish(); } }
  function returnToSelection() { discard(); phase = 'selection'; publish(); }
  function expire() { discard(); phase = 'expired'; publish(); }
  function currentTime() { const t = now(); return Number.isFinite(t) && t >= 0 ? t : Infinity; }
  function armExpiry(ticket) {
    const delay = review.expiresAt - currentTime();
    if (delay <= 0) { expire(); return; }
    timer = schedule(() => {
      if (epoch !== ticket || phase !== 'ready') return;
      timer = null;
      if (currentTime() >= review.expiresAt) expire(); else armExpiry(ticket);
    }, Math.ceil(delay));
  }
  async function prepare() {
    if (!snapshot.canPrepare) return;
    discard(); phase = 'preparing'; const ticket = epoch; publish();
    if (epoch !== ticket || phase !== 'preparing') return;
    try {
      const result = await owner.prepareReview({ scanId: scope.scanId, selectedIds: [...chosen] });
      if (epoch !== ticket || phase !== 'preparing') return;
      review = result;
      if (currentTime() >= result.expiresAt) { expire(); return; }
      phase = 'ready'; publish(); if (epoch === ticket && phase === 'ready') armExpiry(ticket);
    } catch { if (epoch === ticket && phase === 'preparing') { discard(); phase = 'failed'; publish(); } }
  }
  function changeReviewPage(index) {
    if (phase !== 'ready' || !Number.isInteger(index)) return;
    if (currentTime() >= review.expiresAt) { expire(); return; }
    reviewIndex = index; publish();
  }
  function acknowledge() {
    if (!snapshot.canAcknowledge) return;
    if (currentTime() >= review.expiresAt) { expire(); return; }
    const ticket = epoch;
    const rejected = () => { if (epoch === ticket) { discard(); phase = 'invalidated'; publish(); } };
    const accepted = result => {
      if (epoch !== ticket) return;
      if (result?.executionAuthorized !== false || result.reviewOnly !== true || result.status !== 'reviewed') { rejected(); return; }
      discard(); receipt = result; phase = 'acknowledged'; publish();
    };
    try {
      const result = owner.acknowledgeReview({ scanId: review.scanId, token: review.token, reviewDigest: review.reviewDigest });
      if (result && typeof result.then === 'function') {
        phase = 'acknowledging'; publish();
        return Promise.resolve(result).then(accepted, rejected);
      }
      accepted(result);
    } catch { rejected(); }
  }
  function cancel() { discard(); phase = 'cancelled'; chosen = new Set(); publish(); }
  function subscribe(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      // Last mounted view is gone. Reset rather than leave a pending token.
      // A React development remount may subscribe again with empty selection.
      if (!listeners.size) selectionReset();
    };
  }
  publish();
  return freeze({ getSnapshot: () => snapshot, subscribe, replaceScope, setFilter, changeCandidatePage, toggle, clearSelection, returnToSelection, prepare, changeReviewPage, acknowledge, cancel });
}
