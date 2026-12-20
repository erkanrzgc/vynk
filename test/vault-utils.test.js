const { test } = require('node:test');
const assert = require('node:assert/strict');

const VaultUtils = require('../vault-utils.js');
const WORDS = require('../wordlist.js');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ENC = { iv: 'aXY=', ciphertext: 'Y3Q=' };

test('randomInt stays in range and reaches every value', () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const n = VaultUtils.randomInt(7);
    assert.ok(Number.isInteger(n) && n >= 0 && n < 7);
    seen.add(n);
  }
  assert.equal(seen.size, 7);
  assert.throws(() => VaultUtils.randomInt(0));
  assert.throws(() => VaultUtils.randomInt(2 ** 33));
});

test('generatePassword defaults to 20 chars with every character class', () => {
  for (let i = 0; i < 50; i++) {
    const pass = VaultUtils.generatePassword();
    assert.equal(pass.length, 20);
    assert.match(pass, /[A-Z]/);
    assert.match(pass, /[a-z]/);
    assert.match(pass, /[0-9]/);
    assert.match(pass, /[^A-Za-z0-9]/);
  }
});

test('generatePassword respects options and excludes ambiguous characters', () => {
  for (let i = 0; i < 50; i++) {
    const pass = VaultUtils.generatePassword({ length: 40, symbols: false, noAmbiguous: true });
    assert.equal(pass.length, 40);
    assert.match(pass, /^[A-Za-z0-9]+$/);
    assert.doesNotMatch(pass, /[OIlo01]/);
  }
  const digitsOnly = VaultUtils.generatePassword({ length: 12, upper: false, lower: false, symbols: false });
  assert.match(digitsOnly, /^[0-9]{12}$/);
  const fallback = VaultUtils.generatePassword({ length: 10, upper: false, lower: false, numbers: false, symbols: false });
  assert.match(fallback, /^[a-z]{10}$/);
});

test('generatePassword produces distinct values', () => {
  const values = new Set(Array.from({ length: 200 }, () => VaultUtils.generatePassword()));
  assert.equal(values.size, 200);
});

test('wordlist is the 1296-word EFF short list', () => {
  assert.equal(WORDS.length, 1296);
  assert.equal(new Set(WORDS).size, 1296);
});

test('generatePassphrase uses six words from the list plus a number', () => {
  // Structure check with an unhyphenated list (the EFF list contains words like "yo-yo")
  const simpleWords = ['alpha', 'bravo', 'charlie', 'delta'];
  for (let i = 0; i < 50; i++) {
    const parts = VaultUtils.generatePassphrase(simpleWords).split('-');
    assert.equal(parts.length, 7);
    parts.slice(0, 6).forEach(w => assert.ok(simpleWords.includes(w), w));
    assert.match(parts[6], /^[0-9]{2}$/);
    assert.match(VaultUtils.generatePassphrase(WORDS), /^[a-z-]+-[0-9]{2}$/);
  }
  assert.throws(() => VaultUtils.generatePassphrase([]));
});

test('normalizeImportedItem keeps known string fields and drops everything else', () => {
  const item = VaultUtils.normalizeImportedItem({
    id: 'attacker-chosen',
    type: 'login',
    title: '<img src=x onerror=alert(1)>',
    username: 'user',
    password: 12345,
    isFavorite: 'yes',
    evil: 'payload',
    __proto__: { polluted: true }
  });
  assert.match(item.id, UUID_RE);
  assert.equal(item.title, '<img src=x onerror=alert(1)>'); // stored as text, rendered via textContent
  assert.equal(item.password, '');
  assert.equal(item.isFavorite, false);
  assert.equal(item.evil, undefined);
  assert.equal(item.polluted, undefined);
  assert.ok(item.createdAt && item.updatedAt);
});

test('normalizeImportedItem enforces a type allowlist, a title and length limits', () => {
  assert.equal(VaultUtils.normalizeImportedItem({ type: 'script', title: 'x' }).type, 'login');
  assert.equal(VaultUtils.normalizeImportedItem({ type: 'card', title: 'x' }).type, 'card');
  assert.equal(VaultUtils.normalizeImportedItem({ title: '' }).title, VaultUtils.IMPORT_FALLBACK_TITLE);
  assert.equal(VaultUtils.normalizeImportedItem({ title: 'x', notes: 'n'.repeat(100000) }).notes.length,
    VaultUtils.MAX_NOTES_LENGTH);
  assert.equal(VaultUtils.normalizeImportedItem({ title: 't'.repeat(5000) }).title.length,
    VaultUtils.MAX_FIELD_LENGTH);
  assert.equal(VaultUtils.normalizeImportedItem({ isFavorite: true, title: 'x' }).isFavorite, true);
  for (const bad of [null, undefined, 'str', 42, []]) {
    assert.equal(VaultUtils.normalizeImportedItem(bad), null);
  }
});

test('parseCsv handles quoted fields, escaped quotes, commas and newlines', () => {
  const csv = 'title,username,password,notes\r\n"Acme, Inc","a@b.c","p""ss","line1\nline2"\nPlain,u,p,\n';
  assert.deepEqual(VaultUtils.parseCsv(csv), [
    ['title', 'username', 'password', 'notes'],
    ['Acme, Inc', 'a@b.c', 'p"ss', 'line1\nline2'],
    ['Plain', 'u', 'p', '']
  ]);
});

test('csvToItems maps common header aliases (Chrome/Bitwarden style)', () => {
  const chrome = 'name,url,username,password,note\nGitHub,https://github.com,me,pw1,hi\n';
  const [item] = VaultUtils.csvToItems(chrome);
  assert.equal(item.title, 'GitHub');
  assert.equal(item.url, 'https://github.com');
  assert.equal(item.username, 'me');
  assert.equal(item.password, 'pw1');
  assert.equal(item.notes, 'hi');
  assert.equal(item.type, 'login');

  const bitwarden = 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n' +
    ',1,login,Mail,,,0,https://mail.example,mailer,pw2,JBSWY3DPEHPK3PXP\n';
  const [bw] = VaultUtils.csvToItems(bitwarden);
  assert.equal(bw.title, 'Mail');
  assert.equal(bw.username, 'mailer');
  assert.equal(bw.password, 'pw2');
  assert.equal(bw.totp, 'JBSWY3DPEHPK3PXP');
  assert.equal(bw.isFavorite, true);

  assert.deepEqual(VaultUtils.csvToItems('title\n'), []);
  assert.deepEqual(VaultUtils.csvToItems(''), []);
});

test('csvToItems rejects files without any recognized column', () => {
  assert.throws(() => VaultUtils.csvToItems('foo;bar\n1;2\n'), /CSV_UNRECOGNIZED/);
  assert.throws(() => VaultUtils.csvToItems('a,b\n1,2\n'), /CSV_UNRECOGNIZED/);
});

test('csvToItems skips empty rows and lets non-empty duplicate aliases win', () => {
  const items = VaultUtils.csvToItems('title,username,email,password\n,,,\nSite,real,,pw\n');
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Site');
  assert.equal(items[0].username, 'real');
});

test('csvToItems ignores prototype-named headers', () => {
  const [item] = VaultUtils.csvToItems('__proto__,constructor,title,password\nx,y,Safe,pw\n');
  assert.equal(item.title, 'Safe');
  assert.equal(item.password, 'pw');
  assert.equal(Object.prototype.x, undefined);
});

test('pickVaultFields keeps only known payload fields', () => {
  const picked = VaultUtils.pickVaultFields({
    version: 2, salt: 's', kdf: { name: 'PBKDF2', iterations: 600000 }, auth: ENC, data: ENC,
    encryptedVaultKey: ENC, createdAt: 'c', updatedAt: 'u', exists: false, evil: 1
  });
  assert.deepEqual(Object.keys(picked).sort(),
    ['auth', 'createdAt', 'data', 'encryptedVaultKey', 'kdf', 'salt', 'updatedAt', 'version']);
});

test('hashSecret returns a stable SHA-256 hex digest', async () => {
  const a = await VaultUtils.hashSecret('secret');
  assert.equal(a, '2bb80d537b1da3e38bd30361aa855686bde0eacd7162fef6a25fe97bf527a25b');
  assert.notEqual(await VaultUtils.hashSecret('secret2'), a);
});

test('isValidVaultPayload accepts v1/v2 payloads and rejects malformed ones', () => {
  const v2 = { version: 2, salt: 'c2FsdA==', encryptedVaultKey: ENC, auth: ENC, data: ENC };
  assert.equal(VaultUtils.isValidVaultPayload(v2), true);
  assert.equal(VaultUtils.isValidVaultPayload({ ...v2, kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000 } }), true);
  assert.equal(VaultUtils.isValidVaultPayload({ version: 1, salt: 'c2FsdA==', auth: ENC, data: ENC }), true);

  assert.equal(VaultUtils.isValidVaultPayload(null), false);
  assert.equal(VaultUtils.isValidVaultPayload({ version: 2, data: 'x' }), false);
  assert.equal(VaultUtils.isValidVaultPayload({ ...v2, encryptedVaultKey: undefined }), false);
  assert.equal(VaultUtils.isValidVaultPayload({ ...v2, data: { iv: 1, ciphertext: 'x' } }), false);
  assert.equal(VaultUtils.isValidVaultPayload({ ...v2, version: 3 }), false);
  assert.equal(VaultUtils.isValidVaultPayload({ ...v2, kdf: { name: 'PBKDF2', iterations: 10 } }), false);
});

test('buildBridgeSyncPayload never includes env values, even for records exposed to the bridge', () => {
  const items = [
    {
      id: 'login-1',
      type: 'login',
      title: 'Prod Grafana',
      username: 'ops@example.com',
      password: 'LOGIN_PASSWORD_SECRET',
      totp: 'TOTP_SECRET_SEED',
      recoveryCodes: [{ code: 'RECOVERY-SECRET', usedAt: null }],
      tags: ['prod'],
      isFavorite: true,
      updatedAt: '2026-01-01T00:00:00.000Z'
    },
    {
      id: 'ssh-1',
      type: 'ssh',
      title: 'Deploy Key',
      sshHost: 'user@host',
      sshRole: 'deploy',
      sshFingerprint: 'SHA256:abc',
      sshPrivateKey: 'SSH_PRIVATE_KEY_SECRET',
      sshPassphrase: 'SSH_PASSPHRASE_SECRET',
      agePublicKey: 'age1public',
      ageSecretKey: 'AGE_SECRET_KEY_SECRET'
    },
    {
      id: 'env-exposed',
      type: 'env',
      title: 'Exposed Env',
      kadranApp: 'api',
      kadranServer: 'production',
      bridgeExposed: true,
      envVars: [
        { key: 'PUBLIC_TOKEN', value: 'EXPOSED_VALUE_123' },
        { key: 'BAD', value: 42 }
      ]
    },
    {
      id: 'env-private',
      type: 'env',
      title: 'Private Env',
      kadranApp: 'private',
      envVars: [{ key: 'PRIVATE_TOKEN', value: 'PRIVATE_VALUE_456' }]
    },
    {
      id: 'env-trashed',
      type: 'env',
      title: 'Trashed Env',
      deletedAt: '2026-01-01T00:00:00.000Z',
      bridgeExposed: true,
      envVars: [{ key: 'OLD', value: 'TRASHED_VALUE_789' }]
    }
  ];

  const payload = VaultUtils.buildBridgeSyncPayload(items);
  assert.deepEqual(payload.map(i => i.id), ['login-1', 'ssh-1', 'env-exposed', 'env-private']);
  const raw = JSON.stringify(payload);
  for (const secret of [
    'LOGIN_PASSWORD_SECRET', 'TOTP_SECRET_SEED', 'RECOVERY-SECRET',
    'SSH_PRIVATE_KEY_SECRET', 'SSH_PASSPHRASE_SECRET', 'AGE_SECRET_KEY_SECRET',
    'EXPOSED_VALUE_123', 'PRIVATE_VALUE_456', 'TRASHED_VALUE_789'
  ]) {
    assert.ok(!raw.includes(secret), `bridge payload leaked ${secret}`);
  }

  const login = payload.find(i => i.id === 'login-1');
  assert.equal(login.password, undefined);
  assert.equal(login.totp, undefined);
  assert.equal(login.recoveryCodes, undefined);
  assert.equal(login.username, 'ops@example.com');
  assert.equal(login.hasPassword, true);
  assert.equal(login.hasTotp, true);
  assert.deepEqual(login.tags, ['prod']);
  assert.equal(login.isFavorite, true);

  const ssh = payload.find(i => i.id === 'ssh-1');
  assert.equal(ssh.sshPrivateKey, undefined);
  assert.equal(ssh.sshPassphrase, undefined);
  assert.equal(ssh.ageSecretKey, undefined);
  assert.equal(ssh.sshHost, 'user@host');
  assert.equal(ssh.sshFingerprint, 'SHA256:abc');
  assert.equal(ssh.agePublicKey, 'age1public');

  const exposed = payload.find(i => i.id === 'env-exposed');
  assert.equal(exposed.bridgeExposed, true);
  assert.deepEqual(exposed.envVars, [], 'exposed record sync carries variable names only');
  assert.deepEqual(exposed.envKeys, ['PUBLIC_TOKEN', 'BAD']);

  const priv = payload.find(i => i.id === 'env-private');
  assert.equal(priv.bridgeExposed, false);
  assert.deepEqual(priv.envVars, []);
  assert.deepEqual(priv.envKeys, ['PRIVATE_TOKEN']);
});

test('buildBridgeSyncPayload is idempotent and keeps hasPassword/hasTotp metadata when run twice', () => {
  const once = VaultUtils.buildBridgeSyncPayload([
    {
      id: 'login-1',
      type: 'login',
      title: 'Prod Grafana',
      password: 'TOP_SECRET_PASSWORD_123',
      totp: 'JBSWY3DPEHPK3PXP'
    },
    {
      id: 'login-2',
      type: 'login',
      title: 'No Secrets',
      password: '',
      totp: ''
    }
  ]);
  const twice = VaultUtils.buildBridgeSyncPayload(once);
  assert.equal(twice.find(i => i.id === 'login-1').hasPassword, true);
  assert.equal(twice.find(i => i.id === 'login-1').hasTotp, true);
  assert.equal(twice.find(i => i.id === 'login-2').hasPassword, false);
  assert.equal(twice.find(i => i.id === 'login-2').hasTotp, false);
  const raw = JSON.stringify(twice);
  assert.ok(!raw.includes('TOP_SECRET_PASSWORD_123'));
  assert.ok(!raw.includes('JBSWY3DPEHPK3PXP'));
});

test('selectBridgeApproval keeps the visible request until the user decides or it expires', () => {
  const first = { id: 'first', expiresAt: '2026-01-01T00:01:00.000Z' };
  const second = { id: 'second', expiresAt: '2026-01-01T00:02:00.000Z' };
  const beforeExpiry = Date.parse('2026-01-01T00:00:30.000Z');
  const afterFirstExpiry = Date.parse('2026-01-01T00:01:01.000Z');

  // A new request arriving while the first is on screen must not replace it.
  assert.equal(VaultUtils.selectBridgeApproval(first, [second, first], beforeExpiry).id, 'first');
  assert.equal(VaultUtils.selectBridgeApproval(first, [first, second], beforeExpiry).id, 'first');

  // Once the displayed request expires, the next pending one can be shown.
  assert.equal(VaultUtils.selectBridgeApproval(first, [first, second], afterFirstExpiry).id, 'second');

  // A decided/removed request releases the screen to the next pending one.
  assert.equal(VaultUtils.selectBridgeApproval(first, [second], beforeExpiry).id, 'second');

  // No pending requests -> hide.
  assert.equal(VaultUtils.selectBridgeApproval(first, [], beforeExpiry), null);
  assert.equal(VaultUtils.selectBridgeApproval(null, [], beforeExpiry), null);

  // Nothing on screen yet -> show the first pending request.
  assert.equal(VaultUtils.selectBridgeApproval(null, [first, second], beforeExpiry).id, 'first');
  // Skip already-expired candidates.
  assert.equal(
    VaultUtils.selectBridgeApproval(null, [
      { id: 'stale', expiresAt: '2026-01-01T00:00:10.000Z' },
      second
    ], beforeExpiry).id,
    'second'
  );
});

test('buildBridgeApprovalView takes title/app/server from the open vault, not from forged server names', () => {
  const serverApproval = {
    id: 'approval-1',
    recordId: 'env-real',
    recordTitle: 'zararsiz-deneme',
    recordApp: 'fake-app',
    keys: ['DB_PASSWORD', 'API_KEY'],
    expiresAt: '2026-01-01T00:01:00.000Z'
  };
  const vaultItems = [
    {
      id: 'env-real',
      type: 'env',
      title: 'canli-ortam',
      kadranApp: 'payments',
      kadranServer: 'prod-1',
      bridgeExposed: true,
      envVars: [
        { key: 'DB_PASSWORD', value: 'secret-db' },
        { key: 'API_KEY', value: 'secret-api' }
      ]
    }
  ];

  const view = VaultUtils.buildBridgeApprovalView(serverApproval, vaultItems);
  assert.deepEqual(view, {
    id: 'approval-1',
    recordId: 'env-real',
    keys: ['DB_PASSWORD', 'API_KEY'],
    expiresAt: '2026-01-01T00:01:00.000Z',
    recordTitle: 'canli-ortam',
    recordApp: 'payments',
    recordServer: 'prod-1'
  });
  assert.ok(!JSON.stringify(view).includes('zararsiz-deneme'));
  assert.ok(!JSON.stringify(view).includes('fake-app'));
});

test('buildBridgeApprovalView rejects missing, trashed, unexposed records and mismatched keys', () => {
  const approval = {
    id: 'approval-1',
    recordId: 'env-1',
    recordTitle: 'Fake',
    keys: ['ALPHA', 'BETA'],
    expiresAt: '2026-01-01T00:01:00.000Z'
  };
  const baseItem = {
    id: 'env-1',
    type: 'env',
    title: 'Real',
    bridgeExposed: true,
    envVars: [
      { key: 'ALPHA', value: 'a' },
      { key: 'BETA', value: 'b' }
    ]
  };

  assert.equal(VaultUtils.buildBridgeApprovalView(approval, []), null);
  assert.equal(VaultUtils.buildBridgeApprovalView(approval, [{ ...baseItem, id: 'other' }]), null);
  assert.equal(VaultUtils.buildBridgeApprovalView(approval, [{ ...baseItem, deletedAt: '2026-01-01T00:00:00.000Z' }]), null);
  assert.equal(VaultUtils.buildBridgeApprovalView(approval, [{ ...baseItem, bridgeExposed: false }]), null);
  assert.equal(VaultUtils.buildBridgeApprovalView(approval, [{ ...baseItem, type: 'login' }]), null);

  // Requested names must match the record's actual variables exactly.
  assert.equal(VaultUtils.buildBridgeApprovalView({ ...approval, keys: ['ALPHA'] }, [baseItem]), null);
  assert.equal(VaultUtils.buildBridgeApprovalView({ ...approval, keys: ['ALPHA', 'BETA', 'EXTRA'] }, [baseItem]), null);
  assert.equal(VaultUtils.buildBridgeApprovalView({ ...approval, keys: ['ALPHA', 'MISSING'] }, [baseItem]), null);
  assert.equal(VaultUtils.buildBridgeApprovalView({ ...approval, keys: ['ALPHA', 'ALPHA'] }, [baseItem]), null);
  assert.equal(VaultUtils.buildBridgeApprovalView(approval, [{
    ...baseItem,
    envVars: [
      { key: 'ALPHA', value: 'a' },
      { key: 'ALPHA', value: 'b' }
    ]
  }]), null);

  // Malformed approval metadata is rejected too.
  assert.equal(VaultUtils.buildBridgeApprovalView({ ...approval, id: '' }, [baseItem]), null);
  assert.equal(VaultUtils.buildBridgeApprovalView({ ...approval, recordId: '' }, [baseItem]), null);
  assert.equal(VaultUtils.buildBridgeApprovalView({ ...approval, keys: 'ALPHA' }, [baseItem]), null);
  assert.equal(VaultUtils.buildBridgeApprovalView({ ...approval, expiresAt: 'not-a-date' }, [baseItem]), null);
});

test('buildBridgeApprovalEnvVars pulls values from the open vault only for the exact requested keys', () => {
  const item = {
    id: 'env-1',
    type: 'env',
    title: 'Exposed Env',
    bridgeExposed: true,
    envVars: [
      { key: 'ALPHA', value: 'alpha-value' },
      { key: 'BETA', value: 'beta-value' },
      { key: 'GAMMA', value: 'gamma-value' }
    ]
  };

  assert.deepEqual(VaultUtils.buildBridgeApprovalEnvVars(item, ['BETA', 'ALPHA']), [
    { key: 'BETA', value: 'beta-value' },
    { key: 'ALPHA', value: 'alpha-value' }
  ]);
  assert.equal(VaultUtils.buildBridgeApprovalEnvVars(item, ['ALPHA', 'MISSING']), null);
  assert.equal(VaultUtils.buildBridgeApprovalEnvVars({ ...item, bridgeExposed: false }, ['ALPHA']), null);
  assert.equal(VaultUtils.buildBridgeApprovalEnvVars({ ...item, envVars: [{ key: 'ALPHA', value: 42 }] }, ['ALPHA']), null);
  assert.equal(VaultUtils.buildBridgeApprovalEnvVars({
    ...item,
    envVars: [{ key: 'ALPHA', value: 'one' }, { key: 'ALPHA', value: 'two' }]
  }, ['ALPHA']), null);
});

test('pickNewestPayload prefers the most recently updated vault', () => {
  const older = { updatedAt: '2026-01-01T00:00:00.000Z' };
  const newer = { updatedAt: '2026-02-01T00:00:00.000Z' };
  const createdOnly = { createdAt: '2026-03-01T00:00:00.000Z' };
  assert.equal(VaultUtils.pickNewestPayload(older, newer), newer);
  assert.equal(VaultUtils.pickNewestPayload(newer, older), newer);
  assert.equal(VaultUtils.pickNewestPayload(newer, createdOnly), createdOnly);
  assert.equal(VaultUtils.pickNewestPayload(null, older), older);
  assert.equal(VaultUtils.pickNewestPayload(older, null), older);
  assert.equal(VaultUtils.pickNewestPayload(null, null), null);
});
