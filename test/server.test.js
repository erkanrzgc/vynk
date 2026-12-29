const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createServer } = require('../server.js');

const TOKEN = 'a1'.repeat(32);
const VALID_PAYLOAD = {
  version: 2,
  salt: 'c2FsdA==',
  encryptedVaultKey: { iv: 'aXY=', ciphertext: 'Y3Q=' },
  auth: { iv: 'aXY=', ciphertext: 'Y3Q=' },
  data: { iv: 'aXY=', ciphertext: 'Y3Q=' }
};

let server;
let port;
let tmpDir;

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-test-'));
  server = createServer({ dbFile: path.join(tmpDir, 'vault.db'), token: TOKEN });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function request({ method = 'GET', urlPath = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function apiHeaders(extra = {}) {
  return { 'X-Vault-Token': TOKEN, 'Content-Type': 'application/json', ...extra };
}

test('serves index.html with the session token injected', async () => {
  const res = await request({ urlPath: '/' });
  assert.equal(res.status, 200);
  assert.match(res.body, new RegExp(`<meta name="session-token" content="${TOKEN}">`));
  assert.doesNotMatch(res.body, /__SESSION_TOKEN__/);
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('serves allowlisted static assets', async () => {
  for (const asset of ['/app.js', '/crypto.js', '/totp.js', '/infra-utils.js', '/dot-matrix.js', '/style.css', '/vault-utils.js', '/wordlist.js']) {
    const res = await request({ urlPath: asset });
    assert.equal(res.status, 200, asset);
  }
  const hands = await request({ urlPath: '/assets/hands-sheet.webp' });
  assert.equal(hands.status, 200);
  assert.equal(hands.headers['content-type'], 'image/webp');
  const font = await request({ urlPath: '/fonts/plus-jakarta-sans-latin-wght-normal.woff2' });
  assert.equal(font.status, 200);
  assert.equal(font.headers['content-type'], 'font/woff2');
});

test('every browser module is in the public manifest and served as JavaScript', async () => {
  const files = require('../web-files.json');
  const modules = fs.readdirSync(path.join(__dirname, '..', 'ui')).filter(f => f.endsWith('.js'));
  assert.ok(modules.length > 0);
  for (const file of modules) {
    const urlPath = '/ui/' + file;
    assert.ok(files.includes(urlPath.slice(1)), file);
    const res = await request({ urlPath });
    assert.equal(res.status, 200, file);
    assert.match(res.headers['content-type'], /^application\/javascript/);
  }
});

test('does not serve the database, server source or other files', async () => {
  for (const p of ['/data/vault.db', '/server.js', '/plan.md', '/package.json', '/start.bat',
    '/test/server.test.js', '/e2e/browser.cjs', '/web-files.json', '/scripts/package-windows.ps1', '/fonts/../server.js', '/%2e%2e/server.js', '/fonts/evil.js']) {
    const res = await request({ urlPath: p });
    assert.equal(res.status, 404, p);
  }
});

test('rejects requests with a foreign Host header (DNS rebinding)', async () => {
  const res = await request({ urlPath: '/', headers: { Host: `evil.example:${port}` } });
  assert.equal(res.status, 403);
  const api = await request({ urlPath: '/api/vault', headers: apiHeaders({ Host: 'evil.example' }) });
  assert.equal(api.status, 403);
});

test('accepts localhost Host header', async () => {
  const res = await request({ urlPath: '/', headers: { Host: `localhost:${port}` } });
  assert.equal(res.status, 200);
});

test('never sends CORS headers and does not answer preflight', async () => {
  const pre = await request({
    method: 'OPTIONS',
    urlPath: '/api/vault',
    headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' }
  });
  assert.equal(pre.headers['access-control-allow-origin'], undefined);
  assert.notEqual(pre.status, 204);

  const get = await request({ urlPath: '/api/vault', headers: apiHeaders() });
  assert.equal(get.headers['access-control-allow-origin'], undefined);
});

test('sends security headers on static and API responses', async () => {
  for (const [urlPath, headers] of [['/', {}], ['/api/vault', apiHeaders()]]) {
    const res = await request({ urlPath, headers });
    assert.match(res.headers['content-security-policy'], /default-src 'self'/);
    assert.match(res.headers['content-security-policy'], /frame-ancestors 'none'/);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
  }
});

test('API rejects missing or wrong session token', async () => {
  const missing = await request({ urlPath: '/api/vault' });
  assert.equal(missing.status, 401);

  const wrong = await request({ urlPath: '/api/vault', headers: { 'X-Vault-Token': 'b2'.repeat(32) } });
  assert.equal(wrong.status, 401);

  const short = await request({ urlPath: '/api/vault', headers: { 'X-Vault-Token': 'x' } });
  assert.equal(short.status, 401);

  const wipe = await request({ method: 'POST', urlPath: '/api/vault/wipe' });
  assert.equal(wipe.status, 401);
});

test('API rejects non-JSON POST bodies (no-preflight cross-site writes)', async () => {
  const res = await request({
    method: 'POST',
    urlPath: '/api/vault',
    headers: { 'X-Vault-Token': TOKEN, 'Content-Type': 'text/plain' },
    body: JSON.stringify(VALID_PAYLOAD)
  });
  assert.equal(res.status, 415);
});

test('API rejects malformed vault payloads', async () => {
  const bad = await request({
    method: 'POST', urlPath: '/api/vault', headers: apiHeaders(), body: JSON.stringify({ version: 1, data: 'x' })
  });
  assert.equal(bad.status, 400);

  const notJson = await request({ method: 'POST', urlPath: '/api/vault', headers: apiHeaders(), body: '{oops' });
  assert.equal(notJson.status, 400);
  assert.doesNotMatch(notJson.body, /Unexpected|SyntaxError|at /);
});

test('API answers oversized streamed payloads with a real 413 response', async () => {
  // No Content-Length header: the body arrives chunked, so the limit is enforced while streaming
  const huge = JSON.stringify({ ...VALID_PAYLOAD, pad: 'x'.repeat(11 * 1024 * 1024) });
  const res = await request({ method: 'POST', urlPath: '/api/vault', headers: apiHeaders(), body: huge });
  assert.equal(res.status, 413);
  assert.deepEqual(JSON.parse(res.body), { error: 'Kasa verisi çok büyük' });
});

test('API rejects an oversized declared Content-Length up front', async () => {
  const res = await request({
    method: 'POST',
    urlPath: '/api/vault',
    headers: apiHeaders({ 'Content-Length': String(11 * 1024 * 1024) }),
    body: ''
  }).catch(() => ({ status: 413 }));
  assert.equal(res.status, 413);
});

test('malformed request targets get 400, not 500', async () => {
  const res = await request({ urlPath: '//' });
  assert.equal(res.status, 400);
});

test('HEAD requests return headers without a body', async () => {
  const index = await request({ method: 'HEAD', urlPath: '/' });
  assert.equal(index.status, 200);
  assert.equal(index.body, '');
  const css = await request({ method: 'HEAD', urlPath: '/style.css' });
  assert.equal(css.status, 200);
  assert.equal(css.body, '');
});

test('API saves, reads back and wipes the vault with a valid token', async () => {
  const empty = await request({ urlPath: '/api/vault', headers: apiHeaders() });
  assert.equal(empty.status, 200);
  assert.deepEqual(JSON.parse(empty.body), { exists: false });
  assert.equal(empty.headers['cache-control'], 'no-store');

  const save = await request({
    method: 'POST', urlPath: '/api/vault', headers: apiHeaders(), body: JSON.stringify(VALID_PAYLOAD)
  });
  assert.equal(save.status, 200);

  const read = await request({ urlPath: '/api/vault', headers: apiHeaders() });
  assert.deepEqual(JSON.parse(read.body), { exists: true, ...VALID_PAYLOAD });

  const wipe = await request({ method: 'POST', urlPath: '/api/vault/wipe', headers: apiHeaders() });
  assert.equal(wipe.status, 200);

  const after = await request({ urlPath: '/api/vault', headers: apiHeaders() });
  assert.deepEqual(JSON.parse(after.body), { exists: false });
});

test('API stores only known vault fields (no smuggled keys such as exists:false)', async () => {
  const save = await request({
    method: 'POST',
    urlPath: '/api/vault',
    headers: apiHeaders(),
    body: JSON.stringify({ ...VALID_PAYLOAD, exists: false, evil: '<script>', updatedAt: '2026-01-01T00:00:00.000Z' })
  });
  assert.equal(save.status, 200);

  const read = JSON.parse((await request({ urlPath: '/api/vault', headers: apiHeaders() })).body);
  assert.equal(read.exists, true);
  assert.equal(read.evil, undefined);
  assert.equal(read.updatedAt, '2026-01-01T00:00:00.000Z');

  await request({ method: 'POST', urlPath: '/api/vault/wipe', headers: apiHeaders() });
});

test('rejects foreign Origin and cross-site Sec-Fetch-Site headers on API routes', async () => {
  const foreignOrigin = await request({
    urlPath: '/api/vault',
    headers: apiHeaders({ Origin: 'https://evil.example' })
  });
  assert.equal(foreignOrigin.status, 403);

  const crossSite = await request({
    urlPath: '/api/vault',
    headers: apiHeaders({ 'Sec-Fetch-Site': 'cross-site' })
  });
  assert.equal(crossSite.status, 403);

  const sameOrigin = await request({
    urlPath: '/api/vault',
    headers: apiHeaders({ Origin: `http://127.0.0.1:${port}`, 'Sec-Fetch-Site': 'same-origin' })
  });
  assert.equal(sameOrigin.status, 200);
});

test('unknown API routes and methods return 404/405', async () => {
  const unknown = await request({ urlPath: '/api/nope', headers: apiHeaders() });
  assert.equal(unknown.status, 404);
  const put = await request({ method: 'PUT', urlPath: '/api/vault', headers: apiHeaders(), body: '{}' });
  assert.equal(put.status, 405);
});
