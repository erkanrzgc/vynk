const { test } = require('node:test');
const assert = require('node:assert/strict');

const { CryptoEngine } = require('../crypto.js');

const engine = new CryptoEngine();
const PASSWORD = 'dogru-ana-sifre-123';
const ITEMS = [
  {
    id: '1',
    type: 'login',
    title: 'GitHub',
    username: 'user@example.com',
    password: 'S3cr3t!Value',
    totp: 'JBSWY3DPEHPK3PXP',
    recoveryCodes: [{ code: 'ABCDE-FGHIJ', usedAt: null }]
  },
  {
    id: '2',
    type: 'ssh',
    title: 'Kadran Exec Vault',
    ageSecretKey: 'AGE-SECRET-KEY-18888888888888888888888888888888888888888888888888888GFAJYY'
  },
  {
    id: '3',
    type: 'env',
    title: 'Kadran Prod Env',
    envVars: [{ key: 'PING_TOKEN', value: 'f9a8b7c6d5e4' }]
  }
];
const FRIENDLY_ERROR = /Kasayı açamadık/;

function tamper(encryptedObj) {
  const bytes = engine.base64ToBuf(encryptedObj.ciphertext);
  bytes[0] ^= 0xff;
  return { ...encryptedObj, ciphertext: engine.bufToBase64(bytes) };
}

// Builds a payload exactly like the pre-hardening code did (v2 without kdf field, 250k iterations).
async function buildLegacyV2Payload(password, items) {
  const salt = engine.getRandomBytes(16);
  const kek = await engine.deriveKEK(password, salt, 250000);
  const rawVaultKey = engine.getRandomBytes(32);
  const vaultKey = await crypto.subtle.importKey('raw', rawVaultKey, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  return {
    version: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
    salt: engine.bufToBase64(salt),
    encryptedVaultKey: await engine.encryptBinary(rawVaultKey, kek),
    auth: await engine.encrypt('AEGIS_VAULT_AUTHENTICATED_V2', vaultKey),
    data: await engine.encrypt(JSON.stringify(items), vaultKey)
  };
}

// Builds a v1 payload: the password-derived key encrypts records directly.
async function buildLegacyV1Payload(password, items) {
  const salt = engine.getRandomBytes(16);
  const key = await engine.deriveKEK(password, salt, 250000);
  return {
    version: 1,
    createdAt: '2025-06-01T00:00:00.000Z',
    salt: engine.bufToBase64(salt),
    auth: await engine.encrypt('AEGIS_VAULT_AUTHENTICATED_V1', key),
    data: await engine.encrypt(JSON.stringify(items), key)
  };
}

test('createVault produces a v2 payload with a 600k PBKDF2 kdf record', async () => {
  const { payload } = await engine.createVault(PASSWORD, ITEMS);
  assert.equal(payload.version, 2);
  assert.deepEqual(payload.kdf, { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000 });
  assert.ok(payload.encryptedVaultKey.iv && payload.encryptedVaultKey.ciphertext);
});

test('payload contains no plaintext item data', async () => {
  const { payload } = await engine.createVault(PASSWORD, ITEMS);
  const serialized = JSON.stringify(payload);
  for (const value of [
    'GitHub', 'user@example.com', 'S3cr3t!Value', 'JBSWY3DPEHPK3PXP',
    'ABCDE-FGHIJ', 'AGE-SECRET-KEY-1', 'PING_TOKEN', 'f9a8b7c6d5e4'
  ]) {
    assert.ok(!serialized.includes(value), `payload leaks ${value}`);
  }
});

test('correct master password unlocks the vault', async () => {
  const { payload } = await engine.createVault(PASSWORD, ITEMS);
  const result = await engine.unlockVault(payload, PASSWORD);
  assert.deepEqual(result.items, ITEMS);
  assert.equal(result.needsUpgrade, false);
});

test('wrong master password does not unlock and shows a friendly error', async () => {
  const { payload } = await engine.createVault(PASSWORD, ITEMS);
  await assert.rejects(engine.unlockVault(payload, 'yanlis-sifre'), FRIENDLY_ERROR);
});

test('tampered encrypted data or vault key cannot be opened', async () => {
  const { payload } = await engine.createVault(PASSWORD, ITEMS);
  await assert.rejects(engine.unlockVault({ ...payload, data: tamper(payload.data) }, PASSWORD), FRIENDLY_ERROR);
  await assert.rejects(
    engine.unlockVault({ ...payload, encryptedVaultKey: tamper(payload.encryptedVaultKey) }, PASSWORD),
    FRIENDLY_ERROR
  );
  await assert.rejects(engine.unlockVault({ ...payload, auth: tamper(payload.auth) }, PASSWORD), FRIENDLY_ERROR);
});

test('session vault key is not extractable', async () => {
  const { payload, vaultKey } = await engine.createVault(PASSWORD, ITEMS);
  assert.equal(vaultKey.extractable, false);
  const { vaultKey: unlockedKey } = await engine.unlockVault(payload, PASSWORD);
  assert.equal(unlockedKey.extractable, false);
  await assert.rejects(crypto.subtle.exportKey('raw', unlockedKey));
});

test('saveVaultItems re-encrypts with a fresh IV and round-trips', async () => {
  const { payload, vaultKey } = await engine.createVault(PASSWORD, ITEMS);
  const newItems = [...ITEMS, { id: '2', type: 'note', title: 'Not', notes: 'gizli' }];
  const saved = await engine.saveVaultItems(newItems, vaultKey, payload);
  assert.notEqual(saved.data.iv, payload.data.iv);
  assert.ok(saved.updatedAt);
  const result = await engine.unlockVault(saved, PASSWORD);
  assert.deepEqual(result.items, newItems);
});

test('changeMasterPassword re-wraps only the vault key', async () => {
  const { payload } = await engine.createVault(PASSWORD, ITEMS);
  const changed = await engine.changeMasterPassword(PASSWORD, 'yeni-ana-sifre-456', payload);

  assert.equal(changed.data.ciphertext, payload.data.ciphertext, 'records must not be re-encrypted');
  assert.notEqual(changed.salt, payload.salt);
  assert.equal(changed.kdf.iterations, 600000);

  const result = await engine.unlockVault(changed, 'yeni-ana-sifre-456');
  assert.deepEqual(result.items, ITEMS);
  await assert.rejects(engine.unlockVault(changed, PASSWORD), FRIENDLY_ERROR);
});

test('changeMasterPassword rejects a wrong current password', async () => {
  const { payload } = await engine.createVault(PASSWORD, ITEMS);
  await assert.rejects(engine.changeMasterPassword('yanlis', 'yeni-ana-sifre-456', payload));
});

test('legacy v2 vault (no kdf field, 250k) still opens and upgrades to 600k', async () => {
  const legacy = await buildLegacyV2Payload(PASSWORD, ITEMS);
  const unlocked = await engine.unlockVault(legacy, PASSWORD);
  assert.deepEqual(unlocked.items, ITEMS);
  assert.equal(unlocked.needsUpgrade, true);

  const upgraded = await engine.upgradeVault(legacy, PASSWORD, unlocked.items);
  assert.equal(upgraded.payload.kdf.iterations, 600000);
  assert.equal(upgraded.payload.createdAt, legacy.createdAt);
  assert.equal(upgraded.vaultKey.extractable, false);

  const reopened = await engine.unlockVault(upgraded.payload, PASSWORD);
  assert.deepEqual(reopened.items, ITEMS);
  assert.equal(reopened.needsUpgrade, false);

  // The upgraded session key must still decrypt records saved later.
  const saved = await engine.saveVaultItems(ITEMS, upgraded.vaultKey, upgraded.payload);
  assert.deepEqual((await engine.unlockVault(saved, PASSWORD)).items, ITEMS);
});

test('unlockVault rejects weak, oversized, or unsupported KDF parameters', async () => {
  const { payload } = await engine.createVault(PASSWORD, ITEMS);
  for (const badKdf of [
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 1 },
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 100000000 },
    { name: 'PBKDF2', hash: 'SHA-256', iterations: '600000' },
    { name: 'PBKDF2', hash: 'SHA-1', iterations: 600000 },
    { name: 'Argon2', hash: 'SHA-256', iterations: 600000 }
  ]) {
    await assert.rejects(
      engine.unlockVault({ ...payload, kdf: badKdf }, PASSWORD),
      FRIENDLY_ERROR
    );
  }
});

test('legacy v1 vault opens and migrates to the two-tier v2 format', async () => {
  const legacy = await buildLegacyV1Payload(PASSWORD, ITEMS);
  const unlocked = await engine.unlockVault(legacy, PASSWORD);
  assert.deepEqual(unlocked.items, ITEMS);
  assert.equal(unlocked.needsUpgrade, true);
  await assert.rejects(engine.unlockVault(legacy, 'yanlis'), FRIENDLY_ERROR);

  const upgraded = await engine.upgradeVault(legacy, PASSWORD, unlocked.items);
  assert.equal(upgraded.payload.version, 2);
  assert.ok(upgraded.payload.encryptedVaultKey);
  assert.equal(upgraded.payload.createdAt, legacy.createdAt);

  const reopened = await engine.unlockVault(upgraded.payload, PASSWORD);
  assert.deepEqual(reopened.items, ITEMS);
  assert.equal(reopened.needsUpgrade, false);
});
