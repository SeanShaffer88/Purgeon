// In-memory registry stand-in. It never forwards a command to Windows.
// `exec` keeps the old reg.exe form for seeding; `sys` carries the typed
// native operations (registry_query, registry_write, registry_export,
// registry_import, service_config, admin_check) over the same store, in
// the core's text forms for values.
import fs from 'node:fs';

const NOT_FOUND = 'ERROR: The system was unable to find the specified registry key or value.';
const KIND_OF_TYPE = { REG_SZ: 'String', REG_EXPAND_SZ: 'ExpandString', REG_BINARY: 'Binary', REG_DWORD: 'DWord', REG_MULTI_SZ: 'MultiString', REG_QWORD: 'QWord' };
const TYPE_OF_KIND = { String: 'REG_SZ', ExpandString: 'REG_EXPAND_SZ', Binary: 'REG_BINARY', DWord: 'REG_DWORD', MultiString: 'REG_MULTI_SZ', QWord: 'REG_QWORD' };

export function registryFixture() {
  const keys = new Map();
  const types = new Map();
  const services = new Map();
  const calls = [];
  const plans = new Map();
  let planSeq = 0;
  const canonical = (key) => String(key).replace(/^HKCU(?=\\)/i, 'HKEY_CURRENT_USER').replace(/^HKLM(?=\\)/i, 'HKEY_LOCAL_MACHINE').toLowerCase();
  const kindOf = (k, name) => types.get(k)?.get(name) || 'String';
  const setValue = (k, name, valueType, data) => {
    if (!keys.has(k)) keys.set(k, new Map());
    if (!types.has(k)) types.set(k, new Map());
    keys.get(k).set(name, String(data));
    types.get(k).set(name, KIND_OF_TYPE[valueType] || 'String');
  };
  const exec = async (file, args) => {
    calls.push([file, args]);
    if (file !== 'reg.exe') throw new Error(`Unexpected test command: ${file}`);
    const [operation, target] = args;
    const key = canonical(target);
    const value = args.includes('/v') ? args[args.indexOf('/v') + 1] : '';
    let ok = true;
    if (operation === 'add') {
      const type = args.includes('/t') ? args[args.indexOf('/t') + 1] : 'REG_SZ';
      setValue(key, value, type, args.includes('/d') ? args[args.indexOf('/d') + 1] : '');
    } else if (operation === 'query') ok = keys.has(key) && (!args.includes('/v') || keys.get(key).has(value));
    else if (operation === 'delete') {
      if (args.includes('/v') || args.includes('/ve')) ok = !!keys.get(key)?.delete(value);
      else ok = keys.delete(key);
    } else if (operation === 'export') {
      ok = keys.has(key);
      if (ok) fs.writeFileSync(args[2], exportText(target));
    } else if (operation === 'import') {
      importText(fs.readFileSync(target, 'utf8'));
    } else throw new Error(`Unexpected test registry operation: ${operation}`);
    return { ok, stdout: ok ? 'fixture result' : '', stderr: ok ? '' : 'Unable to find the specified registry key or value', code: ok ? 0 : 1 };
  };
  const query = async (...args) => { const result = await exec('reg.exe', args); return result.ok ? result.stdout : null; };

  // ---- the .reg text form, as the native exporter writes it ----
  const escape = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const utf16 = (s) => [...Buffer.from(s, 'utf16le')].map((b) => b.toString(16).padStart(2, '0')).join(',');
  const hexList = (hex) => (hex.match(/../g) || []).join(',');
  function rhs(kind, data) {
    if (kind === 'String') return `"${escape(data)}"`;
    if (kind === 'DWord') return `dword:${(Number(data) >>> 0).toString(16).padStart(8, '0')}`;
    if (kind === 'Binary') return `hex:${hexList(data)}`;
    if (kind === 'ExpandString') return `hex(2):${utf16(`${data}\0`)}`;
    if (kind === 'MultiString') return `hex(7):${utf16(`${data.split('\\0').join('\0')}\0\0`)}`;
    if (kind === 'QWord') { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(data) & 0xffffffffffffffffn); return `hex(b):${[...b].map((x) => x.toString(16).padStart(2, '0')).join(',')}`; }
    return `"${escape(data)}"`;
  }
  function exportText(rootDisplay) {
    const root = canonical(rootDisplay);
    const sections = [...keys.keys()].filter((k) => k === root || k.startsWith(`${root}\\`)).sort();
    let out = 'Windows Registry Editor Version 5.00\r\n\r\n';
    for (const k of sections) {
      const display = rootDisplay + k.slice(root.length);
      out += `[${display}]\r\n`;
      for (const [name, data] of keys.get(k)) out += name === '' ? `@=${rhs(kindOf(k, name), data)}\r\n` : `"${escape(name)}"=${rhs(kindOf(k, name), data)}\r\n`;
      out += '\r\n';
    }
    return out;
  }
  function parseRhs(text) {
    if (text.startsWith('"')) return { kind: 'String', data: text.slice(1, -1).replace(/\\(.)/g, '$1') };
    if (text.startsWith('dword:')) return { kind: 'DWord', data: String(parseInt(text.slice(6), 16) | 0) };
    const hex = text.match(/^hex(?:\(([0-9a-f]+)\))?:(.*)$/i);
    if (hex) {
      const bytes = Buffer.from(hex[2].replace(/,/g, ''), 'hex');
      const tag = (hex[1] || '').toLowerCase();
      if (tag === '2') return { kind: 'ExpandString', data: bytes.toString('utf16le').replace(/\0+$/, '') };
      if (tag === '7') return { kind: 'MultiString', data: bytes.toString('utf16le').replace(/\0+$/, '').split('\0').join('\\0') };
      if (tag === 'b') return { kind: 'QWord', data: String(bytes.readBigInt64LE(0)) };
      return { kind: 'Binary', data: bytes.toString('hex') };
    }
    throw new Error(`Unsupported fixture registry data: ${text}`);
  }
  function importText(text) {
    let current = null;
    for (const line of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const section = line.match(/^\[([^\]]+)\]$/);
      if (section) { current = canonical(section[1]); if (!keys.has(current)) keys.set(current, new Map()); continue; }
      const value = line.match(/^("[^"]*"|@)=(.*)$/);
      if (value && current) {
        const name = value[1] === '@' ? '' : value[1].slice(1, -1).replace(/\\(.)/g, '$1');
        if (value[2] === '-') { keys.get(current)?.delete(name); continue; }
        const { kind, data } = parseRhs(value[2]);
        setValue(current, name, TYPE_OF_KIND[kind], data);
      }
    }
  }

  // ---- the typed operations ----
  const newPlan = (body) => { const id = `fixture-plan-${++planSeq}`; plans.set(id, body); return { id, summary: 'fixture plan', prior: null }; };
  const takePlan = (id) => { const body = plans.get(id); plans.delete(id); return body; };
  const sys = {
    registryQuery: async ({ key, names }) => {
      const k = canonical(key);
      if (!keys.has(k)) return { exists: false, values: [] };
      if (names === null || names === undefined) return { exists: true, values: [] };
      const wanted = names.length ? names : [...keys.get(k).keys()];
      return { exists: true, values: wanted.filter((n) => keys.get(k).has(n)).map((n) => ({ name: n, valueKind: kindOf(k, n), data: keys.get(k).get(n) })) };
    },
    prepareRegistryWrite: async (request) => newPlan({ write: request }),
    executeRegistryWrite: async (planId) => {
      const { write: request } = takePlan(planId) || {};
      if (!request) return { ok: false, error: 'Registry plan is missing or used' };
      const k = canonical(request.key);
      if (request.action === 'setValue') { setValue(k, request.name ?? '', request.valueType, request.data); return { ok: true, error: null }; }
      if (request.action === 'deleteValue') {
        if (!keys.get(k)?.delete(request.name ?? '')) return { ok: false, error: NOT_FOUND };
        return { ok: true, error: null };
      }
      if (request.action === 'deleteKey') {
        let removed = false;
        for (const existing of [...keys.keys()]) if (existing === k || existing.startsWith(`${k}\\`)) { keys.delete(existing); types.delete(existing); removed = true; }
        return removed ? { ok: true, error: null } : { ok: false, error: NOT_FOUND };
      }
      if (request.action === 'createKey') { if (!keys.has(k)) keys.set(k, new Map()); return { ok: true, error: null }; }
      return { ok: false, error: `Unexpected fixture action ${request.action}` };
    },
    prepareRegistryExport: async (request) => newPlan({ export: request }),
    executeRegistryExport: async (planId) => {
      const { export: request } = takePlan(planId) || {};
      if (!request) return { ok: false, error: 'Registry plan is missing or used' };
      if (!keys.has(canonical(request.key))) return { ok: false, error: NOT_FOUND };
      fs.writeFileSync(request.file, exportText(request.key));
      return { ok: true, error: null };
    },
    prepareRegistryImport: async (request) => newPlan({ import: request }),
    executeRegistryImport: async (planId) => {
      const { import: request } = takePlan(planId) || {};
      if (!request) return { ok: false, error: 'Registry plan is missing or used' };
      importText(fs.readFileSync(request.file, 'utf8'));
      return { ok: true, error: null };
    },
    prepareServiceConfig: async (request) => newPlan({ service: request }),
    executeServiceConfig: async (planId) => {
      const { service: request } = takePlan(planId) || {};
      if (!request) return { ok: false, error: 'Registry plan is missing or used' };
      if (!services.has(request.name)) return { ok: false, error: 'The specified service does not exist as an installed service. (os error 1060)' };
      if (request.action === 'delete') services.delete(request.name);
      else services.set(request.name, request.mode);
      return { ok: true, error: null };
    },
    adminCheck: async () => false,
  };
  return { exec, query, keys, canonical, calls, sys, services };
}
