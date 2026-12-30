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

function invokeCli(argv, extra = {}) {
  let stdout = '';
  let stderr = '';
  return runCli(argv, {
    bridgeFile,
    stdout: { write: chunk => { stdout += String(chunk); return true; } },
    stderr: { write: chunk => { stderr += String(chunk); return true; } },
    ...extra
  }).then(code => ({ code, stdout, stderr }));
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
  const help = await invokeCli(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /vynk CLI/);

  const noArgs = await invokeCli([]);
  assert.equal(noArgs.code, 0);

  const unknown = await invokeCli(['does-not-exist']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /Unknown command/);
});

test('vynk CLI status reports LOCKED when bridge is off and ACTIVE when synced', async () => {
  const locked = await invokeCli(['status']);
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

  const active = await invokeCli(['status']);
  assert.equal(active.code, 0);
  assert.match(active.stdout, /ACTIVE \(2 active records\)/);
});

test('vynk CLI list filters metadata without leaking secrets', async () => {
  const all = await invokeCli(['list']);
  assert.equal(all.code, 0);
  assert.match(all.stdout, /Kadran Prod/);
  assert.match(all.stdout, /DB_URL/);
  assert.ok(!all.stdout.includes('postgres://secret'));

  const filtered = await invokeCli(['list', 'kadran-api']);
  assert.equal(filtered.code, 0);
  assert.match(filtered.stdout, /Kadran Prod/);
  assert.doesNotMatch(filtered.stdout, /Prod Box/);

  const empty = await invokeCli(['list', 'no-such-record-xyz']);
  assert.equal(empty.code, 0);
  assert.match(empty.stdout, /No matching records/);
});

test('vynk CLI inject and run validate missing args and unsafe targets', async () => {
  const missingInject = await invokeCli(['inject']);
  assert.equal(missingInject.code, 2);
  assert.match(missingInject.stderr, /missing <item>/);

  const badTemplate = await invokeCli(['inject', 'kadran-api', tmpDir, '.env.example']);
  assert.equal(badTemplate.code, 1);
  assert.match(badTemplate.stderr, /template file/i);

  const missingRun = await invokeCli(['run', 'kadran-api', '--']);
  assert.equal(missingRun.code, 2);
  assert.match(missingRun.stderr, /Usage: vynk run/);
});

function serverApi(method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request({
      host: '127.0.0.1',
      port,
      method,
      path: urlPath,
      headers: {
        Host: `127.0.0.1:${port}`,
        'X-Vault-Token': SESSION_TOKEN,
        ...(payload !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {})
      }
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', c => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, json: data ? JSON.parse(data) : null, raw: data }));
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

async function waitForApproval() {
  const deadline = Date.now() + 2500;
  while (Date.now() < deadline) {
    const res = await serverApi('GET', '/api/bridge/approvals');
    if (res.json && res.json.approvals && res.json.approvals.length > 0) return res.json.approvals[0];
    await new Promise(r => setTimeout(r, 15));
  }
  throw new Error('Timed out waiting for approval');
}

test('Kadran contract: version --json works while locked; list --json returns 10 while locked', async () => {
  await serverApi('POST', '/api/bridge/lock');

  const ver = await invokeCli(['version', '--json']);
  assert.equal(ver.code, 0);
  const parsed = JSON.parse(ver.stdout);
  assert.equal(parsed.name, 'vynk');
  assert.equal(parsed.version, require('../package.json').version);
  assert.equal(parsed.protocol, 1);
  assert.ok(parsed.capabilities.includes('status-json'));
  assert.ok(parsed.capabilities.includes('get-fields'));
  assert.ok(parsed.capabilities.includes('create-stdin'));
  assert.ok(parsed.capabilities.includes('list-json'));

  const lockedList = await invokeCli(['list', '--json']);
  assert.equal(lockedList.code, 10);

  // status --json returns exit 0 whether server is stopped, locked, or bridge-enabled
  const lockedStatus = await invokeCli(['status', '--json'], { port });
  assert.equal(lockedStatus.code, 0);
  assert.deepEqual(JSON.parse(lockedStatus.stdout), { running: true, bridge: false, port });

  const closedServer = http.createServer();
  await new Promise(resolve => closedServer.listen(0, '127.0.0.1', resolve));
  const unusedPort = closedServer.address().port;
  await new Promise(resolve => closedServer.close(resolve));

  const stoppedStatus = await invokeCli(['status', '--json'], { port: unusedPort });
  assert.equal(stoppedStatus.code, 0);
  assert.deepEqual(JSON.parse(stoppedStatus.stdout), { running: false, bridge: false, port: unusedPort });
});

test('Kadran contract: server, CLI, and MCP share VYNK_DATA_DIR without creating local data/', async () => {
  const extDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vynk-datadir-shared-'));
  const prevDataDir = process.env.VYNK_DATA_DIR;
  const prevBridgeFile = process.env.VYNK_BRIDGE_FILE;
  delete process.env.VYNK_BRIDGE_FILE;
  process.env.VYNK_DATA_DIR = path.join(extDir, 'auto-created');
  const { createMcpDispatcher } = require('../mcp-server.js');
  let srv;
  try {
    srv = createServer({ token: SESSION_TOKEN });
    await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
    const p = srv.address().port;
    assert.equal(fs.existsSync(path.join(process.env.VYNK_DATA_DIR, 'vault.db')), true);

    const body = JSON.stringify({
      items: VaultUtils.buildBridgeSyncPayload([
        { id: 'shared_1', type: 'env', title: 'Shared Env', bridgeExposed: true, envVars: [{ key: 'K', value: 'V' }] }
      ]),
      ttlMs: 60000
    });
    await new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1',
        port: p,
        method: 'POST',
        path: '/api/bridge/sync',
        headers: {
          Host: `127.0.0.1:${p}`,
          'X-Vault-Token': SESSION_TOKEN,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body)
        }
      }, res => { res.resume(); res.on('end', resolve); });
      req.on('error', reject);
      req.write(body);
      req.end();
    });
    assert.equal(fs.existsSync(path.join(process.env.VYNK_DATA_DIR, 'bridge.token')), true);

    let cliOut = '';
    const cliCode = await runCli(['status', '--json'], {
      port: p,
      stdout: { write: c => { cliOut += String(c); return true; } },
      stderr: { write: () => true }
    });
    assert.equal(cliCode, 0);
    assert.deepEqual(JSON.parse(cliOut), { running: true, bridge: true, port: p });

    const mcp = createMcpDispatcher();
    const mcpStatus = await mcp.callTool('vynk_status', {});
    assert.equal(mcpStatus.bridgeUnlocked, true);
    assert.equal(mcpStatus.activeRecords, 1);
  } finally {
    if (srv) await new Promise(resolve => srv.close(resolve));
    if (prevDataDir === undefined) delete process.env.VYNK_DATA_DIR;
    else process.env.VYNK_DATA_DIR = prevDataDir;
    if (prevBridgeFile !== undefined) process.env.VYNK_BRIDGE_FILE = prevBridgeFile;
    fs.rmSync(extDir, { recursive: true, force: true });
  }
});

test('Kadran contract: list --json exposes only bridgeExposed records, hides username, marks unsupported fields', async () => {
  const status = await postSync(port, [
    {
      id: 'env_exposed',
      type: 'env',
      title: 'Kadran Env',
      kadranApp: 'demo-app',
      bridgeExposed: true,
      envVars: [
        { key: 'DB_PASSWORD', value: 'secret-1' },
        { key: 'BAD-KEY', value: 'secret-2' }
      ]
    },
    {
      id: 'login_exposed',
      type: 'login',
      title: 'Exposed Login',
      username: 'NEVER_LEAK_USER@example.invalid',
      password: 'NEVER_LEAK_PASSWORD',
      bridgeExposed: true
    },
    {
      id: 'login_private',
      type: 'login',
      title: 'Private Login',
      username: 'private@example.invalid',
      password: 'private-password',
      bridgeExposed: false
    }
  ]);
  assert.equal(status, 200);

  const res = await invokeCli(['list', '--json']);
  assert.equal(res.code, 0);
  assert.ok(!res.stdout.includes('NEVER_LEAK_USER'), 'list --json must never leak username values');
  assert.ok(!res.stdout.includes('NEVER_LEAK_PASSWORD'));
  assert.ok(!res.stdout.includes('Private Login'), 'non-exposed records must not appear in list --json');

  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.records.length, 2);
  const envRec = parsed.records.find(r => r.id === 'env_exposed');
  assert.deepEqual(envRec.fields, [
    { name: 'DB_PASSWORD' },
    { name: 'BAD-KEY', unsupported: true }
  ]);
});

test('Kadran contract: get validates id/fields, separates exit 11 vs 14, outputs raw UTF-8 without newline, and supports --fields --json', async () => {
  // Invalid id (leading dash, space, shell metacharacters) -> exit 2
  assert.equal((await invokeCli(['get', '-evil', '--field', 'password'])).code, 2);
  assert.equal((await invokeCli(['get', 'a&calc', '--field', 'password'])).code, 2);
  assert.equal((await invokeCli(['get', 'env_exposed', '--field', 'BAD-KEY'])).code, 2);

  // Not exposed -> exit 14 (distinct from user denial 11)
  const notExposed = await invokeCli(['get', 'login_private', '--field', 'password']);
  assert.equal(notExposed.code, 14);

  // Missing record or field -> exit 13
  assert.equal((await invokeCli(['get', 'no_such_id', '--field', 'password'])).code, 13);
  assert.equal((await invokeCli(['get', 'env_exposed', '--field', 'NO_SUCH_FIELD'])).code, 13);

  // User denial -> exit 11
  const denyPromise = invokeCli(['get', 'env_exposed', '--field', 'DB_PASSWORD']);
  const denyApproval = await waitForApproval();
  assert.equal(denyApproval.kind, 'fields');
  assert.deepEqual(denyApproval.keys, ['DB_PASSWORD']);
  await serverApi('POST', `/api/bridge/approvals/${denyApproval.id}/deny`);
  assert.equal((await denyPromise).code, 11);

  // Single field approval -> raw UTF-8, NO BOM, NO trailing newline, preserves multiline verbatim
  const multilineSecret = 'line1\nline2\nline3';
  const singlePromise = invokeCli(['get', 'env_exposed', '--field', 'DB_PASSWORD']);
  const singleApproval = await waitForApproval();
  await serverApi('POST', `/api/bridge/approvals/${singleApproval.id}/approve`, {
    values: { DB_PASSWORD: multilineSecret }
  });
  const singleRes = await singlePromise;
  assert.equal(singleRes.code, 0);
  assert.equal(singleRes.stdout, multilineSecret);
  assert.equal(singleRes.stdout.charCodeAt(0) === 0xfeff, false, 'must not include UTF-8 BOM');

  // Multi-field --fields A,B --json -> single approval returning {"values":{...}}
  const multiPromise = invokeCli(['get', 'login_exposed', '--fields', 'username,password', '--json']);
  const multiApproval = await waitForApproval();
  assert.deepEqual(multiApproval.keys, ['username', 'password']);
  await serverApi('POST', `/api/bridge/approvals/${multiApproval.id}/approve`, {
    values: { username: 'ops', password: 'dummy-password-999' }
  });
  const multiRes = await multiPromise;
  assert.equal(multiRes.code, 0);
  assert.deepEqual(JSON.parse(multiRes.stdout), {
    values: { username: 'ops', password: 'dummy-password-999' }
  });
});

test('Kadran contract: create --stdin-json requires approval, hides secret in approval list, and creates new record', async () => {
  const payload = JSON.stringify({
    id: 'attacker-forced-id',
    type: 'login',
    title: 'Kadran Postgres',
    username: 'pg_user',
    password: 'generated-dummy-secret-777'
  });

  const createPromise = invokeCli(['create', '--stdin-json'], { stdinText: payload });
  const approval = await waitForApproval();
  assert.equal(approval.kind, 'create');
  assert.equal(approval.recordTitle, 'Kadran Postgres');
  assert.deepEqual(approval.keys, ['username', 'password']);
  const approvalList = await serverApi('GET', '/api/bridge/approvals');
  assert.ok(!approvalList.raw.includes('generated-dummy-secret-777'), 'create approval list must not leak secret values');

  const claimed = await serverApi('POST', `/api/bridge/approvals/${approval.id}/approve`);
  assert.equal(claimed.status, 200);
  assert.equal(claimed.json.record.id, undefined, 'server must strip client-supplied id');
  assert.equal(claimed.json.record.password, 'generated-dummy-secret-777');

  const completed = await serverApi('POST', `/api/bridge/approvals/${approval.id}/complete`, {
    id: 'vynk_new_12345',
    title: 'Kadran Postgres',
    type: 'login'
  });
  assert.equal(completed.status, 200);

  const created = await createPromise;
  assert.equal(created.code, 0);
  assert.deepEqual(JSON.parse(created.stdout), {
    created: true,
    id: 'vynk_new_12345',
    title: 'Kadran Postgres',
    type: 'login'
  });
});
