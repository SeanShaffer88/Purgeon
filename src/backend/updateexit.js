// The installer writes a marker beside Purgeon's executable before replacing
// the program files. The native updater validates and consumes that marker.
import { sys } from './sys.js';
import * as log from './log.js';

export async function checkExitMarker() {
  const shouldExit = await sys.consumeUpdateExitMarker?.().catch(() => false);
  if (shouldExit !== true) return false;
  await log.flushNow().catch(() => { /* Best effort: exit path; a failed flush must not block quitting. */ });
  await sys.quit().catch(() => { /* Best effort: exit path. */ });
  return true;
}

let timer = null;
export function watchExitMarker() {
  if (timer) return;
  // The 2s cadence is deliberate, not an unexamined poll: the native side only
  // honors a marker for 120 seconds after the installer writes it, and the
  // app must exit inside that window even while it sits in the tray, so
  // neither a longer/backed-off interval nor visibility pausing is safe here.
  // There is no event source for the marker file to wait on instead.
  timer = setInterval(() => { checkExitMarker().catch(() => { /* Best effort: every step inside handles its own failure. */ }); }, 2000);
  checkExitMarker().catch(() => { /* Best effort: every step inside handles its own failure. */ });
}
