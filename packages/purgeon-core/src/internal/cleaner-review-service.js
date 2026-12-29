// Private JS core review-only routes. Same WebView/process, not native authority.
import { createCleanerReviewStore } from './cleaner-review-plan.js';
const LIMIT = 128;
const scopeKeys = ['requestId', 'scanId', 'sessionId'];
const attemptKeys = [...scopeKeys, 'reviewRequestId'];
const id = value => typeof value === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(value);
const validScan = value => Number.isSafeInteger(value) && value > 0;
const invalid = () => { throw new Error('Cleaner review request is invalid or stale'); };
function exact(value, keys) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const d = Object.getOwnPropertyDescriptors(value);
  return Reflect.ownKeys(d).length === keys.length && keys.every(key => Object.hasOwn(d, key) && Object.hasOwn(d[key], 'value') && d[key].enumerable);
}
function readScope(value, keys) {
  if (!exact(value, keys) || !id(value.requestId) || !id(value.sessionId) || !validScan(value.scanId) || (keys.includes('reviewRequestId') && !id(value.reviewRequestId))) invalid();
  return { requestId: value.requestId, scanId: value.scanId, sessionId: value.sessionId };
}
async function sha(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
}
export function createCleanerReviewService({ capture, currentScope }) {
  let active = null;
  let highestScanId = 0, usedSessions = new Set();
  function close() { const previous = active; active = null; previous?.store?.invalidateScan(); }
  function scopeMatches(session, scope) {
    return session && session.requestId === scope.requestId && session.scanId === scope.scanId && session.sessionId === scope.sessionId;
  }
  function live(session) {
    return active === session && currentScope(session.requestId, session.scanId) && session.observation.isCurrent();
  }
  function requireCurrent(scope) {
    if (!scopeMatches(active, scope)) invalid();
    if (!live(active)) { close(); invalid(); }
    if (!active.store) invalid();
    return active;
  }
  async function inventory(request) {
    const scope = readScope(request, scopeKeys);
    if (!currentScope(scope.requestId, scope.scanId) || scope.scanId < highestScanId) invalid();
    if (scope.scanId > highestScanId) { highestScanId = scope.scanId; usedSessions = new Set(); }
    if (usedSessions.has(scope.sessionId) || usedSessions.size >= LIMIT) invalid();
    usedSessions.add(scope.sessionId); close();
    const observation = capture(scope.scanId);
    const session = { ...scope, observation, store: null, attempt: null, usedAttempts: new Set() };
    active = session;
    try {
      const policy = { ruleRevision: await sha(observation.ruleProjection), exclusionRevision: await sha(observation.exclusionProjection) };
      if (!live(session)) invalid();
      const store = createCleanerReviewStore({ policy });
      const issued = store.replaceScan({ scanId: scope.scanId, policy, candidates: observation.candidates });
      if (!live(session)) { store.invalidateScan(); invalid(); }
      session.store = store;
      return Object.freeze({ ...scope, ...issued });
    } catch (error) { if (active === session) close(); throw error; }
  }
  async function prepare(request) {
    const scope = readScope(request, [...attemptKeys, 'selectedIds']);
    const session = requireCurrent(scope);
    const reviewRequestId = request.reviewRequestId;
    if (session.usedAttempts.has(reviewRequestId) || session.usedAttempts.size >= LIMIT) invalid();
    session.usedAttempts.add(reviewRequestId); session.store.discardReview();
    const attempt = { reviewRequestId };
    session.attempt = attempt;
    try {
      const review = await session.store.prepareReview({ scanId: scope.scanId, selectedIds: request.selectedIds });
      if (!live(session) || session.attempt !== attempt) invalid();
      return Object.freeze({ ...scope, reviewRequestId, ...review });
    } catch (error) {
      if (active === session && !live(session)) close();
      else if (active === session && session.attempt === attempt) { session.attempt = null; session.store.discardReview(); }
      throw error;
    }
  }
  function discard(request) {
    const scope = readScope(request, attemptKeys);
    if (!scopeMatches(active, scope) || active.attempt?.reviewRequestId !== request.reviewRequestId) return false;
    active.attempt = null; active.store.discardReview(); return true;
  }
  function cancel(request) {
    const scope = readScope(request, scopeKeys);
    if (!scopeMatches(active, scope)) return false;
    close(); return true;
  }
  function acknowledge(request) {
    const scope = readScope(request, [...attemptKeys, 'token', 'reviewDigest']);
    const session = requireCurrent(scope);
    if (session.attempt?.reviewRequestId !== request.reviewRequestId) invalid();
    session.attempt = null;
    try {
      const result = session.store.acknowledgeReview({ scanId: scope.scanId, token: request.token, reviewDigest: request.reviewDigest });
      if (!live(session)) invalid();
      return Object.freeze({ ...scope, reviewRequestId: request.reviewRequestId, ...result });
    } finally { session.store.discardReview(); }
  }
  return Object.freeze({ inventory, prepare, discard, cancel, acknowledge, invalidate: close });
}
