const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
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
    'Vynk.bat', 'Stop.bat', 'OKU.txt', 'README.md', 'LICENSE', 'NOTICE', 'SECURITY.md',
    'runtime/node.exe', 'runtime/LICENSE.txt',
    ...['geist', 'instrumentserif', 'inter', 'jetbrainsmono', 'plusjakartasans', 'spacegrotesk']
      .map(family => 'licenses/' + family + '.txt'),
    ...['server.js', 'vynk.js', 'node-security.js', 'mcp-server.js', 'web-files.json', ...require('../web-files.json')]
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
