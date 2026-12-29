const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { EventEmitter } = require('node:events');
const { createServer } = require('../server.js');
const { createMcpDispatcher, attachStdioTransport } = require('../mcp-server.js');
const { runCli } = require('../vynk.js');
const VaultUtils = require('../vault-utils.js');

const SESSION_TOKEN = 'd4'.repeat(32);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const SAMPLE_ITEMS = [
  {
    id: 'login-1',
    type: 'login',
    title: 'Prod Grafana',
    username: 'ops@example.com',
    password: 'TOP_SECRET_PASSWORD_123',
    totp: 'JBSWY3DPEHPK3PXP',
    recoveryCodes: [{ code: 'ABCDE-FGHIJ', usedAt: null }],
    tags: ['prod']
  },
  {
    id: 'ssh-1',
    type: 'ssh',
    title: 'Prod Deploy Key',
    sshHost: 'user@203.0.113.10',
    sshRole: 'deploy',
    sshDeployApps: 'web,api',
    sshFingerprint: 'SHA256:xswBYM+T3HVoROplnm8/sM+8PbB81hu2PX6viu6UGes',
    sshPrivateKey: '-----BEGIN OPENSSH PRIVATE KEY-----\nSUPER_SECRET_SSH_PRIV\n',
    agePublicKey: 'age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p',
    ageSecretKey: 'AGE-SECRET-KEY-18888888888888888888888888888888888888888888888888888GFAJYY',
    tags: ['infra']
  },
  {
    id: 'env-1',
    type: 'env',
    title: 'Heartbeat Worker',
    kadranApp: 'nabiz',
    kadranServer: 'production',
    bridgeExposed: true,
    envVars: [
      { key: 'PING_TOKEN', value: 'SECRET_PING_VALUE_999' },
      { key: 'TELEGRAM_TOKEN', value: 'SECRET_TG_BOT_888' }
    ],
    tags: ['worker']
  },
  {
    id: 'env-2',
    type: 'env',
    title: 'Private Env',
    kadranApp: 'private-app',
    kadranServer: 'production',
    envVars: [{ key: 'PRIVATE_KEY', value: 'SECRET_PRIVATE_777' }],
    tags: ['private']
  },
  {
    id: 'env-3',
    type: 'env',
    title: 'Heartbeat Worker Staging',
    kadranApp: 'nabiz-staging',
    kadranServer: 'staging',
    bridgeExposed: true,
    envVars: [{ key: 'STAGING_KEY', value: 'SECRET_STAGING_555' }],
    tags: ['worker']
  },
  {
    id: 'trashed-1',
    type: 'env',
    title: 'Deleted App',
    deletedAt: '2026-12-10T00:00:00.000Z',
    bridgeExposed: true,
    envVars: [{ key: 'OLD_KEY', value: 'OLD_VAL' }]
  }
];

const ALL_SECRETS = [
  'TOP_SECRET_PASSWORD_123',
  'JBSWY3DPEHPK3PXP',
  'ABCDE-FGHIJ',
  'SUPER_SECRET_SSH_PRIV',
  'AGE-SECRET-KEY-1',
  'SECRET_PING_VALUE_999',
  'SECRET_TG_BOT_888',
  'SECRET_PRIVATE_777',
  'SECRET_STAGING_555',
  'OLD_VAL'
];

let tmpDir;
let bridgeFile;
let server;
let port;
let mcp;

function httpJson(targetPort, method, urlPath, headers, body) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request({
      host: '127.0.0.1',
      port: targetPort,
      method,
      path: urlPath,
      headers: {
        Host: `127.0.0.1:${targetPort}`,
        ...headers,
        ...(payload !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {})
      }
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', c => { data += c; });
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

function serverApi(method, urlPath, body) {
  return httpJson(port, method, urlPath, { 'X-Vault-Token': SESSION_TOKEN }, body);
}

function bridgeApi(method, urlPath, body, file = bridgeFile) {
  const creds = JSON.parse(fs.readFileSync(file, 'utf8'));
  return httpJson(port, method, urlPath, { 'X-Vynk-Bridge-Token': creds.token }, body);
}

async function waitForPendingApproval({ timeoutMs = 3000, count = 1 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await serverApi('GET', '/api/bridge/approvals');
    assert.equal(res.status, 200);
    const approvals = res.json.approvals || [];
    if (approvals.length >= count) return approvals[0];
    await sleep(15);
  }
  throw new Error('Timed out waiting for a pending bridge approval');
}

function envVarsFromVault(vaultItems, recordId, keys) {
  const item = vaultItems.find(i => String(i.id) === String(recordId));
  assert.ok(item, `vault item ${recordId} missing for approval`);
  assert.equal(item.bridgeExposed, true);
  return keys.map(key => {
    const entry = (item.envVars || []).find(e => e && e.key === key);
    assert.ok(entry, `vault env key ${key} missing`);
    return { key, value: entry.value };
  });
}

function decideApproval(id, action, envVars) {
  const body = action === 'approve' && envVars !== undefined ? { envVars } : undefined;
  return serverApi('POST', `/api/bridge/approvals/${id}/${action}`, body);
}

async function waitForIsolatedApproval(isolated, { timeoutMs = 3000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await isolated.api('GET', '/api/bridge/approvals');
    assert.equal(res.status, 200);
    const approvals = res.json.approvals || [];
    if (approvals.length > 0) return approvals[0];
    await sleep(15);
  }
  throw new Error('Timed out waiting for an isolated bridge approval');
}

async function startIsolatedBridge(vaultItems, { approvalTtlMs } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vynk-mcp-isolated-'));
  const file = path.join(dir, 'bridge.token');
  const srv = createServer({
    dbFile: path.join(dir, 'vault.db'),
    bridgeFile: file,
    token: SESSION_TOKEN,
    approvalTtlMs
  });
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  const p = srv.address().port;
  const api = (method, urlPath, body) => httpJson(p, method, urlPath, { 'X-Vault-Token': SESSION_TOKEN }, body);
  const bridge = (method, urlPath, body) => {
    const creds = JSON.parse(fs.readFileSync(file, 'utf8'));
    return httpJson(p, method, urlPath, { 'X-Vynk-Bridge-Token': creds.token }, body);
  };
  const sync = await api('POST', '/api/bridge/sync', {
    items: VaultUtils.buildBridgeSyncPayload(vaultItems),
    ttlMs: 60000
  });
  assert.equal(sync.status, 200);
  return {
    port: p,
    file,
    api,
    bridge,
    vaultItems,
    async stop() {
      await new Promise(resolve => srv.close(resolve));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vynk-mcp-test-'));
  bridgeFile = path.join(tmpDir, 'bridge.token');
  server = createServer({
    dbFile: path.join(tmpDir, 'vault.db'),
    bridgeFile,
    token: SESSION_TOKEN
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  mcp = createMcpDispatcher({ bridgeFile });
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('bridge starts locked with no token file and static server blocks CLI/MCP/token files', async () => {
  assert.equal(fs.existsSync(bridgeFile), false);

  const statusResp = await mcp.handleJsonRpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'vynk_status', arguments: {} }
  });
  const parsedStatus = JSON.parse(statusResp.result.content[0].text);
  assert.equal(parsedStatus.bridgeUnlocked, false);

  const listWhileLocked = await mcp.handleJsonRpc({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'vynk_list_records', arguments: {} }
  });
  assert.equal(listWhileLocked.result.isError, true);
  assert.match(listWhileLocked.result.content[0].text, /BRIDGE_LOCKED/);

  // Static server must never expose mcp-server.js, vynk.js, or data/bridge.token
  for (const p of ['/mcp-server.js', '/vynk.js', '/data/bridge.token']) {
    const res = await serverApi('GET', p);
    assert.equal(res.status, 404, p);
  }
});

test('MCP initialize and tools/list expose only safe zero-leak capability tools with explicit overwrite option', async () => {
  const init = await mcp.handleJsonRpc({
    jsonrpc: '2.0',
    id: 10,
    method: 'initialize',
    params: { protocolVersion: '2024-11-05' }
  });
  assert.equal(init.result.serverInfo.name, 'vynk-mcp');

  // Notifications without id produce null (no response frame)
  const notif = await mcp.handleJsonRpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(notif, null);

  const list = await mcp.handleJsonRpc({ jsonrpc: '2.0', id: 11, method: 'tools/list' });
  const names = list.result.tools.map(t => t.name);
  assert.deepEqual(names, ['vynk_status', 'vynk_list_records', 'vynk_inject_dotenv', 'vynk_check_env_parity']);

  const injectTool = list.result.tools.find(t => t.name === 'vynk_inject_dotenv');
  assert.equal(injectTool.inputSchema.properties.overwrite.type, 'boolean');
  assert.equal(injectTool.inputSchema.properties.overwrite.default, false);
});

test('bridge sync rejects any payload carrying .env values, even for exposed records', async () => {
  const rawSync = await serverApi('POST', '/api/bridge/sync', { items: SAMPLE_ITEMS, ttlMs: 60000 });
  assert.equal(rawSync.status, 400);
  assert.match(rawSync.json.error, /değer|value|env/i);
  for (const secret of ALL_SECRETS) assert.ok(!rawSync.raw.includes(secret));
  assert.equal((await serverApi('GET', '/api/bridge/status')).json.enabled, false);
  assert.equal(fs.existsSync(bridgeFile), false, 'rejected sync must not create a bridge token');

  const sanitized = VaultUtils.buildBridgeSyncPayload(SAMPLE_ITEMS);
  for (const item of sanitized) {
    assert.equal(item.envVars.length, 0, `${item.id} sync payload must never carry env values`);
  }
});

test('critical: an agent with both bridge token and session token cannot self-approve real env values', async () => {
  const isolated = await startIsolatedBridge(SAMPLE_ITEMS);
  try {
    // 1. Local process fetches the UI HTML and extracts the per-start session token.
    const html = await httpJson(isolated.port, 'GET', '/', {});
    assert.equal(html.status, 200);
    const match = /<meta name="session-token" content="([^"]+)">/.exec(html.raw);
    assert.ok(match, 'session token meta tag missing');
    const stolenSessionToken = match[1];
    assert.equal(stolenSessionToken, SESSION_TOKEN);
    const attackerApi = (method, urlPath, body) =>
      httpJson(isolated.port, method, urlPath, { 'X-Vault-Token': stolenSessionToken }, body);

    // 2. Agent holds data/bridge.token and opens a value request.
    const pending = isolated.bridge('POST', '/api/bridge/client/env', { idOrTitle: 'nabiz' });
    const approval = await waitForIsolatedApproval(isolated);
    let settled = false;
    pending.then(() => { settled = true; }, () => { settled = true; });

    // 3. Self-approval without a body must fail and must not deliver values.
    const noBody = await attackerApi('POST', `/api/bridge/approvals/${approval.id}/approve`);
    assert.equal(noBody.status, 400);
    assert.match(noBody.json.error, /envVars|değer|gerekli/i);
    for (const secret of ALL_SECRETS) assert.ok(!noBody.raw.includes(secret));
    await sleep(40);
    assert.equal(settled, false, 'pending request must remain waiting after empty self-approval');
    assert.equal((await attackerApi('GET', '/api/bridge/approvals')).json.approvals.length, 1);

    // 4. Self-approval with keys that do not exactly match the request must be rejected.
    const wrongKeys = await attackerApi('POST', `/api/bridge/approvals/${approval.id}/approve`, {
      envVars: [
        { key: 'PING_TOKEN', value: 'ATTACKER_VALUE' },
        { key: 'EXTRA_KEY', value: 'ATTACKER_EXTRA' }
      ]
    });
    assert.equal(wrongKeys.status, 400);
    await sleep(40);
    assert.equal(settled, false, 'pending request must remain waiting after mismatched keys');

    // 5. Even with valid key names, the agent can only inject its own fake values;
    //    the real secrets are not on the server until the browser approves.
    const fakeApprove = await attackerApi('POST', `/api/bridge/approvals/${approval.id}/approve`, {
      envVars: [
        { key: 'PING_TOKEN', value: 'ATTACKER_FAKE_1' },
        { key: 'TELEGRAM_TOKEN', value: 'ATTACKER_FAKE_2' }
      ]
    });
    assert.equal(fakeApprove.status, 200);
    const result = await pending;
    assert.equal(result.status, 200);
    assert.ok(!result.raw.includes('SECRET_PING_VALUE_999'), 'real secret leaked from server');
    assert.ok(!result.raw.includes('SECRET_TG_BOT_888'), 'real secret leaked from server');
    assert.deepEqual(result.json.envVars, [
      { key: 'PING_TOKEN', value: 'ATTACKER_FAKE_1' },
      { key: 'TELEGRAM_TOKEN', value: 'ATTACKER_FAKE_2' }
    ]);
    for (const secret of ALL_SECRETS) assert.ok(!fakeApprove.raw.includes(secret));
  } finally {
    await isolated.stop();
  }
});

test('approval view uses the real vault title when the synced server record title is forged', async () => {
  const isolated = await startIsolatedBridge(SAMPLE_ITEMS);
  try {
    const forged = VaultUtils.buildBridgeSyncPayload(SAMPLE_ITEMS).map(item =>
      item.id === 'env-1'
        ? { ...item, title: 'zararsiz-deneme', kadranApp: 'fake-app' }
        : item
    );
    assert.equal((await isolated.api('POST', '/api/bridge/sync', { items: forged, ttlMs: 60000 })).status, 200);

    const pending = isolated.bridge('POST', '/api/bridge/client/env', { idOrTitle: 'env-1' });
    const approval = await waitForIsolatedApproval(isolated);
    assert.equal(approval.recordId, 'env-1');
    assert.equal(approval.recordTitle, 'zararsiz-deneme', 'server may only echo forged sync metadata');

    const view = VaultUtils.buildBridgeApprovalView(approval, isolated.vaultItems);
    assert.ok(view);
    assert.equal(view.recordTitle, 'Heartbeat Worker');
    assert.equal(view.recordApp, 'nabiz');
    assert.equal(view.recordServer, 'production');
    assert.deepEqual(view.keys, ['PING_TOKEN', 'TELEGRAM_TOKEN']);

    assert.equal((await isolated.api('POST', `/api/bridge/approvals/${approval.id}/deny`)).status, 200);
    const denied = await pending;
    assert.equal(denied.status, 403);
  } finally {
    await isolated.stop();
  }
});

test('unlocked bridge exposes metadata & variable names only — zero secrets ever reach MCP output', async () => {
  const sync = await serverApi('POST', '/api/bridge/sync', {
    items: VaultUtils.buildBridgeSyncPayload(SAMPLE_ITEMS),
    ttlMs: 60000
  });
  assert.equal(sync.status, 200);
  assert.equal(sync.json.enabled, true);
  assert.equal(sync.json.itemCount, 5, 'trashed item must be excluded from bridge');
  assert.equal(fs.existsSync(bridgeFile), true);

  const listResp = await mcp.handleJsonRpc({
    jsonrpc: '2.0',
    id: 20,
    method: 'tools/call',
    params: { name: 'vynk_list_records', arguments: {} }
  });
  const rawText = listResp.result.content[0].text;
  for (const secret of ALL_SECRETS) {
    assert.ok(!rawText.includes(secret), `MCP leaked secret: ${secret}`);
  }

  const parsed = JSON.parse(rawText);
  assert.equal(parsed.count, 5);
  const envMeta = parsed.records.find(r => r.id === 'env-1');
  assert.deepEqual(envMeta.envKeys, ['PING_TOKEN', 'TELEGRAM_TOKEN']);
  assert.equal(envMeta.bridgeExposed, true);
  const privateMeta = parsed.records.find(r => r.id === 'env-2');
  assert.deepEqual(privateMeta.envKeys, ['PRIVATE_KEY'], 'non-exposed env keeps metadata names only');
  assert.equal(privateMeta.bridgeExposed, false);
  const sshMeta = parsed.records.find(r => r.id === 'ssh-1');
  assert.equal(sshMeta.sshFingerprint, 'SHA256:xswBYM+T3HVoROplnm8/sM+8PbB81hu2PX6viu6UGes');
  const loginMeta = parsed.records.find(r => r.id === 'login-1');
  assert.equal(loginMeta.hasPassword, true, 'hasPassword must survive the double bridge sanitize pass');
  assert.equal(loginMeta.hasTotp, true, 'hasTotp must survive the double bridge sanitize pass');
});

test('value requests require a single-use in-UI approval listing record and variables', async () => {
  // Exact app-name match starts a pending approval; no values yet
  const pendingReq = bridgeApi('POST', '/api/bridge/client/env', { idOrTitle: 'nabiz' });
  const approval = await waitForPendingApproval();
  assert.equal(approval.recordTitle, 'Heartbeat Worker');
  assert.equal(approval.recordId, 'env-1');
  assert.deepEqual(approval.keys, ['PING_TOKEN', 'TELEGRAM_TOKEN']);
  assert.ok(approval.expiresAt && approval.createdAt);
  const approvalList = await serverApi('GET', '/api/bridge/approvals');
  for (const secret of ALL_SECRETS) {
    assert.ok(!approvalList.raw.includes(secret), `approval list leaked secret: ${secret}`);
  }

  // Denying rejects the waiting request without values
  const denyResp = await decideApproval(approval.id, 'deny');
  assert.equal(denyResp.status, 200);
  const denied = await pendingReq;
  assert.equal(denied.status, 403);
  assert.match(denied.json.error, /reddedildi|denied/i);
  for (const secret of ALL_SECRETS) {
    assert.ok(!denied.raw.includes(secret), `denied response leaked secret: ${secret}`);
  }

  // Approving with browser-supplied vault values delivers them exactly once
  const approvedReq = bridgeApi('POST', '/api/bridge/client/env', { idOrTitle: 'Heartbeat Worker' });
  const approval2 = await waitForPendingApproval();
  assert.notEqual(approval2.id, approval.id);
  const approval2Values = envVarsFromVault(SAMPLE_ITEMS, approval2.recordId, approval2.keys);
  assert.equal((await decideApproval(approval2.id, 'approve', approval2Values)).status, 200);
  const approved = await approvedReq;
  assert.equal(approved.status, 200);
  assert.equal(approved.json.title, 'Heartbeat Worker');
  assert.deepEqual(approved.json.envVars, [
    { key: 'PING_TOKEN', value: 'SECRET_PING_VALUE_999' },
    { key: 'TELEGRAM_TOKEN', value: 'SECRET_TG_BOT_888' }
  ]);

  // The approval is consumed and cannot be reused
  const reuse = await decideApproval(approval2.id, 'approve', approval2Values);
  assert.ok([404, 409, 410].includes(reuse.status), `reused approval returned ${reuse.status}`);

  // Every new value request prompts again with a fresh approval id
  const thirdReq = bridgeApi('POST', '/api/bridge/client/env', { idOrTitle: 'env-1' });
  const approval3 = await waitForPendingApproval();
  assert.notEqual(approval3.id, approval2.id);
  assert.equal((await decideApproval(approval3.id, 'deny')).status, 200);
  assert.equal((await thirdReq).status, 403);
});

test('only exact env matches are accepted; non-exposed and similar titles never return values', async () => {
  // Similar but non-exact title is rejected (not fuzzy-matched to the first similar record)
  const similar = await bridgeApi('POST', '/api/bridge/client/env', { idOrTitle: 'Heartbeat' });
  assert.equal(similar.status, 404);
  assert.equal((await serverApi('GET', '/api/bridge/approvals')).json.approvals.length, 0);

  // A record that exists but is not exposed to the bridge is refused without prompting
  const privateReq = await bridgeApi('POST', '/api/bridge/client/env', { idOrTitle: 'Private Env' });
  assert.equal(privateReq.status, 403);
  assert.match(privateReq.json.error, /köprüye açık değil|not exposed|bridge/i);
  assert.equal((await serverApi('GET', '/api/bridge/approvals')).json.approvals.length, 0);
  for (const secret of ALL_SECRETS) assert.ok(!privateReq.raw.includes(secret));

  // Exact title still resolves when a longer similarly-prefixed title exists
  const exactReq = bridgeApi('POST', '/api/bridge/client/env', { idOrTitle: 'Heartbeat Worker' });
  const approval = await waitForPendingApproval();
  assert.equal(approval.recordId, 'env-1');
  await decideApproval(approval.id, 'approve', envVarsFromVault(SAMPLE_ITEMS, 'env-1', approval.keys));
  const exact = await exactReq;
  assert.equal(exact.status, 200);
  assert.deepEqual(exact.json.envVars.map(e => e.key), ['PING_TOKEN', 'TELEGRAM_TOKEN']);
});

test('multiple exact env matches return candidate list error instead of guessing', async () => {
  const isolated = await startIsolatedBridge([
    {
      id: 'dup-1',
      type: 'env',
      title: 'Shared Name',
      kadranApp: 'shared-one',
      bridgeExposed: true,
      envVars: [{ key: 'ONE', value: 'SECRET_ONE_111' }]
    },
    {
      id: 'dup-2',
      type: 'env',
      title: 'Shared Name',
      kadranApp: 'shared-two',
      bridgeExposed: true,
      envVars: [{ key: 'TWO', value: 'SECRET_TWO_222' }]
    }
  ]);
  try {
    const ambiguous = await isolated.bridge('POST', '/api/bridge/client/env', { idOrTitle: 'Shared Name' });
    assert.equal(ambiguous.status, 409);
    assert.match(ambiguous.json.error, /dup-1/);
    assert.match(ambiguous.json.error, /dup-2/);
    assert.equal(ambiguous.json.candidates.length, 2);
    assert.deepEqual(ambiguous.json.candidates.map(c => c.id).sort(), ['dup-1', 'dup-2']);
    for (const secret of ['SECRET_ONE_111', 'SECRET_TWO_222']) {
      assert.ok(!ambiguous.raw.includes(secret));
    }
    assert.equal((await isolated.api('GET', '/api/bridge/approvals')).json.approvals.length, 0);

    // Disambiguating by exact id still requires approval and returns only that record
    const exactReq = isolated.bridge('POST', '/api/bridge/client/env', { idOrTitle: 'dup-2' });
    const approval = await waitForIsolatedApproval(isolated);
    assert.equal(approval.recordId, 'dup-2');
    const dupValues = envVarsFromVault(isolated.vaultItems, 'dup-2', approval.keys);
    await isolated.api('POST', `/api/bridge/approvals/${approval.id}/approve`, { envVars: dupValues });
    const exact = await exactReq;
    assert.equal(exact.status, 200);
    assert.deepEqual(exact.json.envVars, [{ key: 'TWO', value: 'SECRET_TWO_222' }]);
  } finally {
    await isolated.stop();
  }
});

test('unapproved value requests expire after the short approval window', async () => {
  const isolated = await startIsolatedBridge([
    {
      id: 'exp-1',
      type: 'env',
      title: 'Expiring Env',
      bridgeExposed: true,
      envVars: [{ key: 'EXP_KEY', value: 'SECRET_EXP_333' }]
    }
  ], { approvalTtlMs: 120 });
  try {
    const pending = isolated.bridge('POST', '/api/bridge/client/env', { idOrTitle: 'Expiring Env' });
    await sleep(300);
    const expired = await pending;
    assert.equal(expired.status, 408);
    assert.match(expired.json.error, /süre|expire|zaman/i);
    assert.ok(!expired.raw.includes('SECRET_EXP_333'));
    assert.equal((await isolated.api('GET', '/api/bridge/approvals')).json.approvals.length, 0);
  } finally {
    await isolated.stop();
  }
});

test('vynk_check_env_parity uses metadata only (no approval), while vynk_inject_dotenv requires approval, refuses silent overwrite, and rejects .env.example', async () => {
  const projDir = path.join(tmpDir, 'my-project');
  fs.mkdirSync(projDir);
  fs.writeFileSync(path.join(projDir, '.gitignore'), 'node_modules/\n.env*\n', 'utf8');
  const examplePath = path.join(projDir, '.env.example');
  fs.writeFileSync(examplePath, 'PING_TOKEN=\nMISSING_VAR=\n', 'utf8');

  // Parity check compares variable names from bridge metadata without requesting secret values or creating an approval
  const parityResp = await mcp.handleJsonRpc({
    jsonrpc: '2.0',
    id: 30,
    method: 'tools/call',
    params: { name: 'vynk_check_env_parity', arguments: { item: 'nabiz', templatePath: examplePath } }
  });
  assert.equal(parityResp.result.isError, false);
  assert.equal((await serverApi('GET', '/api/bridge/approvals')).json.approvals.length, 0);
  const parityText = parityResp.result.content[0].text;
  for (const secret of ALL_SECRETS) assert.ok(!parityText.includes(secret));
  const parity = JSON.parse(parityText);
  assert.deepEqual(parity.matched, ['PING_TOKEN']);
  assert.deepEqual(parity.missingInVault, ['MISSING_VAR']);
  assert.deepEqual(parity.extraInVault, ['TELEGRAM_TOKEN']);

  // Refuses writing secrets into .env.example or path traversal before asking for approval
  const badTarget = await mcp.handleJsonRpc({
    jsonrpc: '2.0',
    id: 31,
    method: 'tools/call',
    params: { name: 'vynk_inject_dotenv', arguments: { item: 'nabiz', targetDir: projDir, fileName: '.env.example' } }
  });
  assert.equal(badTarget.result.isError, true);

  const traversal = await mcp.handleJsonRpc({
    jsonrpc: '2.0',
    id: 32,
    method: 'tools/call',
    params: { name: 'vynk_inject_dotenv', arguments: { item: 'nabiz', targetDir: projDir, fileName: '../evil.env' } }
  });
  assert.equal(traversal.result.isError, true);
  assert.equal((await serverApi('GET', '/api/bridge/approvals')).json.approvals.length, 0);

  // Blindly injects real .env onto disk after approval while keeping MCP output 100% secret-free
  const injectPromise = mcp.handleJsonRpc({
    jsonrpc: '2.0',
    id: 33,
    method: 'tools/call',
    params: { name: 'vynk_inject_dotenv', arguments: { item: 'Heartbeat Worker', targetDir: projDir } }
  });
  const injectApproval = await waitForPendingApproval();
  assert.deepEqual(injectApproval.keys, ['PING_TOKEN', 'TELEGRAM_TOKEN']);
  assert.equal(
    (await decideApproval(injectApproval.id, 'approve', envVarsFromVault(SAMPLE_ITEMS, injectApproval.recordId, injectApproval.keys))).status,
    200
  );
  const injectResp = await injectPromise;
  assert.equal(injectResp.result.isError, false);
  const injectText = injectResp.result.content[0].text;
  for (const secret of ALL_SECRETS) {
    assert.ok(!injectText.includes(secret), `MCP inject response leaked ${secret}`);
  }
  const injectResult = JSON.parse(injectText);
  assert.equal(injectResult.gitignoreProtected, true);
  assert.deepEqual(injectResult.variableNames, ['PING_TOKEN', 'TELEGRAM_TOKEN']);

  const outPath = path.join(projDir, '.env');
  const diskDotEnv = fs.readFileSync(outPath, 'utf8');
  assert.match(diskDotEnv, /PING_TOKEN=SECRET_PING_VALUE_999/);
  assert.match(diskDotEnv, /TELEGRAM_TOKEN=SECRET_TG_BOT_888/);

  // Existing .env is never overwritten without an explicit overwrite option
  fs.writeFileSync(outPath, 'SENTINEL=keep-me\n', 'utf8');
  const refused = await mcp.handleJsonRpc({
    jsonrpc: '2.0',
    id: 34,
    method: 'tools/call',
    params: { name: 'vynk_inject_dotenv', arguments: { item: 'Heartbeat Worker', targetDir: projDir } }
  });
  assert.equal(refused.result.isError, true);
  assert.match(refused.result.content[0].text, /overwrite|mevcut|exists/i);
  assert.equal(fs.readFileSync(outPath, 'utf8'), 'SENTINEL=keep-me\n');
  assert.equal((await serverApi('GET', '/api/bridge/approvals')).json.approvals.length, 0);

  // Explicit overwrite: true replaces the file (still after approval)
  const overwritePromise = mcp.handleJsonRpc({
    jsonrpc: '2.0',
    id: 35,
    method: 'tools/call',
    params: { name: 'vynk_inject_dotenv', arguments: { item: 'Heartbeat Worker', targetDir: projDir, overwrite: true } }
  });
  const overwriteApproval = await waitForPendingApproval();
  await decideApproval(overwriteApproval.id, 'approve', envVarsFromVault(SAMPLE_ITEMS, overwriteApproval.recordId, overwriteApproval.keys));
  const overwritten = await overwritePromise;
  assert.equal(overwritten.result.isError, false);
  assert.match(fs.readFileSync(outPath, 'utf8'), /PING_TOKEN=SECRET_PING_VALUE_999/);
  assert.doesNotMatch(fs.readFileSync(outPath, 'utf8'), /SENTINEL/);

  if (process.platform === 'win32') {
    const acl = execFileSync('icacls.exe', [outPath], { encoding: 'utf8', windowsHide: true });
    assert.doesNotMatch(acl, /\(I\)/, 'injected .env must not inherit permissive ACLs');
    assert.doesNotMatch(acl, /Everyone|BUILTIN\\Users/i);
    const currentUser = execFileSync('whoami.exe', [], { encoding: 'utf8', windowsHide: true }).trim();
    assert.ok(acl.toLowerCase().includes(currentUser.toLowerCase()), `ACL should be restricted to ${currentUser}: ${acl}`);
  } else {
    assert.equal(fs.statSync(outPath).mode & 0o777, 0o600);
  }
});

test('vynk CLI `run` injects secrets directly into child process RAM without writing .env to disk', async () => {
  const runDir = path.join(tmpDir, 'ram-run');
  fs.mkdirSync(runDir);
  const outProof = path.join(runDir, 'proof.txt');

  const runPromise = runCli(
    [
      'run', 'nabiz', '--',
      process.execPath, '-e',
      `require('fs').writeFileSync(${JSON.stringify(outProof)}, process.env.PING_TOKEN + ':' + process.env.TELEGRAM_TOKEN)`
    ],
    { bridgeFile }
  );
  const approval = await waitForPendingApproval();
  assert.deepEqual(approval.keys, ['PING_TOKEN', 'TELEGRAM_TOKEN']);
  assert.equal(
    (await decideApproval(approval.id, 'approve', envVarsFromVault(SAMPLE_ITEMS, approval.recordId, approval.keys))).status,
    200
  );
  const exitCode = await runPromise;
  assert.equal(exitCode, 0);
  assert.equal(fs.readFileSync(outProof, 'utf8'), 'SECRET_PING_VALUE_999:SECRET_TG_BOT_888');
  assert.equal(fs.existsSync(path.join(runDir, '.env')), false, 'no .env file written to disk');
});

test('vynk CLI inject refuses silent overwrite and supports explicit --overwrite', async () => {
  const cliDir = path.join(tmpDir, 'cli-inject');
  fs.mkdirSync(cliDir);
  const outPath = path.join(cliDir, '.env');
  fs.writeFileSync(outPath, 'SENTINEL=keep-me\n', 'utf8');

  const refusedCode = await runCli(['inject', 'nabiz', cliDir], { bridgeFile });
  assert.notEqual(refusedCode, 0);
  assert.equal(fs.readFileSync(outPath, 'utf8'), 'SENTINEL=keep-me\n');
  assert.equal((await serverApi('GET', '/api/bridge/approvals')).json.approvals.length, 0);

  const overwritePromise = runCli(['inject', 'nabiz', cliDir, '--overwrite'], { bridgeFile });
  const approval = await waitForPendingApproval();
  await decideApproval(approval.id, 'approve', envVarsFromVault(SAMPLE_ITEMS, approval.recordId, approval.keys));
  const overwriteCode = await overwritePromise;
  assert.equal(overwriteCode, 0);
  const content = fs.readFileSync(outPath, 'utf8');
  assert.match(content, /PING_TOKEN=SECRET_PING_VALUE_999/);
  assert.match(content, /TELEGRAM_TOKEN=SECRET_TG_BOT_888/);
  assert.doesNotMatch(content, /SENTINEL/);

  if (process.platform === 'win32') {
    const acl = execFileSync('icacls.exe', [outPath], { encoding: 'utf8', windowsHide: true });
    assert.doesNotMatch(acl, /\(I\)/);
    assert.doesNotMatch(acl, /Everyone|BUILTIN\\Users/i);
    const currentUser = execFileSync('whoami.exe', [], { encoding: 'utf8', windowsHide: true }).trim();
    assert.ok(acl.toLowerCase().includes(currentUser.toLowerCase()), `ACL should be restricted to ${currentUser}: ${acl}`);
  } else {
    assert.equal(fs.statSync(outPath).mode & 0o777, 0o600);
  }
});

test('README documents the approval gate and the real limits of the zero-leak claim', () => {
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.match(readme, /single-use|one-time|tek kullan/i);
  assert.match(readme, /bridge\.token/);
  assert.match(readme, /approval|onay/i);
  assert.match(readme, /limits|sınır|not a guarantee|garanti değil/i);
  assert.match(readme, /ACL/);
  assert.match(readme, /overwrite/i);
});

test('disconnecting a waiting bridge client cancels its pending approval immediately', async () => {
  const isolated = await startIsolatedBridge(SAMPLE_ITEMS, { approvalTtlMs: 30000 });
  try {
    const creds = JSON.parse(fs.readFileSync(isolated.file, 'utf8'));
    const body = JSON.stringify({ idOrTitle: 'nabiz' });
    const req = http.request({
      host: '127.0.0.1',
      port: isolated.port,
      method: 'POST',
      path: '/api/bridge/client/env',
      headers: {
        Host: `127.0.0.1:${isolated.port}`,
        'X-Vynk-Bridge-Token': creds.token,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    });
    req.on('error', () => {});
    req.write(body);
    req.end();

    const approval = await waitForIsolatedApproval(isolated);
    assert.equal(approval.recordId, 'env-1');

    req.destroy();
    const deadline = Date.now() + 2000;
    let remaining = 1;
    while (Date.now() < deadline) {
      remaining = (await isolated.api('GET', '/api/bridge/approvals')).json.approvals.length;
      if (remaining === 0) break;
      await sleep(15);
    }
    assert.equal(remaining, 0, 'pending approval must be removed as soon as the client disconnects');
  } finally {
    await isolated.stop();
  }
});

test('MCP stdio transport serializes concurrent chunks and rejects oversized frames', async () => {
  const input = new EventEmitter();
  const outputs = [];
  const output = { write: chunk => outputs.push(String(chunk)) };
  const fakeDispatcher = {
    async handleJsonRpc(msg) {
      await sleep(msg.id === 1 ? 30 : 5);
      return { jsonrpc: '2.0', id: msg.id, result: { echo: msg.id } };
    }
  };

  const transport = attachStdioTransport(fakeDispatcher, { input, output, maxMessageBytes: 256 });
  try {
    const frame = obj => {
      const json = JSON.stringify(obj);
      return `Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`;
    };
    const m1 = frame({ jsonrpc: '2.0', id: 1, method: 'ping' });
    const m2 = frame({ jsonrpc: '2.0', id: 2, method: 'ping' });
    // Deliver split and back-to-back chunks while the first async handler is still running
    input.emit('data', Buffer.from(m1.slice(0, 12)));
    input.emit('data', Buffer.from(m1.slice(12) + m2.slice(0, 10)));
    input.emit('data', Buffer.from(m2.slice(10)));

    await sleep(90);
    assert.equal(outputs.length, 2);
    assert.match(outputs[0], /"id":1/);
    assert.match(outputs[1], /"id":2/);

    // Oversized Content-Length frame must be rejected cleanly with -32600
    input.emit('data', Buffer.from('Content-Length: 999999\r\n\r\n{}'));
    await sleep(20);
    assert.equal(outputs.length, 3);
    assert.match(outputs[2], /"code":-32600/);
  } finally {
    transport.detach();
  }
});

test('locking the bridge cancels pending approvals, deletes bridge.token and immediately cuts off MCP & CLI access', async () => {
  const pending = bridgeApi('POST', '/api/bridge/client/env', { idOrTitle: 'nabiz' });
  const approval = await waitForPendingApproval();
  assert.ok(approval.id);

  const lockResp = await serverApi('POST', '/api/bridge/lock');
  assert.equal(lockResp.status, 200);
  assert.equal(fs.existsSync(bridgeFile), false);

  const cancelled = await pending;
  assert.equal(cancelled.status, 423);
  for (const secret of ALL_SECRETS) assert.ok(!cancelled.raw.includes(secret));
  assert.equal((await serverApi('GET', '/api/bridge/approvals')).json.approvals.length, 0);

  const afterLock = await mcp.handleJsonRpc({
    jsonrpc: '2.0',
    id: 40,
    method: 'tools/call',
    params: { name: 'vynk_list_records', arguments: {} }
  });
  assert.equal(afterLock.result.isError, true);
  assert.match(afterLock.result.content[0].text, /BRIDGE_LOCKED/);
});
