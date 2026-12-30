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
const { foldText, isValidBridgeId, isValidBridgeField } = require('./vault-utils.js');
const { assertDotEnvOverwriteAllowed, writeDotEnvFile, windowsSystem32Exe, resolveVynkDataDir } = require('./node-security.js');

function defaultPort() {
  return Number(process.env.PORT) || 3000;
}
function defaultBridgeFile() {
  return process.env.VYNK_BRIDGE_FILE || path.join(resolveVynkDataDir(__dirname), 'bridge.token');
}
function defaultPidFile() {
  return path.join(resolveVynkDataDir(__dirname), 'server.pid');
}
const CLI_PROTOCOL = 1;
const CLI_CAPABILITIES = Object.freeze([
  'version-json',
  'status-json',
  'list-json',
  'get-field',
  'get-fields',
  'create-stdin',
  'env-approval'
]);

const EXIT = Object.freeze({
  OK: 0,
  ERROR: 1,
  USAGE: 2,
  LOCKED: 10,
  DENIED: 11,
  EXPIRED: 12,
  NOT_FOUND: 13,
  NOT_EXPOSED: 14
});

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
    if (pkg && typeof pkg.version === 'string' && pkg.version) return pkg.version;
  } catch {
    // fallback for portable layouts without package.json
  }
  return '1.1.0';
}

function exitCodeForBridgeError(err) {
  if (!err) return EXIT.ERROR;
  if (err.code === 'BRIDGE_LOCKED' || err.status === 423) return EXIT.LOCKED;
  if (err.code === 'NOT_EXPOSED') return EXIT.NOT_EXPOSED;
  if (err.code === 'APPROVAL_DENIED') return EXIT.DENIED;
  if (err.code === 'APPROVAL_EXPIRED' || err.status === 408) return EXIT.EXPIRED;
  if (err.code === 'NOT_FOUND' || err.code === 'AMBIGUOUS' || err.status === 404 || err.status === 409) {
    return EXIT.NOT_FOUND;
  }
  if (err.code === 'INVALID_ID' || err.code === 'INVALID_FIELD' || err.code === 'INVALID_REQUEST' || err.status === 400) {
    return EXIT.USAGE;
  }
  return EXIT.ERROR;
}

function readAllStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', reject);
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function probeVynkServer(port = defaultPort(), timeoutMs = 600) {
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

function probeVynkStatus(port = defaultPort(), timeoutMs = 600) {
  return new Promise(resolve => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/api/bridge/client/ping',
        method: 'GET',
        timeout: timeoutMs,
        headers: { Host: `127.0.0.1:${port}` }
      },
      res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          if (res.statusCode !== 200) {
            resolve({ running: false, bridge: false });
            return;
          }
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (parsed && typeof parsed.enabled === 'boolean') {
              resolve({ running: true, bridge: parsed.enabled });
              return;
            }
          } catch {
            // not a Vynk bridge ping response
          }
          resolve({ running: false, bridge: false });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({ running: false, bridge: false });
    });
    req.on('error', () => resolve({ running: false, bridge: false }));
    req.end();
  });
}

function readServerPid(pidFile = defaultPidFile()) {
  try {
    const parsed = JSON.parse(fs.readFileSync(pidFile, 'utf8'));
    return Number.isInteger(parsed.pid) && parsed.pid > 0 ? parsed.pid : null;
  } catch {
    return null;
  }
}

function findListeningPidOnPort(port = defaultPort()) {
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
      args.push('--user-data-dir=' + path.join(resolveVynkDataDir(__dirname), 'browser'), '--no-first-run');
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

async function startBackgroundDaemon({ port = defaultPort(), openUi = true } = {}) {
  resolveVynkDataDir(__dirname);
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

async function stopBackgroundDaemon({ port = defaultPort() } = {}) {
  const pidFile = defaultPidFile();
  const bridgeFile = defaultBridgeFile();
  let pid = readServerPid(pidFile);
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

  for (const f of [pidFile, bridgeFile]) {
    try { fs.unlinkSync(f); } catch { /* ignore */ }
  }
  return Boolean(pid || wasServingVynk);
}

function printUsage(stream = process.stderr) {
  stream.write([
    'vynk CLI — Local Secrets & Background Daemon',
    '',
    'Commands:',
    '  vynk version [--json]                   Print CLI version and bridge capabilities (works while locked)',
    '  vynk up [--no-open]                     Start Vynk silently in the background (no terminal window)',
    '  vynk down                               Stop the background Vynk server',
    '  vynk restart [--no-open]                Restart the background Vynk server silently',
    '  vynk status [--json]                    Check local Vynk server & bridge state',
    '  vynk list [query] [--json] [--type T]   List record metadata (--json: bridge-exposed only, no username)',
    '  vynk get <id> --field <F>               Read one field value to stdout (UTF-8, no trailing newline)',
    '  vynk get <id> --fields A,B --json       Read multiple field values in one approval as JSON',
    '  vynk create --stdin-json                Create a new record from stdin JSON after UI approval',
    '  vynk inject <item> [dir] [fileName] [--overwrite]  Write an .env record (owner-only ACL)',
    '  vynk run <item> -- <cmd> [args...]      Run <cmd> with .env secrets in RAM (no disk file)',
    ''
  ].join('\n'));
}

async function runCli(argv = process.argv.slice(2), {
  bridgeFile,
  port: portOverride,
  stdinText,
  stdout = process.stdout,
  stderr = process.stderr
} = {}) {
  const [subcmd, ...rest] = argv;
  if (!subcmd || subcmd === '-h' || subcmd === '--help' || subcmd === 'help') {
    printUsage(stdout);
    return EXIT.OK;
  }

  if (subcmd === 'version' || subcmd === '--version' || subcmd === '-v') {
    const version = readPackageVersion();
    if (rest.includes('--json')) {
      stdout.write(`${JSON.stringify({
        name: 'vynk',
        version,
        protocol: CLI_PROTOCOL,
        capabilities: CLI_CAPABILITIES
      })}\n`);
    } else {
      stdout.write(`vynk ${version}\n`);
    }
    return EXIT.OK;
  }

  const activePort = portOverride || defaultPort();
  bridgeFile = bridgeFile || defaultBridgeFile();

  if (subcmd === 'up' || subcmd === 'start') {
    const openUi = !rest.includes('--no-open');
    const pid = await startBackgroundDaemon({ port: activePort, openUi });
    stdout.write(`vynk running in background (http://localhost:${activePort}${pid ? `, PID ${pid}` : ''})\n`);
    return 0;
  }

  if (subcmd === 'down' || subcmd === 'stop') {
    const stopped = await stopBackgroundDaemon({ port: activePort });
    stdout.write(stopped ? 'vynk background server stopped.\n' : 'vynk server is not running.\n');
    return 0;
  }

  if (subcmd === 'restart') {
    const openUi = rest.includes('--open');
    await stopBackgroundDaemon({ port: activePort });
    const pid = await startBackgroundDaemon({ port: activePort, openUi });
    stdout.write(`vynk restarted silently in background (http://localhost:${activePort}${pid ? `, PID ${pid}` : ''})\n`);
    return 0;
  }

  if (subcmd === 'status') {
    const creds = readBridgeCredentials(bridgeFile);
    if (rest.includes('--json')) {
      const targetPort = portOverride
        || (Number(process.env.PORT) > 0 ? Number(process.env.PORT) : null)
        || (creds && creds.port)
        || 3000;
      const state = await probeVynkStatus(targetPort);
      stdout.write(`${JSON.stringify({ running: state.running, bridge: state.bridge, port: targetPort })}\n`);
      return EXIT.OK;
    }
    if (!creds) {
      stdout.write('Status: LOCKED (Open Vynk -> Settings -> Developer -> Enable MCP & CLI Bridge)\n');
      return 1;
    }
    const status = await callBridge(bridgeFile, { apiPath: '/api/bridge/client/ping' });
    stdout.write(`Status: ${status.enabled ? 'ACTIVE' : 'LOCKED'} (${status.itemCount || 0} active records)\n`);
    return status.enabled ? 0 : 1;
  }

  if (subcmd === 'list') {
    const wantJson = rest.includes('--json');
    let typeFilter = '';
    const queryParts = [];
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--json') continue;
      if (rest[i] === '--type' && i + 1 < rest.length) {
        typeFilter = String(rest[++i] || '').trim();
        continue;
      }
      queryParts.push(rest[i]);
    }
    const query = foldText(queryParts.join(' ')).trim();
    let items;
    try {
      ({ items } = await callBridge(bridgeFile, { apiPath: '/api/bridge/client/metadata' }));
    } catch (err) {
      stderr.write(`vynk list: ${err.message}\n`);
      return exitCodeForBridgeError(err);
    }

    if (wantJson) {
      // Unapproved list returns bridge-exposed records only and omits username values.
      const records = (items || [])
        .filter(item => item && item.bridgeExposed === true)
        .filter(item => !typeFilter || item.type === typeFilter)
        .filter(item => {
          if (!query) return true;
          return [item.id, item.title, item.type, item.projectApp, item.projectTarget, ...(item.tags || []), ...(item.fieldNames || item.envKeys || [])]
            .some(v => foldText(String(v || '')).includes(query));
        })
        .map(item => {
          const rawFields = Array.isArray(item.fieldNames) ? item.fieldNames : (item.envKeys || []);
          const fields = rawFields.map(name => (
            isValidBridgeField(name) ? { name } : { name, unsupported: true }
          ));
          return {
            id: item.id,
            type: item.type,
            title: item.title,
            projectApp: item.projectApp || '',
            projectTarget: item.projectTarget || '',
            fields,
            bridgeExposed: true
          };
        });
      stdout.write(`${JSON.stringify({ records })}\n`);
      return EXIT.OK;
    }

    const rows = (items || []).filter(item => {
      if (typeFilter && item.type !== typeFilter) return false;
      if (!query) return true;
      return [item.title, item.type, item.sshHost, item.sshFingerprint, item.projectApp, ...(item.tags || []), ...(item.envKeys || [])]
        .some(v => foldText(String(v || '')).includes(query));
    });

    if (rows.length === 0) {
      stdout.write('No matching records.\n');
      return EXIT.OK;
    }

    rows.forEach(r => {
      const extra = r.type === 'env'
        ? `[${(r.envKeys || []).join(', ')}]`
        : (r.sshFingerprint || r.username || r.url || '');
      stdout.write(`${r.type.padEnd(6)}  ${r.title.padEnd(26)}  ${extra}\n`);
    });
    return EXIT.OK;
  }

  if (subcmd === 'get') {
    let recordId = '';
    let singleField = '';
    let multiFieldsRaw = '';
    let wantJson = false;
    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i];
      if (arg === '--json') { wantJson = true; continue; }
      if (arg === '--field' && i + 1 < rest.length) { singleField = rest[++i]; continue; }
      if (arg === '--fields' && i + 1 < rest.length) { multiFieldsRaw = rest[++i]; continue; }
      if (!recordId && !arg.startsWith('-')) { recordId = arg; continue; }
      stderr.write(`vynk get: unexpected argument "${arg}"\n`);
      return EXIT.USAGE;
    }

    if (!isValidBridgeId(recordId)) {
      stderr.write('vynk get: valid record <id> matching [A-Za-z0-9_][A-Za-z0-9_-]* is required\n');
      return EXIT.USAGE;
    }
    if (Boolean(singleField) === Boolean(multiFieldsRaw)) {
      stderr.write('Usage: vynk get <id> --field <F> | vynk get <id> --fields A,B --json\n');
      return EXIT.USAGE;
    }

    const fields = singleField
      ? [singleField]
      : multiFieldsRaw.split(',').map(s => s.trim()).filter(Boolean);
    if (fields.length === 0 || fields.some(f => !isValidBridgeField(f))) {
      stderr.write('vynk get: field names must match [A-Za-z_][A-Za-z0-9_]*\n');
      return EXIT.USAGE;
    }
    if (multiFieldsRaw && !wantJson) {
      stderr.write('vynk get: --fields requires --json\n');
      return EXIT.USAGE;
    }

    let result;
    try {
      result = await callBridge(bridgeFile, {
        method: 'POST',
        apiPath: '/api/bridge/client/fields',
        body: { id: recordId, fields }
      });
    } catch (err) {
      stderr.write(`vynk get: ${err.message}\n`);
      return exitCodeForBridgeError(err);
    }

    if (singleField && !wantJson) {
      // Raw UTF-8 without BOM and without trailing newline; preserves multiline values verbatim.
      stdout.write(String(result.values[singleField] ?? ''), 'utf8');
    } else {
      stdout.write(`${JSON.stringify({ values: result.values })}\n`, 'utf8');
    }
    return EXIT.OK;
  }

  if (subcmd === 'create') {
    if (!rest.includes('--stdin-json')) {
      stderr.write('Usage: vynk create --stdin-json\n');
      return EXIT.USAGE;
    }
    let rawText;
    try {
      rawText = stdinText !== undefined ? String(stdinText) : await readAllStdin();
    } catch (err) {
      stderr.write(`vynk create: failed to read stdin: ${err.message}\n`);
      return EXIT.ERROR;
    }
    let record;
    try {
      record = JSON.parse(rawText);
    } catch {
      stderr.write('vynk create: invalid JSON on stdin\n');
      return EXIT.USAGE;
    }
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      stderr.write('vynk create: stdin JSON must be an object\n');
      return EXIT.USAGE;
    }

    try {
      const created = await callBridge(bridgeFile, {
        method: 'POST',
        apiPath: '/api/bridge/client/create',
        body: { record }
      });
      stdout.write(`${JSON.stringify(created)}\n`, 'utf8');
      return EXIT.OK;
    } catch (err) {
      stderr.write(`vynk create: ${err.message}\n`);
      return exitCodeForBridgeError(err);
    }
  }

  if (subcmd === 'inject') {
    const overwrite = rest.includes('--overwrite');
    const positionals = rest.filter(arg => arg !== '--overwrite');
    const [itemQuery, rawDir = process.cwd(), fileName = '.env'] = positionals;
    if (!itemQuery) {
      stderr.write('vynk inject: missing <item> name or ID\n');
      return 2;
    }
    const targetDir = path.resolve(rawDir);
    let outPath;
    try {
      outPath = validateDotEnvTarget(targetDir, fileName);
      // Refuse before asking the user for approval in the Vynk UI
      assertDotEnvOverwriteAllowed(outPath, overwrite);
    } catch (err) {
      stderr.write(`vynk inject: ${err.message}\n`);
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
      stderr.write(`vynk inject: ${err.message}\n`);
      return 1;
    }
    stdout.write(`Wrote ${envRec.envVars.length} variables from "${envRec.title}" -> ${outPath}\n`);
    if (!isDotEnvGitignored(targetDir, fileName)) {
      stderr.write(`Warning: ${fileName} is not listed in ${path.join(targetDir, '.gitignore')}\n`);
    }
    return 0;
  }

  if (subcmd === 'run') {
    const sepIdx = rest.indexOf('--');
    const itemQuery = sepIdx === -1 ? rest[0] : rest.slice(0, sepIdx).join(' ').trim();
    const cmdParts = sepIdx === -1 ? rest.slice(1) : rest.slice(sepIdx + 1);

    if (!itemQuery || cmdParts.length === 0) {
      stderr.write('Usage: vynk run <item> -- <command> [args...]\n');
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

  stderr.write(`Unknown command: ${subcmd}\n`);
  printUsage(stderr);
  return EXIT.USAGE;
}

module.exports = { runCli, EXIT, exitCodeForBridgeError };

if (require.main === module) {
  runCli()
    .then(code => process.exit(code))
    .catch(err => {
      process.stderr.write(`vynk: ${err.message}\n`);
      process.exit(1);
    });
}
