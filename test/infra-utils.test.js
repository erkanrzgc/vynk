const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const InfraUtils = require('../infra-utils.js');

// Deterministic RFC 4253 ssh-ed25519 public key wire blob for testing:
// uint32(11) || "ssh-ed25519" || uint32(32) || 32-byte Ed25519 pubkey
function makeEd25519PubKey(seedByte = 0x42, comment = 'erkan@workstation') {
  const typeBytes = Buffer.from('ssh-ed25519', 'utf8');
  const keyBytes = Buffer.alloc(32, seedByte);
  const blob = Buffer.alloc(4 + typeBytes.length + 4 + keyBytes.length);
  blob.writeUInt32BE(typeBytes.length, 0);
  typeBytes.copy(blob, 4);
  blob.writeUInt32BE(keyBytes.length, 4 + typeBytes.length);
  keyBytes.copy(blob, 8 + typeBytes.length);
  const b64 = blob.toString('base64');
  const expectedFp = 'SHA256:' + crypto.createHash('sha256').update(blob).digest('base64').replace(/=+$/, '');
  return {
    line: comment ? `ssh-ed25519 ${b64} ${comment}` : `ssh-ed25519 ${b64}`,
    b64,
    expectedFp
  };
}

// Official age key pair generated per age-encryption.org v1 specification (X25519 Bech32)
const VALID_AGE_PUB = 'age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p';
const VALID_AGE_SEC = 'AGE-SECRET-KEY-18888888888888888888888888888888888888888888888888888GFAJYY';

test('parseSshPublicKey verifies RFC 4253 wire header and computes exact OpenSSH SHA256 fingerprint', async () => {
  const { line, b64, expectedFp } = makeEd25519PubKey(0x2a, 'kadran-admin@laptop');
  const parsed = await InfraUtils.parseSshPublicKey(line);
  assert.equal(parsed.keyType, 'ssh-ed25519');
  assert.equal(parsed.keyBase64, b64);
  assert.equal(parsed.comment, 'kadran-admin@laptop');
  assert.equal(parsed.fingerprint, expectedFp);

  // Also accepts known_hosts lines and forced-command authorized_keys lines
  const knownHost = `203.0.113.10 ${line}`;
  assert.equal((await InfraUtils.parseSshPublicKey(knownHost)).fingerprint, expectedFp);

  const forced = `command="/usr/local/lib/kadran/kadran-connect -deploy=site,api",restrict ${line}`;
  const parsedForced = await InfraUtils.parseSshPublicKey(forced);
  assert.equal(parsedForced.fingerprint, expectedFp);
  assert.equal(parsedForced.comment, 'kadran-admin@laptop');
});

test('parseSshPublicKey rejects mismatched wire key type, truncated blobs and unknown algorithms', async () => {
  const { b64 } = makeEd25519PubKey(0x11);
  // Outer prefix claims ssh-rsa, inner wire blob says ssh-ed25519 -> must reject!
  await assert.rejects(InfraUtils.parseSshPublicKey(`ssh-rsa ${b64}`), /SSH_KEY_TYPE_MISMATCH/);
  await assert.rejects(InfraUtils.parseSshPublicKey('ssh-ed25519 AAAA'), /INVALID_SSH_WIRE_BLOB/);
  await assert.rejects(InfraUtils.parseSshPublicKey('ssh-dss AAAAB3NzaC1kc3M='), /UNRECOGNIZED_SSH_KEY_TYPE/);
  await assert.rejects(InfraUtils.parseSshPublicKey(''), /EMPTY_SSH_KEY/);
});

test('buildKadranAuthorizedKey produces strict admin and -deploy scoped forced-command lines', async () => {
  const { line, b64 } = makeEd25519PubKey(0x77, 'ci@github');

  const adminLine = await InfraUtils.buildKadranAuthorizedKey(line, { role: 'admin' });
  assert.equal(adminLine, `command="/usr/local/lib/kadran/kadran-connect",restrict ssh-ed25519 ${b64} ci@github`);

  const deployLine = await InfraUtils.buildKadranAuthorizedKey(line, { role: 'deploy', deployApps: ' site , api, site ' });
  assert.equal(deployLine, `command="/usr/local/lib/kadran/kadran-connect -deploy=site,api",restrict ssh-ed25519 ${b64} ci@github`);

  // Rejects shell injection, uppercase, empty or malformed app names
  for (const badScope of ['', '   ', 'site,"$(id)"', 'Site', '-evil', 'site;rm']) {
    await assert.rejects(InfraUtils.buildKadranAuthorizedKey(line, { role: 'deploy', deployApps: badScope }));
  }
});

test('validateAgePublicKey and validateAgeSecretKey verify BIP-173 Bech32 checksums and case rules', () => {
  // Compute a valid Bech32 secret key if needed or verify official public key vector
  assert.equal(InfraUtils.validateAgePublicKey(VALID_AGE_PUB), true);
  // Flipping a single character breaks the Bech32 checksum
  const tamperedPub = VALID_AGE_PUB.slice(0, -1) + (VALID_AGE_PUB.endsWith('p') ? 'q' : 'p');
  assert.equal(InfraUtils.validateAgePublicKey(tamperedPub), false);
  // Canonical age public key must be lowercase
  assert.equal(InfraUtils.validateAgePublicKey(VALID_AGE_PUB.toUpperCase()), false);

  assert.equal(InfraUtils.validateAgeSecretKey(VALID_AGE_SEC), true);
  assert.equal(InfraUtils.validateAgeSecretKey(VALID_AGE_SEC.slice(0, -1) + 'Q'), false);
  assert.equal(InfraUtils.validateAgeSecretKey(VALID_AGE_SEC.toLowerCase()), false);

  const keyFileText = `# created: 2026-12-15T00:00:00Z\n# public key: ${VALID_AGE_PUB}\n${VALID_AGE_SEC}\n`;
  const extracted = InfraUtils.parseAgeKeyText(keyFileText);
  assert.equal(extracted.publicKey, VALID_AGE_PUB);
  assert.equal(extracted.secretKey, VALID_AGE_SEC);
  assert.equal(extracted.validPublic, true);
  assert.equal(extracted.validSecret, true);
});

test('parseDotEnv and serializeDotEnv round-trip .env and notify.conf files cleanly', () => {
  const sample = [
    '# /etc/kadran/notify.conf',
    'TELEGRAM_TOKEN=123456789:ABCdef_ghi',
    'TELEGRAM_CHAT_ID="987654321"',
    'export DATABASE_URL="postgres://u:p@db:5432/app?sslmode=disable"',
    " QUOTED_SINGLE = 'hello # not a comment' ",
    'INLINE=ok # trailing comment'
  ].join('\n');

  const parsed = InfraUtils.parseDotEnv(sample);
  assert.deepEqual(parsed, [
    { key: 'TELEGRAM_TOKEN', value: '123456789:ABCdef_ghi' },
    { key: 'TELEGRAM_CHAT_ID', value: '987654321' },
    { key: 'DATABASE_URL', value: 'postgres://u:p@db:5432/app?sslmode=disable' },
    { key: 'QUOTED_SINGLE', value: 'hello # not a comment' },
    { key: 'INLINE', value: 'ok' }
  ]);

  const serialized = InfraUtils.serializeDotEnv(parsed);
  assert.deepEqual(InfraUtils.parseDotEnv(serialized), parsed);
});

test('generateHexToken defaults to 32 bytes (64 hex chars, openssl rand -hex 32 equivalent)', () => {
  const t1 = InfraUtils.generateHexToken();
  const t2 = InfraUtils.generateHexToken();
  assert.match(t1, /^[0-9a-f]{64}$/);
  assert.notEqual(t1, t2);
  assert.equal(InfraUtils.generateHexToken(16).length, 32);
  assert.throws(() => InfraUtils.generateHexToken(4));
});

test('parseRecoveryCodes preserves usedAt timestamps across edits and flags <= 3 remaining', () => {
  const initial = InfraUtils.parseRecoveryCodes('1. abcde-fghij\n2. klmno-pqrst\n3. uvwxy-z1234\n4. 56789-abcde');
  assert.equal(initial.length, 4);
  assert.equal(initial[0].code, 'ABCDE-FGHIJ');
  assert.equal(InfraUtils.countRecoveryCodes(initial).isLow, false);

  // Mark 1st code used -> 3 left -> isLow becomes true (matches `kadran totp status` <= 3 warning)
  initial[0].usedAt = '2026-12-15T00:00:00.000Z';
  const reparsed = InfraUtils.parseRecoveryCodes('ABCDE-FGHIJ\nKLMNO-PQRST\nUVWXY-Z1234\n56789-ABCDE', initial);
  assert.equal(reparsed[0].usedAt, '2026-12-15T00:00:00.000Z');
  const stats = InfraUtils.countRecoveryCodes(reparsed);
  assert.equal(stats.remaining, 3);
  assert.equal(stats.used, 1);
  assert.equal(stats.isLow, true);
});
