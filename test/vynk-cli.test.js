const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const { createServer } = require('../server.js');
const { runCli } = require('../vynk.js');
const VaultUtils = require('../vault-utils.js');

const SESSION_TOKEN = 'c7'.repeat(32);

function captureStreams(fn) {
  let stdout = '';
  let stderr = '';
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
  process.stdout.write = chunk => { stdout += String(chunk); return true; };
  process.stderr.write = chunk => { stderr += String(chunk); return true; };
  return Promise.resolve()
    .then(fn)
    .then(
      code => ({ code, stdout, stderr }),
      err => { throw err; }
    )
    .finally(() => {
      process.stdout.write = origOut;
      process.stderr.write = origErr;
    });
}

function postSync(port, items) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ items: VaultUtils.buildBridgeSyncPayload(items), ttlMs: 60000 });
    const req = http.request({
      host: '127.0.0.1',
      port,
      method: 'POST',
      path: '/api/bridge/sync',
      headers: {
        Host: `127.0.0.1:${port}`,
        'X-Vault-Token': SESSION_TOKEN,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

let tmpDir;
let bridgeFile;
let server;
let port;

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vynk-cli-test-'));
  bridgeFile = path.join(tmpDir, 'bridge.token');
  server = createServer({
    dbFile: path.join(tmpDir, 'vault.db'),
    bridgeFile,
    token: SESSION_TOKEN
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('vynk CLI help and unknown subcommand exit codes', async () => {
  const help = await captureStreams(() => runCli(['--help'], { bridgeFile }));
  assert.equal(help.code, 0);
  assert.match(help.stdout, /vynk CLI/);

  const noArgs = await captureStreams(() => runCli([], { bridgeFile }));
  assert.equal(noArgs.code, 0);

  const unknown = await captureStreams(() => runCli(['does-not-exist'], { bridgeFile }));
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /Unknown command/);
});

test('vynk CLI status reports LOCKED when bridge is off and ACTIVE when synced', async () => {
  const locked = await captureStreams(() => runCli(['status'], { bridgeFile }));
  assert.equal(locked.code, 1);
  assert.match(locked.stdout, /LOCKED/);

  const syncStatus = await postSync(port, [
    {
      id: 'env-a',
      type: 'env',
      title: 'Kadran Prod',
      kadranApp: 'kadran-api',
      bridgeExposed: true,
      envVars: [{ key: 'DB_URL', value: 'postgres://secret' }]
    },
    {
      id: 'ssh-a',
      type: 'ssh',
      title: 'Prod Box',
      sshHost: 'root@10.0.0.1',
      sshFingerprint: 'SHA256:abc123'
    }
  ]);
  assert.equal(syncStatus, 200);

  const active = await captureStreams(() => runCli(['status'], { bridgeFile }));
  assert.equal(active.code, 0);
  assert.match(active.stdout, /ACTIVE \(2 active records\)/);
});

test('vynk CLI list filters metadata without leaking secrets', async () => {
  const all = await captureStreams(() => runCli(['list'], { bridgeFile }));
  assert.equal(all.code, 0);
  assert.match(all.stdout, /Kadran Prod/);
  assert.match(all.stdout, /DB_URL/);
  assert.ok(!all.stdout.includes('postgres://secret'));

  const filtered = await captureStreams(() => runCli(['list', 'kadran-api'], { bridgeFile }));
  assert.equal(filtered.code, 0);
  assert.match(filtered.stdout, /Kadran Prod/);
  assert.doesNotMatch(filtered.stdout, /Prod Box/);

  const empty = await captureStreams(() => runCli(['list', 'no-such-record-xyz'], { bridgeFile }));
  assert.equal(empty.code, 0);
  assert.match(empty.stdout, /No matching records/);
});

test('vynk CLI inject and run validate missing args and unsafe targets', async () => {
  const missingInject = await captureStreams(() => runCli(['inject'], { bridgeFile }));
  assert.equal(missingInject.code, 2);
  assert.match(missingInject.stderr, /missing <item>/);

  const badTemplate = await captureStreams(() => runCli(['inject', 'kadran-api', tmpDir, '.env.example'], { bridgeFile }));
  assert.equal(badTemplate.code, 1);
  assert.match(badTemplate.stderr, /template file/i);

  const missingRun = await captureStreams(() => runCli(['run', 'kadran-api', '--'], { bridgeFile }));
  assert.equal(missingRun.code, 2);
  assert.match(missingRun.stderr, /Usage: vynk run/);
});
