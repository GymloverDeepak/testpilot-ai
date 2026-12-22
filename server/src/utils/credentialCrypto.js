// Encryption at rest for project login credentials: AES-256-GCM with a random
// 96-bit IV per value and the project id + field name as additional authenticated
// data, so a stored value cannot be decrypted for another project or field.
//
// Key: CREDENTIALS_ENCRYPTION_KEY (32 bytes, hex or base64). Outside production a
// random key is generated once into DATA_DIR/credentials.key (never committed: the
// data directory is git-ignored). In production the variable is required.
// Plaintext values and the key are never logged or returned by the API.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import env from '../config/env.js';
import ApiError from './ApiError.js';

const VERSION = 'v1';
let cachedKey = null;

function parseKey(raw) {
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
  const buf = Buffer.from(raw, 'base64');
  return buf.length === 32 ? buf : null;
}

const notConfigured = (detail) =>
  new ApiError(503, `Credential encryption is not configured on the server: ${detail}`, { code: 'CREDENTIALS_KEY_MISSING' });

function loadKey() {
  if (cachedKey) return cachedKey;
  if (env.credentialsEncryptionKey) {
    const key = parseKey(env.credentialsEncryptionKey);
    if (!key) throw notConfigured('CREDENTIALS_ENCRYPTION_KEY must be 32 bytes as 64 hex characters or base64.');
    cachedKey = key;
    return key;
  }
  if (env.nodeEnv === 'production') throw notConfigured('set CREDENTIALS_ENCRYPTION_KEY in the server environment.');

  const file = env.credentialsKeyFile;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    // 'wx' never overwrites an existing key (that would make stored credentials unreadable).
    fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw notConfigured('the local key file could not be created.');
  }
  const key = parseKey(fs.readFileSync(file, 'utf8').trim());
  if (!key) throw notConfigured(`${path.basename(file)} is not a valid key.`);
  cachedKey = key;
  return key;
}

/** Throws a 503 ApiError when no usable key is available. */
export function assertEncryptionAvailable() {
  loadKey();
}

const aadFor = (projectId, field) => Buffer.from(`testpilot:project:${projectId}:${field}`);

export function encryptSecret(plaintext, { projectId, field }) {
  const key = loadKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aadFor(projectId, field));
  const data = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')}`;
}

/** Decrypts a stored value; throws a plain Error (without the value) when it cannot be read. */
export function decryptSecret(stored, { projectId, field }) {
  const [version, payload] = String(stored || '').split(':');
  if (version !== VERSION || !payload) throw new Error('Stored credential has an unknown format.');
  const buf = Buffer.from(payload, 'base64');
  if (buf.length < 29) throw new Error('Stored credential is damaged.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', loadKey(), buf.subarray(0, 12));
  decipher.setAAD(aadFor(projectId, field));
  decipher.setAuthTag(buf.subarray(12, 28));
  try {
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Stored credential cannot be decrypted with the current encryption key.');
  }
}

/** Tests only: forget the cached key (e.g. after changing the key settings). */
export function resetKeyCacheForTests() {
  cachedKey = null;
}
