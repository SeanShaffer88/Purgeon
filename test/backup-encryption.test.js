import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, pbkdf2Sync } from 'node:crypto';
import { __encryption } from '../src/backend/backups.js';

// The manifest KDF migration: backups written by older builds (PURGEON-ENC1,
// PBKDF2-HMAC-SHA256 at 100k, no stored count) must stay readable, and new
// backups must be written at the current 600k count with the count stored in
// the blob header (PURGEON-ENC2). Fixtures here are built with node:crypto
// only, so the format is proven independently of the implementation.

const PASSWORD = 'round-trip fixture password';
const PLAINTEXT = JSON.stringify({ id: 'fixture', entries: [{ kind: 'file', path: 'C:\\Fixture\\a.txt' }] });

function legacyEnc1(plaintext, password) {
  const salt = Buffer.alloc(16, 3);
  const iv = Buffer.alloc(12, 4);
  const cipher = createCipheriv('aes-256-gcm', pbkdf2Sync(password, salt, 100000, 32, 'sha256'), iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return 'PURGEON-ENC1:' + Buffer.concat([salt, iv, ct]).toString('base64');
}

test('a legacy ENC1 manifest encrypted at 100k iterations still decrypts', async () => {
  const fixture = legacyEnc1(PLAINTEXT, PASSWORD);
  assert.equal(__encryption.isEncrypted(fixture), true);
  assert.equal(await __encryption.decryptText(fixture, PASSWORD), PLAINTEXT);
  await assert.rejects(() => __encryption.decryptText(fixture, 'wrong password'));
});

test('new manifests are ENC2, store 600k in the header, and round-trip', async () => {
  const written = await __encryption.encryptText(PLAINTEXT, PASSWORD);
  assert.ok(written.startsWith('PURGEON-ENC2:'));
  const bytes = Buffer.from(written.slice('PURGEON-ENC2:'.length), 'base64');
  assert.equal(bytes.readUInt32BE(0), 600000);
  assert.equal(__encryption.KDF_ITERATIONS, 600000);
  assert.equal(__encryption.LEGACY_KDF_ITERATIONS, 100000);

  // Independent check: node:crypto alone, reading the stored count, opens it.
  const salt = bytes.subarray(4, 20);
  const iv = bytes.subarray(20, 32);
  const ct = bytes.subarray(32, bytes.length - 16);
  const tag = bytes.subarray(bytes.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', pbkdf2Sync(PASSWORD, salt, bytes.readUInt32BE(0), 32, 'sha256'), iv);
  decipher.setAuthTag(tag);
  assert.equal(Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8'), PLAINTEXT);

  // And the module reads its own new format back.
  assert.equal(await __encryption.decryptText(written, PASSWORD), PLAINTEXT);
});

test('an ENC2 header with an implausible iteration count is refused', async () => {
  const written = await __encryption.encryptText(PLAINTEXT, PASSWORD);
  const bytes = Buffer.from(written.slice('PURGEON-ENC2:'.length), 'base64');
  bytes.writeUInt32BE(0, 0);
  const tampered = 'PURGEON-ENC2:' + bytes.toString('base64');
  await assert.rejects(() => __encryption.decryptText(tampered, PASSWORD), /invalid key-derivation count/);
});
