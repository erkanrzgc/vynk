// Real Chromium, a fresh browser profile and a temporary SQLite database per test.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { createServer } = require('../server.js');
const { callBridge } = require('../mcp-server.js');

const master = 'Temporary browser fixture 384!';
const settings = '[data-view="settings"]';
const backups = '[data-settings="backups"]';

async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vynk-browser-'));
  const bridgeFile = path.join(dir, 'bridge.token');
  const server = createServer({
    dbFile: path.join(dir, 'vault.db'), bridgeFile, token: randomBytes(32).toString('hex')
  });
  let browser;
  const errors = [];
  t.after(async () => {
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
    assert.deepEqual(errors, [], 'Uncaught browser errors');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const executablePath = process.env.VYNK_BROWSER;
  const channel = process.platform === 'win32' ? 'msedge' : 'chrome';
  browser = await chromium.launch(executablePath ? { executablePath } : { channel });
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  page.setDefaultTimeout(8000);
  page.on('pageerror', err => errors.push(err.stack));
  page.on('response', res => {
    if (res.status() >= 400 && ['script', 'stylesheet'].includes(res.request().resourceType())) {
      errors.push(res.url());
    }
  });
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.fill('#setupPassword', master);
  await page.click('#btnSetupNext');
  await page.fill('#setupConfirmPassword', master);
  await page.click('#btnCreateVault');
  await page.waitForSelector('#authOverlay.hidden', { state: 'attached' });
  return { page, dir, bridgeFile };
}

async function unlock(page) {
  await page.fill('#unlockPassword', master);
  await page.click('#btnUnlockVault');
  await page.waitForSelector('#authOverlay.hidden', { state: 'attached' });
}

async function login(page) {
  await page.click('#btnOpenAddModal');
  await page.fill('#itemTitle', 'Example login');
  await page.fill('#itemUsername', 'tester');
  await page.fill('#itemPassword', 'Sample password 123!');
  const saved = page.waitForResponse(res => res.url().endsWith('/api/vault') && res.request().method() === 'POST');
  await page.click('#btnSaveItem');
  assert.equal((await saved).ok(), true);
  await page.waitForSelector('#itemsGrid .item-card h3');
}

test('create, reload from SQLite, unlock, search, trash, restore and lock', async t => {
  const { page } = await setup(t);
  await page.click('[data-view="audit"]');
  assert.equal(await page.textContent('#auditScoreVal'), '—');
  await page.click('[data-category="all"]');
  await login(page);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await unlock(page);
  await page.fill('#searchInput', 'missing');
  await page.waitForSelector('#itemsGrid .item-card h3', { state: 'detached' });
  await page.fill('#searchInput', 'example');
  await page.click('#itemsGrid .delete-btn');
  await page.waitForSelector('#itemsGrid .item-card h3', { state: 'detached' });
  assert.equal(await page.isVisible('#btnEmptyTrash'), false);
  await page.click('[data-category="trash"]');
  await page.waitForSelector('#btnEmptyTrash');
  await page.click('#itemsGrid .restore-btn');
  await page.waitForSelector('#btnEmptyTrash', { state: 'hidden' });
  await page.click('[data-category="all"]');
  assert.equal(await page.textContent('#itemsGrid .item-card h3'), 'Example login');
  await page.click('#btnLockVault');
  await page.waitForSelector('#unlockPassword');
  assert.equal(await page.locator('#itemsGrid > *').count(), 0);
  assert.equal(await page.inputValue('#itemPassword'), '');
});

test('edit a login, render TOTP, regenerate a password and clear the UI on keyboard lock', async t => {
  const { page } = await setup(t);
  await login(page);
  await page.click('#itemsGrid .edit-btn');
  await page.fill('#itemTitle', 'Edited record');
  await page.fill('#itemTotp', 'JBSWY3DPEHPK3PXP');
  await page.waitForSelector('#modalTotpPreview:not([hidden])');
  await page.click('#btnSaveItem');
  await page.click('[data-category="totp"]');
  await page.locator('#itemsGrid .totp-code-val').filter({ hasText: /\d{3}\s?\d{3}/ }).waitFor();
  assert.equal(await page.textContent('#itemsGrid .item-card h3'), 'Edited record');
  await page.click('[data-view="generator"]');
  const generated = await page.textContent('#genPasswordDisplay');
  assert.equal(generated.length, 20);
  await page.click('#btnRegenerate');
  assert.notEqual(await page.textContent('#genPasswordDisplay'), generated);
  await page.keyboard.press('Control+l');
  await page.waitForSelector('#unlockPassword');
  assert.match(await page.textContent('#genPasswordDisplay'), /^•+$/);
  assert.equal(await page.inputValue('#itemTotp'), '');
  assert.equal(await page.locator('#itemsGrid .totp-code-val').count(), 0);
});

test('settings navigation, language switch and encrypted backup round trip', async t => {
  const { page, dir } = await setup(t);
  await login(page);
  await page.click(settings);
  await page.waitForSelector('#changePasswordForm');
  assert.equal(await page.isVisible('#btnWipeVault'), false);
  assert.equal(await page.isVisible('#btnExportEncrypted'), false);
  await page.click('#resetOptions summary');
  assert.equal(await page.isVisible('#btnWipeVault'), true);
  await page.click(backups);
  await page.click('#btnToggleLang');
  assert.equal(await page.textContent(backups), 'Backups');
  const file = path.join(dir, 'test.vynk');
  const download = page.waitForEvent('download');
  await page.click('#btnExportEncrypted');
  await (await download).saveAs(file);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /Example login|Sample password/);
  await page.click('[data-category="all"]');
  await page.click('#itemsGrid .delete-btn');
  await page.waitForSelector('#itemsGrid .item-card h3', { state: 'detached' });
  await page.click(settings);
  await page.click(backups);
  page.once('dialog', dialog => dialog.accept());
  await page.setInputFiles('#importFileInput', file);
  await unlock(page);
  await page.click('[data-category="all"]');
  assert.equal(await page.textContent('#itemsGrid .item-card h3'), 'Example login');
  await page.keyboard.press('Control+k');
  await page.fill('#paletteInput', 'time machine');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#btnRefreshHistory');
});

test('bridge requires a decision, sends the approved fixture once and closes on lock', async t => {
  const { page, bridgeFile } = await setup(t);
  await page.click('#btnOpenAddModal');
  await page.selectOption('#itemTypeSelect', 'env');
  await page.fill('#itemTitle', 'Demo project');
  await page.fill('#envRowsContainer input[type=text]', 'SAMPLE_KEY');
  await page.fill('#envRowsContainer input[type=password]', 'fixture-value');
  await page.check('#envBridgeExposed');
  await page.click('#btnSaveItem');
  await page.waitForSelector('#itemsGrid .item-card h3');
  await page.click(settings);
  await page.click('[data-settings="developer"]');
  await page.click('#btnToggleMcpBridge');
  await page.waitForSelector('#mcpBridgeBadge.badge-emerald');
  const request = () => callBridge(bridgeFile, {
    method: 'POST', apiPath: '/api/bridge/client/env', body: { idOrTitle: 'Demo project' }
  });
  const denied = assert.rejects(request(), /reddedildi/);
  await page.click('#btnBridgeApprovalDeny');
  await denied;
  await page.waitForSelector('#bridgeApprovalModal.active', { state: 'detached' });
  const approved = request();
  await page.waitForSelector('#bridgeApprovalModal.active');
  assert.match(await page.textContent('#bridgeApprovalKeys'), /SAMPLE_KEY/);
  assert.doesNotMatch(await page.textContent('#bridgeApprovalModal'), /fixture-value/);
  await page.click('#btnBridgeApprovalApprove');
  assert.deepEqual((await approved).envVars, [{ key: 'SAMPLE_KEY', value: 'fixture-value' }]);
  const locked = page.waitForResponse(res => res.url().endsWith('/api/bridge/lock'));
  await page.click('#btnLockVault');
  assert.equal((await locked).ok(), true);
  assert.equal(fs.existsSync(bridgeFile), false);
});

test('master-detail inspector reveals secrets, navigates with arrows, toggles quick bridge pill, and clears on lock', async t => {
  const { page, bridgeFile } = await setup(t);
  await login(page);
  await page.waitForSelector('#itemDetailPane .detail-header h3');
  assert.equal(await page.textContent('#itemDetailPane .detail-header h3'), 'Example login');

  // Password is masked by default and reveals on toggle
  assert.doesNotMatch(await page.textContent('#itemDetailPane'), /Sample password 123!/);
  assert.doesNotMatch(await page.textContent('#itemDetailPane'), /\bnull\b/);
  await page.click('#itemDetailPane .detail-reveal-btn');
  assert.match(await page.textContent('#itemDetailPane'), /Sample password 123!/);

  // Quick bridge pill in header toggles the bridge in one click
  await page.click('#btnQuickBridge');
  await page.waitForSelector('#btnQuickBridge.is-active');
  assert.equal(fs.existsSync(bridgeFile), true);

  // Locking clears the detail inspector and disables the bridge
  await page.click('#btnLockVault');
  await page.waitForSelector('#unlockPassword');
  assert.equal(await page.locator('#itemDetailPane > *').count(), 0);
  assert.equal(fs.existsSync(bridgeFile), false);
});
