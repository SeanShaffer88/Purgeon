// Offline source fixture builder. Run only after browser/build admission.
// Uses the existing exact lock-matched dependency installation and a new output
// directory; does not touch the application's dist/, runtime or user data.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, realpathSync, lstatSync } from 'node:fs';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const args = process.argv.slice(2);
if (args.length !== 2 || !args.every(isAbsolute)) throw new Error('Usage: node build-fixture.mjs <existing lock-matched repo> <new scratch folder>');
const depRoot = realpathSync(args[0]), output = resolve(args[1]);
if (existsSync(output) || !lstatSync(dirname(output)).isDirectory() || realpathSync(dirname(output)).toLowerCase() !== dirname(output).toLowerCase()) throw new Error('Output must be an absent new ordinary scratch folder');
const hash = value => createHash('sha256').update(value).digest('hex');
const lockSha = hash(readFileSync(join(repo, 'package-lock.json')));
if (lockSha !== hash(readFileSync(join(depRoot, 'package-lock.json')))) throw new Error('Existing dependency lock differs from fixture checkout');
const require = createRequire(join(depRoot, 'package.json'));
const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href);
const allowed = new Set(['react', 'react/jsx-runtime', 'react-dom/client']);
const bundle = await rolldown({ input: join(here, 'fixture.jsx'), transform: { jsx: 'react-jsx', define: { 'process.env.NODE_ENV': "'production'" } }, platform: 'browser', plugins: [{
  name: 'reviewed-browser-fixture-dependencies',
  resolveId(id, importer) {
    // Only the fixture's explicit React imports from repo source use the approved
    // dependency root. No Tauri/native packages or Node APIs may enter bundle.
    if (id.startsWith('node:') || id.startsWith('@tauri-apps/')) throw new Error('Forbidden fixture dependency: ' + id);
    if (allowed.has(id) && importer && !relative(repo, importer).startsWith('..') && !isAbsolute(relative(repo, importer))) return require.resolve(id);
    return null;
  },
}] });
try {
  const result = await bundle.generate({ format: 'es', entryFileNames: 'fixture.js', chunkFileNames: 'chunk-[hash].js' });
  mkdirSync(output);
  const files = new Map([['index.html', readFileSync(join(here, 'index.html'))], ['styles.css', readFileSync(join(repo, 'src/styles.css'))]]);
  for (const entry of result.output) {
    if (!/^(?:fixture|chunk-[a-zA-Z0-9_-]+)\.js$/.test(entry.fileName) || entry.type !== 'chunk' || files.has(entry.fileName)) throw new Error('Unexpected fixture output');
    files.set(entry.fileName, Buffer.from(entry.code));
  }
  if (!files.has('fixture.js')) throw new Error('Missing fixture entry');
  for (const [name, bytes] of files) writeFileSync(join(output, name), bytes, { flag: 'wx' });
  const ledger = { lockSha256: lockSha, files: [...files].map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: hash(bytes) })) };
  writeFileSync(join(output, 'fixture-ledger.json'), JSON.stringify(ledger, null, 2) + '\n', { flag: 'wx' });
} finally { await bundle.close(); }
