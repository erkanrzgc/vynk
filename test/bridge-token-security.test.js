const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const childProcess = require('node:child_process');

const SESSION_TOKEN = 'a5'.repeat(32);

function httpJson(port, method, urlPath, headers, body) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request({
      host: '127.0.0.1',
      port,
      method,
      path: urlPath,
      headers: {
        Host: `127.0.0.1:${port}`,
        ...headers,
        ...(payload !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {})
      }
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = data ? JSON.parse(data) : null; } catch { json = { error: data }; }
        resolve({ status: res.statusCode, json, raw: data });
      });
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

test('bridge sync fails closed and removes bridge.token if its ACL/permissions cannot be restricted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vynk-token-acl-'));
  const bridgeFile = path.join(dir, 'bridge.token');
  const originalExec = childProcess.execFileSync;
  const originalChmod = fs.chmodSync;

  // Force node-security to fail, whether on Windows (icacls) or POSIX (chmod).
  childProcess.execFileSync = (file, args) => {
    if (/whoami\.exe$/i.test(String(file))) {
      return '"DESKTOP\\user","S-1-5-21-111-222-333-1001"\r\n';
    }
    throw new Error('permission hardening failed for test');
  };
  fs.chmodSync = () => { throw new Error('permission hardening failed for test'); };

  let server;
  try {
    delete require.cache[require.resolve('../node-security.js')];
    delete require.cache[require.resolve('../server.js')];
    const { createServer } = require('../server.js');
    server = createServer({
      dbFile: path.join(dir, 'vault.db'),
      bridgeFile,
      token: SESSION_TOKEN
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const headers = { 'X-Vault-Token': SESSION_TOKEN };

    const sync = await httpJson(port, 'POST', '/api/bridge/sync', headers, {
      items: [{ id: 'env-1', type: 'env', title: 'Env', bridgeExposed: true, envKeys: ['A'], envVars: [] }],
      ttlMs: 60000
    });
    assert.ok(sync.status >= 500, `sync must fail when token permissions cannot be set, got ${sync.status}`);
    assert.match(sync.json.error || '', /izin|permission|acl|güvenli/i);
    assert.equal(fs.existsSync(bridgeFile), false, 'unsafe bridge.token must be deleted');

    const status = await httpJson(port, 'GET', '/api/bridge/status', headers);
    assert.equal(status.status, 200);
    assert.equal(status.json.enabled, false, 'bridge must not be enabled after a failed token write');
  } finally {
    childProcess.execFileSync = originalExec;
    fs.chmodSync = originalChmod;
    if (server) await new Promise(resolve => server.close(resolve));
    delete require.cache[require.resolve('../node-security.js')];
    delete require.cache[require.resolve('../server.js')];
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
