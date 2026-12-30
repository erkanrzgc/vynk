const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');

test('Windows archive runs without system Node and stops its own server', {
  skip: process.platform !== 'win32'
}, async t => {
  const archive = path.resolve(__dirname, '../dist/Vynk-Windows-x64.zip');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'Vynk portable '));
  const cwd = path.join(dir, 'Vynk');
  const system = path.join(process.env.SystemRoot, 'System32');
  const tar = path.join(system, 'tar.exe');
  const entries = execFileSync(tar, ['-tf', archive], { encoding: 'utf8' }).trim().split(/\r?\n/);
  const expected = [
    'Vynk.bat', 'Stop.bat', 'vynk.cmd', 'OKU.txt', 'README.md', 'LICENSE', 'NOTICE', 'SECURITY.md',
    'runtime/node.exe', 'runtime/LICENSE.txt',
    ...['geist', 'instrumentserif', 'inter', 'jetbrainsmono', 'plusjakartasans', 'spacegrotesk']
      .map(family => 'licenses/' + family + '.txt'),
    ...['package.json', 'server.js', 'vynk.js', 'node-security.js', 'mcp-server.js', 'web-files.json', ...require('../web-files.json')]
      .map(file => 'app/' + file)
  ];
  assert.deepEqual(entries.sort(), expected.map(file => 'Vynk/' + file).sort());
  assert.ok(entries.every(file => !/(^|\/)(data|node_modules|\.git|test|e2e)\/|\.db$|\.token$|\.vynk$|\.env/i.test(file)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  execFileSync(tar, ['-xf', archive, '-C', dir]);
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const url = 'http://127.0.0.1:' + port;
  const env = { ...process.env, VYNK_PORTABLE_PORT: String(port) };
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === 'path') delete env[key];
  }
  env.Path = system;
  const run = (...args) => execFileSync(process.env.ComSpec, ['/d', '/c', ...args], {
    cwd, env, windowsHide: true, timeout: 20000, encoding: 'utf8'
  });
  let browser;
  run('.\\Vynk.bat', '--no-open');
  try {
    assert.ok(fs.existsSync(path.join(cwd, 'app/data/vault.db')));
    run('.\\Vynk.bat', '--no-open');
    browser = await chromium.launch(process.env.VYNK_BROWSER
      ? { executablePath: process.env.VYNK_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage();
    await page.goto(url);
    await page.waitForSelector('#setupPassword', { timeout: 10000 });
    await page.fill('#setupPassword', 'Temporary packaged test 291!');
    await page.click('#btnSetupNext');
    await page.fill('#setupConfirmPassword', 'Temporary packaged test 291!');
    await page.click('#btnCreateVault');
    await page.waitForSelector('#authOverlay.hidden', { state: 'attached', timeout: 10000 });
    await page.click('#btnLockVault');
    await page.waitForSelector('#unlockPassword');
  } finally {
    await browser?.close();
    run('.\\Stop.bat');
  }
  await assert.rejects(fetch(url, { signal: AbortSignal.timeout(2000) }), err => err.cause?.code === 'ECONNREFUSED');
});

test('Packaged vynk.cmd supports version/status/up/down and honors VYNK_DATA_DIR outside program directory', {
  skip: process.platform !== 'win32'
}, async t => {
  const archive = path.resolve(__dirname, '../dist/Vynk-Windows-x64.zip');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'Vynk cmd '));
  const cwd = path.join(dir, 'Vynk');
  const externalDataDir = path.join(dir, 'kadran-store-data', 'vynk');
  const emptyWorkDir = path.join(dir, 'empty-cwd');
  fs.mkdirSync(emptyWorkDir, { recursive: true });

  const system = path.join(process.env.SystemRoot, 'System32');
  const tar = path.join(system, 'tar.exe');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  execFileSync(tar, ['-xf', archive, '-C', dir]);

  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));

  const env = {
    SystemRoot: process.env.SystemRoot,
    ComSpec: process.env.ComSpec,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    Path: system,
    VYNK_PORTABLE_PORT: String(port),
    VYNK_DATA_DIR: externalDataDir
  };
  const vynkCmd = path.join(cwd, 'vynk.cmd');
  const runCmd = (...args) => execFileSync(process.env.ComSpec, ['/d', '/c', vynkCmd, ...args], {
    cwd: emptyWorkDir,
    env,
    windowsHide: true,
    timeout: 20000,
    encoding: 'utf8'
  });

  const pkgVersion = require('../package.json').version;
  const verRaw = runCmd('version', '--json');
  assert.equal(verRaw.trim().split(/\r?\n/).length, 1, 'version --json must emit a single line');
  const ver = JSON.parse(verRaw);
  assert.equal(ver.name, 'vynk');
  assert.equal(ver.version, pkgVersion);
  assert.ok(ver.capabilities.includes('status-json'));

  // Closed server: exit 0 and running:false
  const closedRaw = runCmd('status', '--json');
  assert.equal(closedRaw.trim().split(/\r?\n/).length, 1);
  assert.deepEqual(JSON.parse(closedRaw), { running: false, bridge: false, port });

  // Start via vynk.cmd up --no-open
  runCmd('up', '--no-open');
  try {
    const openRaw = runCmd('status', '--json');
    assert.equal(openRaw.trim().split(/\r?\n/).length, 1);
    assert.deepEqual(JSON.parse(openRaw), { running: true, bridge: false, port });

    // Stdin and exact exit code (10 = bridge locked) pass straight through vynk.cmd
    const createLocked = spawnSync(process.env.ComSpec, ['/d', '/c', vynkCmd, 'create', '--stdin-json'], {
      cwd: emptyWorkDir,
      env,
      input: JSON.stringify({ type: 'login', title: 'Demo', password: 'synthetic-value' }),
      windowsHide: true,
      timeout: 10000,
      encoding: 'utf8'
    });
    assert.equal(createLocked.status, 10, 'vynk.cmd must forward stdin and return exact exit code 10 when bridge is locked');

    // All state lives in VYNK_DATA_DIR; zero data directory created inside packaged program folder
    assert.equal(fs.existsSync(path.join(externalDataDir, 'vault.db')), true);
    assert.equal(fs.existsSync(path.join(externalDataDir, 'server.pid')), true);
    assert.equal(fs.existsSync(path.join(cwd, 'app', 'data')), false, 'app/data must not exist when VYNK_DATA_DIR is set');
    assert.equal(fs.existsSync(path.join(cwd, 'data')), false, 'root data/ must not exist when VYNK_DATA_DIR is set');
  } finally {
    runCmd('down');
  }

  const afterDownRaw = runCmd('status', '--json');
  assert.deepEqual(JSON.parse(afterDownRaw), { running: false, bridge: false, port });
  assert.equal(fs.existsSync(path.join(cwd, 'app', 'data')), false);
});
