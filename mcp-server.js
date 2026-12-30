#!/usr/bin/env node
/**
 * Vynk - Approval-Gated MCP Server (Zero Dependencies)
 * Transport: JSON-RPC 2.0 over stdio
 *
 * Security model and its real limits:
 * - MCP results omit secret fields. Other tools may still read injected files or logs.
 * - AI agents can inspect redacted record metadata/variable names, check .env.example parity,
 *   or request writing an .env record to disk (symlink-checked, never .env.example/.sample/.template).
 * - Every request that needs .env values triggers a single-use, short-lived approval prompt in the
 *   unlocked Vynk UI showing the record and variable names. Once approved, values are delivered to
 *   the local bridge API; an agent with access to data/bridge.token and command execution can receive
 *   them. This gate protects against silent exfiltration, not against a user who approves a request.
 * - Existing .env files are never overwritten unless overwrite: true is passed explicitly.
 * - Requires the user to unlock Vynk and explicitly enable "MCP & CLI Bridge" in Settings.
 */

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { serializeDotEnv, parseDotEnv } = require('./infra-utils.js');
const { foldText } = require('./vault-utils.js');
const { assertDotEnvOverwriteAllowed, writeDotEnvFile, resolveVynkDataDir } = require('./node-security.js');

function defaultBridgeFile() {
  return process.env.VYNK_BRIDGE_FILE || path.join(resolveVynkDataDir(__dirname), 'bridge.token');
}
function readMcpVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
    if (pkg && typeof pkg.version === 'string' && pkg.version) return pkg.version;
  } catch { /* portable fallback */ }
  return '1.1.0';
}
const ALLOWED_ENV_FILENAME_RE = /^\.env(?:\.[A-Za-z0-9_-]{1,32})?$/;
const FORBIDDEN_TEMPLATE_FILENAMES = new Set(['.env.example', '.env.sample', '.env.template', '.env.dist']);
const SUPPORTED_PROTOCOLS = new Set(['2024-11-05', '2025-03-26', '2025-06-18']);
const BRIDGE_TIMEOUT_MS = 5000;
// Value requests wait for a human approval in the Vynk UI (default approval TTL is 60s)
const BRIDGE_ENV_TIMEOUT_MS = 75000;
const MAX_STDIO_MESSAGE_BYTES = 4 * 1024 * 1024;
const MAX_STDIO_HEADER_BYTES = 8 * 1024;

function readBridgeCredentials(bridgeFile) {
  const target = bridgeFile || defaultBridgeFile();
  if (!fs.existsSync(target)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
    if (!parsed || !Number.isInteger(parsed.port) || typeof parsed.token !== 'string' || parsed.token.length < 32) {
      return null;
    }
    return { port: parsed.port, token: parsed.token, expiresAt: parsed.expiresAt || null };
  } catch {
    return null;
  }
}

function callBridge(bridgeFile, { method = 'GET', apiPath, body, timeoutMs } = {}) {
  const creds = readBridgeCredentials(bridgeFile);
  if (!creds) {
    const err = new Error('BRIDGE_LOCKED: Open Vynk, unlock your vault, and enable "MCP & CLI Bridge" in Settings.');
    err.code = 'BRIDGE_LOCKED';
    err.status = 423;
    return Promise.reject(err);
  }
  const approvalPaths = new Set(['/api/bridge/client/env', '/api/bridge/client/fields', '/api/bridge/client/create']);
  const effectiveTimeout = timeoutMs || (approvalPaths.has(apiPath) ? BRIDGE_ENV_TIMEOUT_MS : BRIDGE_TIMEOUT_MS);

  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const headers = {
      Host: `127.0.0.1:${creds.port}`,
      'X-Vynk-Bridge-Token': creds.token
    };
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request({
      host: '127.0.0.1',
      port: creds.port,
      method,
      path: apiPath,
      headers,
      timeout: effectiveTimeout
    }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = raw ? JSON.parse(raw) : {}; } catch { parsed = { error: raw }; }
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(parsed);
        } else {
          const err = new Error(parsed && parsed.error ? parsed.error : `Bridge HTTP ${res.statusCode}`);
          err.status = res.statusCode;
          err.code = parsed && typeof parsed.code === 'string' ? parsed.code : null;
          err.details = parsed;
          reject(err);
        }
      });
    });

    req.on('timeout', () => req.destroy(new Error('Bridge connection timed out')));
    req.on('error', err => reject(new Error(`Cannot reach Vynk local server: ${err.message}`)));
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

function isDotEnvGitignored(targetDir, fileName) {
  const gitignorePath = path.join(targetDir, '.gitignore');
  if (!fs.existsSync(gitignorePath)) return false;
  try {
    const lines = fs.readFileSync(gitignorePath, 'utf8')
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l && !l.startsWith('#'));
    return lines.some(pattern =>
      pattern === '.env'
      || pattern === '.env*'
      || pattern === '.env.*'
      || pattern === '*.env'
      || pattern === fileName
      || pattern === `/${fileName}`
    );
  } catch {
    return false;
  }
}

function validateDotEnvTarget(targetDir, fileName = '.env') {
  if (typeof targetDir !== 'string' || !path.isAbsolute(targetDir)) {
    throw new Error('targetDir must be an absolute directory path');
  }
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    throw new Error(`Target directory does not exist: ${targetDir}`);
  }
  if (typeof fileName !== 'string' || !ALLOWED_ENV_FILENAME_RE.test(fileName)) {
    throw new Error('fileName must be .env or .env.<environment> (e.g. .env.local)');
  }
  if (FORBIDDEN_TEMPLATE_FILENAMES.has(fileName.toLowerCase())) {
    throw new Error(`Refusing to write real secrets into template file ${fileName}`);
  }

  const outPath = path.join(targetDir, fileName);
  if (fs.existsSync(outPath) && fs.lstatSync(outPath).isSymbolicLink()) {
    throw new Error(`Refusing to overwrite symbolic link: ${outPath}`);
  }
  return outPath;
}

const TOOLS = [
  {
    name: 'vynk_status',
    description: 'Check whether the local Vynk server is reachable and whether its ephemeral RAM MCP/CLI bridge is unlocked. Returns bridge status and record count.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false
    }
  },
  {
    name: 'vynk_list_records',
    description: 'List redacted metadata of records in Vynk (titles, types, tags, URLs, usernames, SSH SHA256 fingerprints, age1 public keys, and .env variable NAMES only). Secret values are never returned.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional search filter across title, tags, host, SHA256 fingerprint, or .env variable name' },
        type: { type: 'string', enum: ['login', 'ssh', 'env', 'api', 'note', 'card'] },
        tag: { type: 'string', description: 'Optional tag filter (without #)' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'vynk_inject_dotenv',
    description: 'Request writing a Vynk .env record to <targetDir>/<fileName> without returning values in the tool result. Requires a single-use approval in the Vynk UI and refuses to overwrite an existing file unless overwrite: true is explicit. Refuses .env.example and symlinks.',
    inputSchema: {
      type: 'object',
      properties: {
        item: { type: 'string', description: 'Record ID or exact title/app name in Vynk' },
        targetDir: { type: 'string', description: 'Absolute path to the project directory' },
        fileName: { type: 'string', description: 'Target filename (default ".env", e.g. ".env.local")' },
        overwrite: { type: 'boolean', default: false, description: 'Must be true to replace an existing target file' }
      },
      required: ['item', 'targetDir'],
      additionalProperties: false
    }
  },
  {
    name: 'vynk_check_env_parity',
    description: 'Compare variable names in a local .env.example template against a Vynk .env record using metadata only (no secret values are ever requested or returned).',
    inputSchema: {
      type: 'object',
      properties: {
        item: { type: 'string', description: 'Record ID or exact title/app name in Vynk' },
        templatePath: { type: 'string', description: 'Absolute path to .env.example or template file' }
      },
      required: ['item', 'templatePath'],
      additionalProperties: false
    }
  }
];

function createMcpDispatcher({ bridgeFile } = {}) {
  const resolveBridgeFile = () => bridgeFile || defaultBridgeFile();
  async function callTool(name, args = {}) {
    const activeBridgeFile = resolveBridgeFile();
    if (name === 'vynk_status') {
      const creds = readBridgeCredentials(activeBridgeFile);
      if (!creds) {
        return {
          bridgeUnlocked: false,
          hint: 'Open Vynk, unlock your vault, and enable "MCP & CLI Bridge" in Settings.'
        };
      }
      try {
        const status = await callBridge(activeBridgeFile, { apiPath: '/api/bridge/client/ping' });
        return {
          bridgeUnlocked: Boolean(status.enabled),
          activeRecords: status.itemCount || 0,
          expiresAt: status.expiresAt || null
        };
      } catch (err) {
        return { bridgeUnlocked: false, error: err.message };
      }
    }

    if (name === 'vynk_list_records') {
      const { items } = await callBridge(activeBridgeFile, { apiPath: '/api/bridge/client/metadata' });
      const q = foldText(args.query || '').trim();
      const tagFilter = foldText(String(args.tag || '').replace(/^#+/, '')).trim();

      const filtered = (items || []).filter(item => {
        if (args.type && item.type !== args.type) return false;
        if (tagFilter && !(item.tags || []).some(t => foldText(t) === tagFilter)) return false;
        if (!q) return true;
        const fields = [
          item.title, item.url, item.username, item.sshHost,
          item.sshFingerprint, item.agePublicKey, item.projectApp, item.projectTarget,
          ...(item.tags || []), ...(item.envKeys || [])
        ];
        return fields.some(v => foldText(String(v || '')).includes(q));
      });

      return { count: filtered.length, records: filtered };
    }

    if (name === 'vynk_inject_dotenv') {
      const fileName = args.fileName || '.env';
      const overwrite = args.overwrite === true;
      const outPath = validateDotEnvTarget(args.targetDir, fileName);
      const existed = fs.existsSync(outPath);
      // Refuse existing targets before prompting the user for approval
      assertDotEnvOverwriteAllowed(outPath, overwrite);
      const envRec = await callBridge(activeBridgeFile, {
        method: 'POST',
        apiPath: '/api/bridge/client/env',
        body: { idOrTitle: args.item }
      });

      const content = serializeDotEnv(envRec.envVars) + '\n';
      writeDotEnvFile(outPath, content, { overwrite });
      const gitignored = isDotEnvGitignored(args.targetDir, fileName);

      return {
        injected: true,
        overwritten: existed,
        recordTitle: envRec.title,
        writtenFile: outPath,
        variableCount: envRec.envVars.length,
        variableNames: envRec.envVars.map(e => e.key),
        gitignoreProtected: gitignored,
        warning: gitignored ? undefined : `WARNING: ${fileName} does not appear in ${path.join(args.targetDir, '.gitignore')}. Add it before committing!`
      };
    }

    if (name === 'vynk_check_env_parity') {
      if (typeof args.templatePath !== 'string' || !path.isAbsolute(args.templatePath) || !fs.existsSync(args.templatePath) || !fs.statSync(args.templatePath).isFile()) {
        throw new Error('templatePath must be an existing absolute file path');
      }
      if (typeof args.item !== 'string' || !args.item.trim()) {
        throw new Error('item must be a record ID or exact title/app name');
      }
      const templateEntries = parseDotEnv(fs.readFileSync(args.templatePath, 'utf8'));
      const templateKeys = new Set(templateEntries.map(e => e.key));

      // Parity compares variable names only, so read from metadata without requesting secret values.
      const { items } = await callBridge(activeBridgeFile, { apiPath: '/api/bridge/client/metadata' });
      const needle = args.item.trim();
      const folded = foldText(needle);
      const matches = (items || []).filter(i =>
        i && i.type === 'env' && (
          i.id === needle ||
          (i.title && foldText(i.title) === folded) ||
          (i.projectApp && foldText(i.projectApp) === folded)
        )
      );
      if (matches.length === 0) {
        throw new Error(`No matching .env record found: ${needle}`);
      }
      if (matches.length > 1) {
        const list = matches.map(m => `${m.title} (${m.id})`).join(', ');
        throw new Error(`Multiple matching .env records found: ${list}. Specify the exact record ID.`);
      }
      const envMeta = matches[0];
      const vaultKeys = new Set(Array.isArray(envMeta.envKeys) ? envMeta.envKeys : []);

      return {
        recordTitle: envMeta.title,
        matched: [...templateKeys].filter(k => vaultKeys.has(k)),
        missingInVault: [...templateKeys].filter(k => !vaultKeys.has(k)),
        extraInVault: [...vaultKeys].filter(k => !templateKeys.has(k))
      };
    }

    throw new Error(`Unknown MCP tool: ${name}`);
  }

  async function handleJsonRpc(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' } };
    }

    // Notifications carry no id and expect no reply
    if (msg.id === undefined) return null;

    try {
      if (msg.method === 'initialize') {
        const requested = msg.params && msg.params.protocolVersion;
        const protocolVersion = SUPPORTED_PROTOCOLS.has(requested) ? requested : '2024-11-05';
        return {
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: 'vynk-mcp', version: readMcpVersion() }
          }
        };
      }

      if (msg.method === 'ping') {
        return { jsonrpc: '2.0', id: msg.id, result: {} };
      }

      if (msg.method === 'tools/list') {
        return { jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } };
      }

      if (msg.method === 'tools/call') {
        const toolName = msg.params && msg.params.name;
        const toolArgs = (msg.params && msg.params.arguments) || {};
        try {
          const out = await callTool(toolName, toolArgs);
          return {
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(out, null, 2) }],
              isError: false
            }
          };
        } catch (toolErr) {
          return {
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              content: [{ type: 'text', text: toolErr.message }],
              isError: true
            }
          };
        }
      }

      return {
        jsonrpc: '2.0',
        id: msg.id,
        error: { code: -32601, message: `Method not found: ${msg.method}` }
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id: msg.id,
        error: { code: -32603, message: err.message }
      };
    }
  }

  return { handleJsonRpc, callTool };
}

function attachStdioTransport(dispatcher, {
  input = process.stdin,
  output = process.stdout,
  errorOutput = process.stderr,
  maxMessageBytes = MAX_STDIO_MESSAGE_BYTES
} = {}) {
  let buffer = Buffer.alloc(0);
  let useContentLength = false;
  let draining = false;
  let pendingData = false;
  let discardingUntilNewline = false;

  function writeReply(reply) {
    if (!reply) return;
    const json = JSON.stringify(reply);
    if (useContentLength) {
      const len = Buffer.byteLength(json, 'utf8');
      output.write(`Content-Length: ${len}\r\n\r\n${json}`);
    } else {
      output.write(`${json}\n`);
    }
  }

  // Serialized drain loop prevents concurrent chunks from corrupting shared buffer state.
  async function drain() {
    if (draining) {
      pendingData = true;
      return;
    }
    draining = true;
    try {
      do {
        pendingData = false;
        while (buffer.length > 0) {
          if (discardingUntilNewline) {
            const nl = buffer.indexOf(0x0a);
            if (nl === -1) {
              buffer = Buffer.alloc(0);
              break;
            }
            buffer = buffer.subarray(nl + 1);
            discardingUntilNewline = false;
            continue;
          }

          const head = buffer.subarray(0, Math.min(buffer.length, 32)).toString('ascii');
          if (/^Content-Length:/i.test(head)) {
            useContentLength = true;
            const headerEnd = buffer.indexOf('\r\n\r\n');
            if (headerEnd === -1) {
              if (buffer.length > MAX_STDIO_HEADER_BYTES) {
                buffer = Buffer.alloc(0);
                writeReply({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Header too large' } });
              }
              break;
            }
            const headerText = buffer.subarray(0, headerEnd).toString('ascii');
            const m = /Content-Length:\s*(\d+)/i.exec(headerText);
            if (!m) {
              buffer = buffer.subarray(headerEnd + 4);
              writeReply({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Content-Length header' } });
              continue;
            }
            const bodyLen = Number(m[1]);
            if (!Number.isSafeInteger(bodyLen) || bodyLen < 0 || bodyLen > maxMessageBytes) {
              buffer = Buffer.alloc(0);
              writeReply({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message exceeds size limit' } });
              break;
            }
            const frameEnd = headerEnd + 4 + bodyLen;
            if (buffer.length < frameEnd) break;
            const bodyStr = buffer.subarray(headerEnd + 4, frameEnd).toString('utf8');
            buffer = buffer.subarray(frameEnd);
            try {
              writeReply(await dispatcher.handleJsonRpc(JSON.parse(bodyStr)));
            } catch {
              writeReply({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
            }
          } else {
            const nlIdx = buffer.indexOf(0x0a);
            if (nlIdx === -1) {
              if (buffer.length > maxMessageBytes) {
                buffer = Buffer.alloc(0);
                discardingUntilNewline = true;
                writeReply({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message exceeds size limit' } });
              }
              break;
            }
            if (nlIdx > maxMessageBytes) {
              buffer = buffer.subarray(nlIdx + 1);
              writeReply({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message exceeds size limit' } });
              continue;
            }
            const line = buffer.subarray(0, nlIdx).toString('utf8').trim();
            buffer = buffer.subarray(nlIdx + 1);
            if (!line) continue;
            try {
              writeReply(await dispatcher.handleJsonRpc(JSON.parse(line)));
            } catch {
              writeReply({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
            }
          }
        }
      } while (pendingData);
    } finally {
      draining = false;
    }
  }

  const onData = chunk => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
    buffer = buffer.length ? Buffer.concat([buffer, buf]) : buf;
    drain().catch(err => errorOutput.write(`vynk-mcp error: ${err.message}\n`));
  };

  input.on('data', onData);
  return {
    detach() {
      input.off('data', onData);
    }
  };
}

module.exports = {
  TOOLS,
  MAX_STDIO_MESSAGE_BYTES,
  readBridgeCredentials,
  callBridge,
  validateDotEnvTarget,
  isDotEnvGitignored,
  createMcpDispatcher,
  attachStdioTransport
};

if (require.main === module) {
  // Fail fast if VYNK_DATA_DIR is set to a non-absolute path
  resolveVynkDataDir(__dirname);
  attachStdioTransport(createMcpDispatcher());
}
