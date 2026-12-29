#!/usr/bin/env node
/**
 * Vynk - Local Developer Secrets CLI (Zero Dependencies)
 *
 * Usage:
 *   node vynk.js status
 *   node vynk.js list [query]
 *   node vynk.js inject <item> [targetDir] [fileName] [--overwrite]
 *   node vynk.js run <item> -- <command> [args...]
 *
 * `vynk run` injects .env secrets directly into the child process environment in RAM
 * without writing any .env file to disk and without invoking a shell (`shell: false`).
 * Value requests trigger a single-use approval prompt in the Vynk UI.
 * `vynk inject` refuses to replace an existing file unless --overwrite is passed.
 */

const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');
const { callBridge, readBridgeCredentials, validateDotEnvTarget, isDotEnvGitignored } = require('./mcp-server.js');
const { serializeDotEnv } = require('./infra-utils.js');
const { foldText } = require('./vault-utils.js');
const { assertDotEnvOverwriteAllowed, writeDotEnvFile, windowsSystem32Exe } = require('./node-security.js');

const DEFAULT_BRIDGE_FILE = process.env.VYNK_BRIDGE_FILE || path.join(__dirname, 'data', 'bridge.token');
const DEFAULT_PID_FILE = path.join(__dirname, 'data', 'server.pid');
const DEFAULT_PORT = Number(process.env.PORT) || 3000;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function probeVynkServer(port = DEFAULT_PORT, timeoutMs = 600) {
  return new Promise(resolve => {
    const req = http.request(
      { host: '127.0.0.1', port, path: '/', method: 'GET', timeout: timeoutMs, headers: { Host: `127.0.0.1:${port}` } },
      res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          resolve(res.statusCode === 200 && body.includes('meta name="session-token"'));
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => resolve(false));
    req.end();
  });
}

function readServerPid(pidFile = DEFAULT_PID_FILE) {
  try {
    const parsed = JSON.parse(fs.readFileSync(pidFile, 'utf8'));
    return Number.isInteger(parsed.pid) && parsed.pid > 0 ? parsed.pid : null;
  } catch {
    return null;
  }
}

function findListeningPidOnPort(port = DEFAULT_PORT) {
  if (process.platform !== 'win32') return null;
  try {
    const out = execFileSync(windowsSystem32Exe('netstat.exe'), ['-ano', '-p', 'tcp'], { encoding: 'utf8', windowsHide: true });
    for (const line of out.split(/\r?\n/)) {
      const m = line.trim().match(/^TCP\s+127\.0\.0\.1:(\d+)\s+\S+\s+LISTENING\s+(\d+)$/i);
      if (m && Number(m[1]) === port) return Number(m[2]);
    }
  } catch {
    // ignore
  }
  return null;
}

function ownsPortableServer(port) {
  const pid = readServerPid();
  return pid !== null && pid === findListeningPidOnPort(port);
}

function openDesktopWindow(url) {
  if (process.platform === 'win32') {
    const args = [`--app=${url}`];
    if (process.env.VYNK_PORTABLE === '1') {
      args.push('--user-data-dir=' + path.join(__dirname, 'data', 'browser'), '--no-first-run');
    }
    const candidates = [
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe')
    ];
    for (const exe of candidates) {
      if (fs.existsSync(exe)) {
        const child = spawn(exe, args, { detached: true, windowsHide: true, stdio: 'ignore' });
        child.unref();
        return;
      }
    }
    if (process.env.VYNK_PORTABLE === '1') throw new Error('Microsoft Edge veya Google Chrome bulunamadi.');
    const fallback = spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, windowsHide: true, stdio: 'ignore' });
    fallback.unref();
    return;
  }
  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(opener, [url], { detached: true, stdio: 'ignore' });
  child.unref();
}

async function startBackgroundDaemon({ port = DEFAULT_PORT, openUi = true } = {}) {
  const url = `http://localhost:${port}`;
  let running = await probeVynkServer(port);

  if (running && process.env.VYNK_PORTABLE === '1' && !ownsPortableServer(port)) {
    throw new Error('Bu portta baska bir Vynk kopyasi acik. Once onu kapatin.');
  }

  if (!running) {
    const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
      cwd: __dirname,
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
      env: { ...process.env, PORT: String(port) }
    });
    child.unref();

    for (let i = 0; i < 35; i++) {
      await sleep(80);
      if (await probeVynkServer(port)) {
        running = true;
        break;
      }
    }
  }

  if (!running) {
    throw new Error(`Could not start local Vynk server on ${url}`);
  }

  if (openUi) {
    openDesktopWindow(url);
  }
  return readServerPid();
}

async function stopBackgroundDaemon({ port = DEFAULT_PORT } = {}) {
  let pid = readServerPid();
  const wasServingVynk = await probeVynkServer(port);

  if (process.env.VYNK_PORTABLE === '1') {
    if (!wasServingVynk) return false;
    if (!ownsPortableServer(port)) throw new Error('Bu port baska bir Vynk kopyasina ait.');
  }

  if (!pid && wasServingVynk) {
    pid = findListeningPidOnPort(port);
  }

  if (pid) {
    try {
      process.kill(pid);
    } catch {
      // already exited
    }
    for (let i = 0; i < 25; i++) {
      if (!(await probeVynkServer(port, 250))) break;
      await sleep(80);
    }
  }

  for (const f of [DEFAULT_PID_FILE, DEFAULT_BRIDGE_FILE]) {
    try { fs.unlinkSync(f); } catch { /* ignore */ }
  }
  return Boolean(pid || wasServingVynk);
}

function printUsage(stream = process.stderr) {
  stream.write([
    'vynk CLI — Local Secrets & Background Daemon',
    '',
    'Commands:',
    '  vynk up [--no-open]                     Start Vynk silently in the background (no terminal window)',
    '  vynk down                               Stop the background Vynk server',
    '  vynk restart [--no-open]                Restart the background Vynk server silently',
    '  vynk status                             Check local Vynk server & bridge state',
    '  vynk list [query]                       List unlocked record metadata (no secrets printed)',
    '  vynk inject <item> [dir] [fileName] [--overwrite]  Write an .env record (owner-only ACL)',
    '  vynk run <item> -- <cmd> [args...]      Run <cmd> with .env secrets in RAM (no disk file)',
    ''
  ].join('\n'));
}

async function runCli(argv = process.argv.slice(2), { bridgeFile = DEFAULT_BRIDGE_FILE } = {}) {
  const [subcmd, ...rest] = argv;
  if (!subcmd || subcmd === '-h' || subcmd === '--help' || subcmd === 'help') {
    printUsage(process.stdout);
    return 0;
  }

  if (subcmd === 'up' || subcmd === 'start') {
    const openUi = !rest.includes('--no-open');
    const pid = await startBackgroundDaemon({ openUi });
    process.stdout.write(`vynk running in background (http://localhost:${DEFAULT_PORT}${pid ? `, PID ${pid}` : ''})\n`);
    return 0;
  }

  if (subcmd === 'down' || subcmd === 'stop') {
    const stopped = await stopBackgroundDaemon();
    process.stdout.write(stopped ? 'vynk background server stopped.\n' : 'vynk server is not running.\n');
    return 0;
  }

  if (subcmd === 'restart') {
    const openUi = rest.includes('--open');
    await stopBackgroundDaemon();
    const pid = await startBackgroundDaemon({ openUi });
    process.stdout.write(`vynk restarted silently in background (http://localhost:${DEFAULT_PORT}${pid ? `, PID ${pid}` : ''})\n`);
    return 0;
  }

  if (subcmd === 'status') {
    const creds = readBridgeCredentials(bridgeFile);
    if (!creds) {
      process.stdout.write('Status: LOCKED (Open Vynk -> Settings -> Developer -> Enable MCP & CLI Bridge)\n');
      return 1;
    }
    const status = await callBridge(bridgeFile, { apiPath: '/api/bridge/client/ping' });
    process.stdout.write(`Status: ${status.enabled ? 'ACTIVE' : 'LOCKED'} (${status.itemCount || 0} active records)\n`);
    return status.enabled ? 0 : 1;
  }

  if (subcmd === 'list') {
    const query = foldText(rest.join(' ')).trim();
    const { items } = await callBridge(bridgeFile, { apiPath: '/api/bridge/client/metadata' });
    const rows = (items || []).filter(item => {
      if (!query) return true;
      return [item.title, item.type, item.sshHost, item.sshFingerprint, item.projectApp, ...(item.tags || []), ...(item.envKeys || [])]
        .some(v => foldText(String(v || '')).includes(query));
    });

    if (rows.length === 0) {
      process.stdout.write('No matching records.\n');
      return 0;
    }

    rows.forEach(r => {
      const extra = r.type === 'env'
        ? `[${(r.envKeys || []).join(', ')}]`
        : (r.sshFingerprint || r.username || r.url || '');
      process.stdout.write(`${r.type.padEnd(6)}  ${r.title.padEnd(26)}  ${extra}\n`);
    });
    return 0;
  }

  if (subcmd === 'inject') {
    const overwrite = rest.includes('--overwrite');
    const positionals = rest.filter(arg => arg !== '--overwrite');
    const [itemQuery, rawDir = process.cwd(), fileName = '.env'] = positionals;
    if (!itemQuery) {
      process.stderr.write('vynk inject: missing <item> name or ID\n');
      return 2;
    }
    const targetDir = path.resolve(rawDir);
    let outPath;
    try {
      outPath = validateDotEnvTarget(targetDir, fileName);
      // Refuse before asking the user for approval in the Vynk UI
      assertDotEnvOverwriteAllowed(outPath, overwrite);
    } catch (err) {
      process.stderr.write(`vynk inject: ${err.message}\n`);
      return 1;
    }
    const envRec = await callBridge(bridgeFile, {
      method: 'POST',
      apiPath: '/api/bridge/client/env',
      body: { idOrTitle: itemQuery }
    });
    try {
      writeDotEnvFile(outPath, serializeDotEnv(envRec.envVars) + '\n', { overwrite });
    } catch (err) {
      process.stderr.write(`vynk inject: ${err.message}\n`);
      return 1;
    }
    process.stdout.write(`Wrote ${envRec.envVars.length} variables from "${envRec.title}" -> ${outPath}\n`);
    if (!isDotEnvGitignored(targetDir, fileName)) {
      process.stderr.write(`Warning: ${fileName} is not listed in ${path.join(targetDir, '.gitignore')}\n`);
    }
    return 0;
  }

  if (subcmd === 'run') {
    const sepIdx = rest.indexOf('--');
    const itemQuery = sepIdx === -1 ? rest[0] : rest.slice(0, sepIdx).join(' ').trim();
    const cmdParts = sepIdx === -1 ? rest.slice(1) : rest.slice(sepIdx + 1);

    if (!itemQuery || cmdParts.length === 0) {
      process.stderr.write('Usage: vynk run <item> -- <command> [args...]\n');
      return 2;
    }

    const envRec = await callBridge(bridgeFile, {
      method: 'POST',
      apiPath: '/api/bridge/client/env',
      body: { idOrTitle: itemQuery }
    });

    const injected = Object.fromEntries(envRec.envVars.map(e => [e.key, e.value]));
    const [bin, ...binArgs] = cmdParts;

    return await new Promise((resolve, reject) => {
      const child = spawn(bin, binArgs, {
        stdio: 'inherit',
        shell: false,
        env: { ...process.env, ...injected }
      });
      child.on('error', err => reject(new Error(`Failed to start "${bin}": ${err.message}`)));
      child.on('exit', (code, signal) => {
        if (signal) resolve(1);
        else resolve(code === null ? 0 : code);
      });
    });
  }

  process.stderr.write(`Unknown command: ${subcmd}\n`);
  printUsage(process.stderr);
  return 2;
}

module.exports = { runCli };

if (require.main === module) {
  runCli()
    .then(code => process.exit(code))
    .catch(err => {
      process.stderr.write(`vynk: ${err.message}\n`);
      process.exit(1);
    });
}
