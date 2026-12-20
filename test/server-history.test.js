const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createServer } = require('../server.js');

const TOKEN = 'c3'.repeat(32);
const ENC = { iv: 'aXY=', ciphertext: 'Y3Q=' };

function payload(n) {
  return {
    version: 2,
    salt: 'c2FsdA==',
    encryptedVaultKey: ENC,
    auth: ENC,
    data: { iv: 'aXY=', ciphertext: Buffer.from(`v${n}`).toString('base64') },
    updatedAt: new Date(Date.UTC(2026, 0, n)).toISOString()
  };
}

async function startServer(options) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-history-'));
  const server = createServer({ dbFile: path.join(tmpDir, 'vault.db'), token: TOKEN, ...options });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  function request({ method = 'GET', urlPath, headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1', port, method, path: urlPath,
        headers: { 'X-Vault-Token': TOKEN, 'Content-Type': 'application/json', ...headers }
      }, res => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, json: data ? JSON.parse(data) : null }));
      });
      req.on('error', reject);
      if (body !== undefined) req.write(body);
      req.end();
    });
  }

  const save = (n, headers) => request({ method: 'POST', urlPath: '/api/vault', headers, body: JSON.stringify(payload(n)) });
  const list = async () => (await request({ urlPath: '/api/vault/history' })).json.entries;

  async function stop() {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return { request, save, list, stop };
}

let fast;
let slow;

before(async () => {
  fast = await startServer({ maxSnapshots: 3, snapshotIntervalMs: 0 });
  slow = await startServer({ snapshotIntervalMs: 60 * 60 * 1000 });
});

after(async () => {
  await fast.stop();
  await slow.stop();
});

test('every overwrite keeps the replaced encrypted version, newest first, capped', async () => {
  assert.deepEqual(await fast.list(), []);
  await fast.save(1);
  assert.deepEqual(await fast.list(), [], 'first save has nothing to snapshot');

  for (let n = 2; n <= 6; n++) await fast.save(n);
  const entries = await fast.list();
  assert.equal(entries.length, 3);
  assert.deepEqual(entries.map(e => e.updatedAt), [5, 4, 3].map(n => payload(n).updatedAt));
  assert.ok(entries[0].id > entries[1].id);
  assert.ok(entries.every(e => typeof e.savedAt === 'string'));
  assert.ok(entries.every(e => !('payload' in e)), 'list must not ship payloads');

  const one = await fast.request({ urlPath: `/api/vault/history/${entries[0].id}` });
  assert.equal(one.status, 200);
  assert.deepEqual(one.json, payload(5));
});

test('saving an identical payload does not create a snapshot', async () => {
  const before = (await fast.list()).length;
  await fast.save(6);
  assert.equal((await fast.list()).length, before);
});

test('rapid saves are coalesced unless the client forces a snapshot', async () => {
  await slow.save(1);
  await slow.save(2);
  await slow.save(3);
  assert.equal((await slow.list()).length, 1, 'only the first replacement is kept within the interval');

  await slow.save(4, { 'X-Vault-Snapshot': 'force' });
  const entries = await slow.list();
  assert.equal(entries.length, 2);
  assert.equal(entries[0].updatedAt, payload(3).updatedAt);
});

test('history endpoints validate ids, methods and the session token', async () => {
  assert.equal((await fast.request({ urlPath: '/api/vault/history/999999' })).status, 404);
  assert.equal((await fast.request({ urlPath: '/api/vault/history/abc' })).status, 404);
  assert.equal((await fast.request({ urlPath: '/api/vault/history/-1' })).status, 404);
  assert.equal((await fast.request({ urlPath: '/api/vault/history/1.5' })).status, 404);
  assert.equal((await fast.request({ method: 'POST', urlPath: '/api/vault/history' })).status, 405);
  assert.equal((await fast.request({ urlPath: '/api/vault/history/clear' })).status, 405);
  assert.equal((await fast.request({ urlPath: '/api/vault/history', headers: { 'X-Vault-Token': 'nope' } })).status, 401);
});

test('clearing history keeps the current vault; wiping removes both', async () => {
  const clear = await fast.request({ method: 'POST', urlPath: '/api/vault/history/clear' });
  assert.equal(clear.status, 200);
  assert.deepEqual(await fast.list(), []);
  assert.equal((await fast.request({ urlPath: '/api/vault' })).json.exists, true);

  await fast.save(7);
  assert.equal((await fast.list()).length, 1);
  await fast.request({ method: 'POST', urlPath: '/api/vault/wipe' });
  assert.deepEqual(await fast.list(), []);
  assert.equal((await fast.request({ urlPath: '/api/vault' })).json.exists, false);
});
