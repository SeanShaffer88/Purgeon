// Typed native registry, service and elevation operations (Batch 1 of the
// typed-operations migration). These replace the reg.exe, sc.exe and
// net.exe call sites. The helpers keep the result shapes the call sites
// were written against: registry operations resolve to
// { ok, stdout, stderr } like the old reg helper, service operations to
// { ok, out } like execFile, and queryValues throws on a transport failure
// like runPSJson did. Operational failures never throw.
import { sys } from './sys.js';

const NOT_FOUND = 'ERROR: The system was unable to find the specified registry key or value.';
const message = (e) => (typeof e === 'string' ? e : e?.message || String(e));
const regShape = (r) => (r?.ok
  ? { ok: true, stdout: '', stderr: '' }
  : { ok: false, stdout: '', stderr: String(r?.error || 'Registry operation failed') });
const serviceShape = (r) => (r?.ok
  ? { ok: true, out: '' }
  : { ok: false, out: String(r?.error || 'Service operation failed') });

async function attempt(fn, shape) {
  try {
    return shape(await fn());
  } catch (e) {
    return shape({ ok: false, error: message(e) });
  }
}

async function runWrite(request, token) {
  return attempt(async () => {
    const plan = await sys.prepareRegistryWrite(request);
    return sys.executeRegistryWrite(plan.id, token);
  }, regShape);
}

// Existence of a key: { ok } is true only when the key is present, and a
// missing key reports the same not-found text reg.exe printed.
export async function queryKey(key) {
  try {
    const r = await sys.registryQuery({ key, names: null });
    return r?.exists
      ? { ok: true, stdout: '', stderr: '' }
      : { ok: false, stdout: '', stderr: NOT_FOUND };
  } catch (e) {
    return { ok: false, stdout: '', stderr: message(e) };
  }
}

// The values of a key as rows of { name, valueKind, data }, in the text
// forms the core records. With names, only those values, in request order,
// skipping any that are absent. A missing key resolves to null.
export async function queryValues(key, names) {
  const r = await sys.registryQuery({ key, names: names ?? [] });
  return r?.exists ? r.values : null;
}

const valueName = (name) => (name ? name : null);

export function setValue(key, name, valueType, data, { token } = {}) {
  return runWrite({ action: 'setValue', key, name: valueName(name), valueType, data: String(data) }, token);
}

export function deleteValue(key, name, { token } = {}) {
  return runWrite({ action: 'deleteValue', key, name: valueName(name) }, token);
}

export function deleteKey(key, { token } = {}) {
  return runWrite({ action: 'deleteKey', key }, token);
}

export function createKey(key, { token } = {}) {
  return runWrite({ action: 'createKey', key }, token);
}

export async function exportKey(key, file) {
  return attempt(async () => {
    const plan = await sys.prepareRegistryExport({ key, file });
    return sys.executeRegistryExport(plan.id);
  }, regShape);
}

export async function importKey(key, file, { token } = {}) {
  return attempt(async () => {
    const plan = await sys.prepareRegistryImport({ key, file });
    return sys.executeRegistryImport(plan.id, token);
  }, regShape);
}

export async function setServiceStartMode(name, mode, { token } = {}) {
  return attempt(async () => {
    const plan = await sys.prepareServiceConfig({ action: 'setStartMode', name, mode });
    return sys.executeServiceConfig(plan.id, token);
  }, serviceShape);
}

export async function deleteService(name, { token } = {}) {
  return attempt(async () => {
    const plan = await sys.prepareServiceConfig({ action: 'delete', name });
    return sys.executeServiceConfig(plan.id, token);
  }, serviceShape);
}

// True when the app runs elevated: the fact `net session` used to report.
export async function adminCheck() {
  try {
    return !!(await sys.adminCheck());
  } catch {
    return false;
  }
}
