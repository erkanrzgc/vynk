/**
 * Vynk - Local Backend Server
 * Uses Native Node.js HTTP + Native node:sqlite (Zero External Dependencies)
 *
 * Hardening:
 * - Binds to 127.0.0.1 only (not reachable from the LAN)
 * - No CORS; Host header must be localhost/127.0.0.1 (DNS rebinding protection)
 * - Every /api request needs the per-start session token (X-Vault-Token header)
 * - Optional ephemeral RAM-only MCP/CLI bridge uses a separate 0600 file token (X-Vynk-Bridge-Token)
 *   and wipes automatically on vault lock, timeout, or process exit
 * - POST bodies must be application/json (blocks no-preflight cross-site writes)
 * - Only an allowlist of static assets is served (never data/ or source files)
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream');
const { DatabaseSync } = require('node:sqlite');
const {
  isValidVaultPayload,
  pickVaultFields,
  isTrashed,
  foldText,
  buildBridgeSyncPayload,
  isValidBridgeId,
  isValidBridgeField,
  getItemBridgeFieldNames,
  normalizeImportedItem
} = require('./vault-utils.js');
const { restrictFilePermissions, resolveVynkDataDir } = require('./node-security.js');

const DEFAULT_PORT = Number(process.env.PORT) || 3000;
const BIND_HOST = '127.0.0.1';
const ROOT_DIR = __dirname;
function defaultDbFile() {
  return path.join(resolveVynkDataDir(ROOT_DIR), 'vault.db');
}
function defaultPidFile() {
  return path.join(resolveVynkDataDir(ROOT_DIR), 'server.pid');
}
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const MAX_DRAIN_BYTES = 4 * MAX_BODY_BYTES;
const TOKEN_PLACEHOLDER = '__SESSION_TOKEN__';
const TOKEN_HEADER = 'x-vault-token';
const BRIDGE_TOKEN_HEADER = 'x-vynk-bridge-token';
const DEFAULT_BRIDGE_TTL_MS = 10 * 60 * 1000;
const MAX_BRIDGE_TTL_MS = 60 * 60 * 1000;
const DEFAULT_BRIDGE_APPROVAL_TTL_MS = 60 * 1000;
const MAX_PENDING_BRIDGE_APPROVALS = 20;
const SNAPSHOT_HEADER = 'x-vault-snapshot';
const DEFAULT_MAX_SNAPSHOTS = 50;
// Rapid successive saves are coalesced into one snapshot unless the client forces one
const DEFAULT_SNAPSHOT_INTERVAL_MS = 60 * 1000;
const HISTORY_ENTRY_RE = /^\/api\/vault\/history\/(\d{1,12})$/;
const BRIDGE_APPROVAL_ACTION_RE = /^\/api\/bridge\/approvals\/([a-f0-9]{16,64})\/(approve|deny|complete)$/;

// The portable build and HTTP server share this explicit public file list.
const STATIC_FILES = new Map(require('./web-files.json').map(file => ['/' + file, file]));
STATIC_FILES.set('/', 'index.html');
STATIC_FILES.set('/favicon.ico', 'assets/favicon.ico');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'"
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin'
};

class HttpError extends Error {
  constructor(status, message, details = null, code = null) {
    super(message);
    this.status = status;
    this.details = details;
    this.code = code;
  }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
}

function sendJson(res, status, obj, extraHeaders = {}) {
  send(res, status, JSON.stringify(obj), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
}

function isAllowedHost(hostHeader, port) {
  return hostHeader === `localhost:${port}` || hostHeader === `127.0.0.1:${port}`;
}

function isAllowedOrigin(req, port) {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') return false;
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  return origin === `http://localhost:${port}` || origin === `http://127.0.0.1:${port}`;
}

function isSymlinkPath(filePath) {
  try {
    return fs.lstatSync(filePath).isSymbolicLink();
  } catch {
    return false;
  }
}

function hasValidToken(req, token, headerName = TOKEN_HEADER) {
  if (!token) return false;
  const provided = Buffer.from(String(req.headers[headerName] || ''), 'utf8');
  const expected = Buffer.from(token, 'utf8');
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

function isJsonRequest(req) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  return type === 'application/json';
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const declaredLength = Number(req.headers['content-length'] || 0);
    if (declaredLength > MAX_BODY_BYTES) {
      reject(new HttpError(413, 'Kasa verisi çok büyük'));
      return;
    }

    const chunks = [];
    let received = 0;
    req.on('data', chunk => {
      received += chunk.length;
      if (received > MAX_DRAIN_BYTES) {
        req.destroy(); // abusive stream: stop reading entirely
        return;
      }
      // Past the limit we keep draining (without buffering) so the client gets a real 413
      if (received <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (received > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'Kasa verisi çok büyük'));
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new HttpError(400, 'Geçersiz kasa verisi'));
      }
    });
    req.on('error', reject);
  });
}

function createVaultStore(dbFile, { maxSnapshots = DEFAULT_MAX_SNAPSHOTS, snapshotIntervalMs = DEFAULT_SNAPSHOT_INTERVAL_MS } = {}) {
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS vault_storage (
      key TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS vault_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payload TEXT NOT NULL,
      saved_at TEXT NOT NULL
    );
  `);
  // Best-effort permission tightening on the SQLite database file
  try { restrictFilePermissions(dbFile); } catch { /* non-fatal on restricted/mocked envs */ }

  const selectStmt = db.prepare("SELECT payload FROM vault_storage WHERE key = 'current'");
  const upsertStmt = db.prepare(`
    INSERT INTO vault_storage (key, payload, updated_at)
    VALUES ('current', ?, ?)
    ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
  `);
  const deleteStmt = db.prepare("DELETE FROM vault_storage WHERE key = 'current'");
  const latestSnapshotStmt = db.prepare('SELECT saved_at FROM vault_history ORDER BY id DESC LIMIT 1');
  const insertSnapshotStmt = db.prepare('INSERT INTO vault_history (payload, saved_at) VALUES (?, ?)');
  const pruneSnapshotsStmt = db.prepare(
    'DELETE FROM vault_history WHERE id NOT IN (SELECT id FROM vault_history ORDER BY id DESC LIMIT ?)'
  );
  const listSnapshotsStmt = db.prepare('SELECT id, payload, saved_at FROM vault_history ORDER BY id DESC');
  const getSnapshotStmt = db.prepare('SELECT payload FROM vault_history WHERE id = ?');
  const clearSnapshotsStmt = db.prepare('DELETE FROM vault_history');

  function shouldSnapshot(force, nowMs) {
    if (force) return true;
    const latest = latestSnapshotStmt.get();
    return !latest || nowMs - Date.parse(latest.saved_at) >= snapshotIntervalMs;
  }

  return {
    read() {
      const row = selectStmt.get();
      return row ? JSON.parse(row.payload) : null;
    },
    // The version being replaced is kept in vault_history (still encrypted) before the overwrite
    write(payload, { forceSnapshot = false } = {}) {
      const nextText = JSON.stringify(payload);
      const now = new Date();
      db.exec('BEGIN IMMEDIATE');
      try {
        const current = selectStmt.get();
        if (current && current.payload !== nextText && shouldSnapshot(forceSnapshot, now.getTime())) {
          insertSnapshotStmt.run(current.payload, now.toISOString());
          pruneSnapshotsStmt.run(maxSnapshots);
        }
        upsertStmt.run(nextText, now.toISOString());
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    listSnapshots() {
      return listSnapshotsStmt.all().map(row => {
        let updatedAt = null;
        try {
          updatedAt = JSON.parse(row.payload).updatedAt || null;
        } catch {
          // a corrupt row is still listed so it can be cleared
        }
        return { id: Number(row.id), savedAt: row.saved_at, updatedAt };
      });
    },
    readSnapshot(id) {
      const row = getSnapshotStmt.get(id);
      return row ? JSON.parse(row.payload) : null;
    },
    clearSnapshots() {
      clearSnapshotsStmt.run();
    },
    wipe() {
      db.exec('BEGIN IMMEDIATE');
      try {
        deleteStmt.run();
        clearSnapshotsStmt.run();
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    close() {
      db.close();
    }
  };
}

function toSafeMetadataItem(item) {
  const envVars = Array.isArray(item.envVars) ? item.envVars : [];
  const envKeys = Array.isArray(item.envKeys)
    ? item.envKeys.filter(k => typeof k === 'string')
    : envVars.filter(e => e && typeof e.key === 'string').map(e => e.key);
  const fieldNames = Array.isArray(item.fieldNames)
    ? item.fieldNames.filter(k => typeof k === 'string')
    : envKeys;
  return {
    id: String(item.id || ''),
    type: String(item.type || 'login'),
    title: String(item.title || ''),
    tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
    url: String(item.url || ''),
    username: String(item.username || ''),
    sshHost: String(item.sshHost || ''),
    sshRole: String(item.sshRole || ''),
    sshDeployApps: String(item.sshDeployApps || ''),
    sshFingerprint: String(item.sshFingerprint || ''),
    agePublicKey: String(item.agePublicKey || ''),
    projectApp: String(item.kadranApp || ''),
    projectTarget: String(item.kadranServer || ''),
    envKeys,
    fieldNames,
    bridgeExposed: Boolean(item.bridgeExposed),
    hasPassword: Boolean(item.hasPassword),
    hasTotp: Boolean(item.hasTotp),
    isFavorite: Boolean(item.isFavorite),
    updatedAt: String(item.updatedAt || item.createdAt || '')
  };
}

// Ephemeral RAM-only bridge for local CLI (`vynk`) and Approval-Gated MCP (`mcp-server.js`).
// Disabled by default; never touches SQLite; wipes on lock, expiry, or process exit.
// Value requests are parked in a pending approval queue until the unlocked Vynk UI allows or denies
// them. Approvals are single-use and short-lived, and only expose env records explicitly marked
// `bridgeExposed`.
function createBridgeBroker(bridgeFile, getPort, { approvalTtlMs } = {}) {
  let activeItems = null;
  let bridgeToken = null;
  let expiryTimer = null;
  let expiresAtIso = null;
  const pendingApprovals = new Map();
  const effectiveApprovalTtlMs = Math.min(
    5 * 60 * 1000,
    Math.max(20, Number(approvalTtlMs) || DEFAULT_BRIDGE_APPROVAL_TTL_MS)
  );

  function removeTokenFile() {
    try {
      if (fs.existsSync(bridgeFile)) fs.unlinkSync(bridgeFile);
    } catch {
      // ignore already-removed file
    }
  }

  function cancelAllApprovals(status, message) {
    for (const approval of Array.from(pendingApprovals.values())) {
      if (approval.cleanup) approval.cleanup();
      approval.reject(new HttpError(status, message));
    }
    pendingApprovals.clear();
  }

  removeTokenFile(); // clean any stale file from an earlier crashed process

  function lock() {
    const hadPending = pendingApprovals.size > 0;
    activeItems = null;
    bridgeToken = null;
    expiresAtIso = null;
    if (expiryTimer) {
      clearTimeout(expiryTimer);
      expiryTimer = null;
    }
    if (hadPending) {
      cancelAllApprovals(423, 'Vynk köprüsü kilitlendi; onay isteği iptal edildi.');
    }
    removeTokenFile();
  }

  function sync(rawItems, rawTtlMs) {
    if (!Array.isArray(rawItems)) throw new HttpError(400, 'Geçersiz köprü verisi');
    // The server must never hold env values before user approval: reject any payload carrying them.
    const carriesEnvValues = rawItems.some(item =>
      item &&
      typeof item === 'object' &&
      Array.isArray(item.envVars) &&
      item.envVars.some(entry =>
        entry && typeof entry === 'object' && Object.prototype.hasOwnProperty.call(entry, 'value')
      )
    );
    if (carriesEnvValues) {
      throw new HttpError(400, 'Köprü senkronizasyonu .env değerleri içeremez; yalnızca değişken adları gönderin.');
    }
    const ttlMs = Math.min(
      MAX_BRIDGE_TTL_MS,
      Math.max(15000, Number(rawTtlMs) || DEFAULT_BRIDGE_TTL_MS)
    );

    if (!bridgeToken) {
      bridgeToken = crypto.randomBytes(32).toString('hex');
    }
    // Defense in depth: even if the browser sends full records, the server only retains safe metadata.
    activeItems = buildBridgeSyncPayload(rawItems);
    expiresAtIso = new Date(Date.now() + ttlMs).toISOString();

    if (expiryTimer) clearTimeout(expiryTimer);
    expiryTimer = setTimeout(lock, ttlMs);
    if (typeof expiryTimer.unref === 'function') expiryTimer.unref();

    fs.mkdirSync(path.dirname(bridgeFile), { recursive: true });
    const tokenPayload = JSON.stringify({
      port: getPort(),
      token: bridgeToken,
      expiresAt: expiresAtIso
    });
    // Refuse to follow an existing (or dangling) symbolic link when writing bridge.token.
    if (isSymlinkPath(bridgeFile)) {
      lock();
      throw new HttpError(500, 'Köprü anahtar dosyası sembolik bağlantı olamaz.');
    }
    // Tighten permissions/ACL before writing the token so it is never readable under inherited ACLs.
    // Fail closed: if the token cannot be locked down, delete it and keep the bridge disabled.
    let tokenFd = fs.openSync(bridgeFile, 'w', 0o600);
    try {
      restrictFilePermissions(bridgeFile);
      fs.writeSync(tokenFd, tokenPayload, null, 'utf8');
    } catch (err) {
      try { fs.closeSync(tokenFd); } catch { /* already closed */ }
      tokenFd = null;
      lock();
      throw new HttpError(500, `Köprü anahtar dosyası güvenli izinlerle oluşturulamadı: ${err.message}`);
    } finally {
      if (tokenFd !== null) fs.closeSync(tokenFd);
    }

    return {
      enabled: true,
      itemCount: activeItems.length,
      expiresAt: expiresAtIso
    };
  }

  function status() {
    return {
      enabled: Boolean(bridgeToken && activeItems),
      itemCount: activeItems ? activeItems.length : 0,
      expiresAt: expiresAtIso
    };
  }

  function verifyClientRequest(req) {
    if (!bridgeToken || !activeItems) {
      throw new HttpError(423, 'Vynk köprüsü kilitli. Vynk Ayarlar ekranından MCP & CLI Köprüsünü etkinleştirin.', null, 'BRIDGE_LOCKED');
    }
    if (!hasValidToken(req, bridgeToken, BRIDGE_TOKEN_HEADER)) {
      throw new HttpError(401, 'Geçersiz köprü anahtarı', null, 'UNAUTHORIZED');
    }
  }

  function listMetadata() {
    return (activeItems || []).map(toSafeMetadataItem);
  }

  function resolveEnvRecord(query) {
    if (typeof query !== 'string' || !query.trim()) {
      throw new HttpError(400, 'Kayıt kimliği veya başlığı gerekli');
    }
    const needle = query.trim();
    const folded = foldText(needle);
    const envItems = (activeItems || []).filter(i => i.type === 'env');

    // Exact-only matching: id, folded title, or folded app name. Never fuzzy/substring match.
    const matches = envItems.filter(i =>
      i.id === needle ||
      (i.title && foldText(i.title) === folded) ||
      (i.kadranApp && foldText(i.kadranApp) === folded)
    );

    if (matches.length === 0) {
      throw new HttpError(404, `Eşleşen .env kaydı bulunamadı: ${needle}`, null, 'NOT_FOUND');
    }
    if (matches.length > 1) {
      const candidates = matches.map(i => ({
        id: String(i.id),
        title: String(i.title || ''),
        app: String(i.kadranApp || '')
      }));
      throw new HttpError(
        409,
        `Birden fazla eşleşen .env kaydı var: ${candidates.map(c => `${c.title} (${c.id})`).join(', ')}. Kayıt kimliğiyle belirtin.`,
        { candidates },
        'AMBIGUOUS'
      );
    }
    return matches[0];
  }

  function toEnvRecord(item) {
    return {
      id: String(item.id),
      title: String(item.title || ''),
      app: String(item.kadranApp || ''),
      target: String(item.kadranServer || ''),
      envVars: (Array.isArray(item.envVars) ? item.envVars : [])
        .filter(e => e && typeof e.key === 'string' && typeof e.value === 'string')
        .map(e => ({ key: e.key, value: e.value }))
    };
  }

  function findEnvRecord(query) {
    const match = resolveEnvRecord(query);
    if (match.bridgeExposed !== true) {
      throw new HttpError(403, `"${match.title || match.id}" kaydı köprüye açık değil. Vynk'te düzenleyip "Köprüye aç" seçeneğini işaretleyin.`);
    }
    return toEnvRecord(match);
  }

  function parkApproval(spec, { signal } = {}) {
    if (pendingApprovals.size >= MAX_PENDING_BRIDGE_APPROVALS) {
      throw new HttpError(429, 'Çok fazla bekleyen köprü onayı var. Vynk ekranındaki istekleri yanıtlayın.', null, 'TOO_MANY_APPROVALS');
    }
    if (signal && signal.aborted) {
      return Promise.reject(new HttpError(499, 'İstemci bağlantıyı kapattı; onay isteği iptal edildi.', null, 'CLIENT_ABORTED'));
    }

    const id = crypto.randomBytes(16).toString('hex');
    const now = Date.now();
    const expiresAt = now + effectiveApprovalTtlMs;

    return new Promise((resolve, reject) => {
      const approval = {
        id,
        kind: spec.kind || 'env',
        recordId: String(spec.recordId || ''),
        recordTitle: String(spec.recordTitle || ''),
        recordType: String(spec.recordType || 'env'),
        recordApp: String(spec.recordApp || ''),
        recordServer: String(spec.recordServer || ''),
        keys: Array.isArray(spec.keys) ? spec.keys.slice() : [],
        pendingCreateRecord: spec.pendingCreateRecord || null,
        committing: false,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(expiresAt).toISOString(),
        settled: false,
        timer: null,
        cleanup: null,
        resolve: value => {
          if (approval.settled) return;
          approval.settled = true;
          if (approval.cleanup) approval.cleanup();
          resolve(value);
        },
        reject: err => {
          if (approval.settled) return;
          approval.settled = true;
          if (approval.cleanup) approval.cleanup();
          reject(err);
        }
      };

      const onAbort = () => {
        if (approval.settled) return;
        pendingApprovals.delete(id);
        approval.pendingCreateRecord = null;
        approval.reject(new HttpError(499, 'İstemci bağlantıyı kapattı; onay isteği iptal edildi.', null, 'CLIENT_ABORTED'));
      };

      approval.cleanup = () => {
        if (approval.timer) {
          clearTimeout(approval.timer);
          approval.timer = null;
        }
        if (signal) signal.removeEventListener('abort', onAbort);
      };

      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      approval.timer = setTimeout(() => {
        if (approval.settled) return;
        pendingApprovals.delete(id);
        approval.pendingCreateRecord = null;
        approval.reject(new HttpError(408, 'Köprü değer isteğinin onay süresi doldu.', null, 'APPROVAL_EXPIRED'));
      }, effectiveApprovalTtlMs);
      if (typeof approval.timer.unref === 'function') approval.timer.unref();
      pendingApprovals.set(id, approval);
    });
  }

  function requestEnvAccess(query, { signal } = {}) {
    const match = resolveEnvRecord(query);
    if (match.bridgeExposed !== true) {
      throw new HttpError(403, `"${match.title || match.id}" kaydı köprüye açık değil. Vynk'te düzenleyip "Köprüye aç" seçeneğini işaretleyin.`, null, 'NOT_EXPOSED');
    }
    const keys = (Array.isArray(match.envKeys) ? match.envKeys : [])
      .filter(key => typeof key === 'string');
    return parkApproval({
      kind: 'env',
      recordId: match.id,
      recordTitle: match.title,
      recordType: 'env',
      recordApp: match.kadranApp,
      recordServer: match.kadranServer,
      keys
    }, { signal });
  }

  function requestFieldsAccess(recordId, rawFields, { signal } = {}) {
    if (!isValidBridgeId(recordId)) {
      throw new HttpError(400, 'Geçersiz kayıt kimliği.', null, 'INVALID_ID');
    }
    if (!Array.isArray(rawFields) || rawFields.length === 0) {
      throw new HttpError(400, 'En az bir alan adı gerekli.', null, 'INVALID_FIELD');
    }
    const fields = [];
    const seen = new Set();
    for (const f of rawFields) {
      if (!isValidBridgeField(f)) {
        throw new HttpError(400, `Geçersiz alan adı: ${String(f)}`, null, 'INVALID_FIELD');
      }
      if (!seen.has(f)) {
        seen.add(f);
        fields.push(f);
      }
    }
    const match = (activeItems || []).find(i => i && String(i.id) === recordId);
    if (!match) {
      throw new HttpError(404, `Kayıt bulunamadı: ${recordId}`, null, 'NOT_FOUND');
    }
    if (match.bridgeExposed !== true) {
      throw new HttpError(403, `"${match.title || match.id}" kaydı köprüye açık değil.`, null, 'NOT_EXPOSED');
    }
    const available = new Set(Array.isArray(match.fieldNames) ? match.fieldNames : (match.envKeys || []));
    const missing = fields.filter(f => !available.has(f));
    if (missing.length > 0) {
      throw new HttpError(404, `Kayıtta istenen alan bulunamadı: ${missing.join(', ')}`, null, 'NOT_FOUND');
    }
    return parkApproval({
      kind: 'fields',
      recordId: match.id,
      recordTitle: match.title,
      recordType: match.type,
      recordApp: match.kadranApp,
      recordServer: match.kadranServer,
      keys: fields
    }, { signal });
  }

  function requestCreateRecord(rawRecord, { signal } = {}) {
    if (!rawRecord || typeof rawRecord !== 'object' || Array.isArray(rawRecord)) {
      throw new HttpError(400, 'Geçersiz kayıt verisi.', null, 'INVALID_REQUEST');
    }
    // Always create a brand-new record; strip any client-supplied id.
    const candidate = { ...rawRecord };
    delete candidate.id;
    const normalized = normalizeImportedItem(candidate);
    if (!normalized || !normalized.title || !String(rawRecord.title || '').trim()) {
      throw new HttpError(400, 'Kayıt başlığı ve geçerli türü gerekli.', null, 'INVALID_REQUEST');
    }
    if (normalized.type === 'env' && Array.isArray(rawRecord.envVars)) {
      normalized.envVars = rawRecord.envVars
        .filter(e => e && typeof e.key === 'string' && e.key.trim() && typeof e.value === 'string')
        .map(e => ({ key: e.key.trim(), value: e.value }));
    }
    if (rawRecord.bridgeExposed === true) {
      normalized.bridgeExposed = true;
    }
    if (typeof rawRecord.kadranApp === 'string') normalized.kadranApp = rawRecord.kadranApp.trim();
    if (typeof rawRecord.kadranServer === 'string') normalized.kadranServer = rawRecord.kadranServer.trim();
    delete normalized.id;

    const keys = getItemBridgeFieldNames(normalized);
    if (keys.length === 0) {
      throw new HttpError(400, 'Kayıt en az bir dolu alan içermelidir.', null, 'INVALID_REQUEST');
    }
    return parkApproval({
      kind: 'create',
      recordId: '',
      recordTitle: normalized.title,
      recordType: normalized.type,
      recordApp: normalized.kadranApp || '',
      recordServer: normalized.kadranServer || '',
      keys,
      pendingCreateRecord: normalized
    }, { signal });
  }

  function listApprovals() {
    return Array.from(pendingApprovals.values())
      .filter(a => !a.committing)
      .map(a => ({
        id: a.id,
        kind: a.kind,
        recordId: a.recordId,
        recordTitle: a.recordTitle,
        recordType: a.recordType,
        recordApp: a.recordApp,
        recordServer: a.recordServer,
        keys: a.keys.slice(),
        createdAt: a.createdAt,
        expiresAt: a.expiresAt
      }));
  }

  function validateApprovalFieldValues(approval, body) {
    const supplied = body && body.values && typeof body.values === 'object' && !Array.isArray(body.values)
      ? body.values
      : null;
    if (!supplied) {
      throw new HttpError(400, 'Onay için values nesnesi gerekli.');
    }
    const suppliedKeys = Object.keys(supplied).sort();
    const requestedKeys = approval.keys.slice().sort();
    if (suppliedKeys.length !== requestedKeys.length || requestedKeys.some((k, i) => k !== suppliedKeys[i])) {
      throw new HttpError(400, 'Gönderilen alan adları istekteki adlarla birebir eşleşmiyor.');
    }
    const clean = {};
    for (const k of approval.keys) {
      if (typeof supplied[k] !== 'string') {
        throw new HttpError(400, 'Onay değerleri geçersiz.');
      }
      clean[k] = supplied[k];
    }
    return clean;
  }

  function validateApprovalValues(approval, body) {
    const supplied = body && Array.isArray(body.envVars) ? body.envVars : null;
    if (!supplied) {
      throw new HttpError(400, 'Onay için envVars değerleri gerekli.');
    }
    if (supplied.length !== approval.keys.length) {
      throw new HttpError(400, 'Gönderilen değişken adları istekteki adlarla birebir eşleşmiyor.');
    }
    const seen = new Set();
    const envVars = [];
    for (const entry of supplied) {
      if (!entry || typeof entry.key !== 'string' || typeof entry.value !== 'string') {
        throw new HttpError(400, 'Onay değerleri geçersiz.');
      }
      if (seen.has(entry.key)) {
        throw new HttpError(400, 'Onay değerlerinde yinelenen değişken adı var.');
      }
      seen.add(entry.key);
      envVars.push({ key: entry.key, value: entry.value });
    }
    const requestedKeys = approval.keys.slice().sort();
    const suppliedKeys = envVars.map(e => e.key).sort();
    if (requestedKeys.some((key, index) => key !== suppliedKeys[index])) {
      throw new HttpError(400, 'Gönderilen değişken adları istekteki adlarla birebir eşleşmiyor.');
    }
    return envVars;
  }

  function decideApproval(id, action, body) {
    const approval = pendingApprovals.get(id);
    if (!approval) {
      throw new HttpError(404, 'Onay isteği bulunamadı veya zaten kullanıldı.', null, 'NOT_FOUND');
    }

    if (action === 'deny') {
      pendingApprovals.delete(id);
      approval.pendingCreateRecord = null;
      if (approval.cleanup) approval.cleanup();
      approval.reject(new HttpError(403, `Köprü değer isteği kullanıcı tarafından reddedildi: ${approval.recordTitle || approval.recordId}`, null, 'APPROVAL_DENIED'));
      return { id, approved: false, recordId: approval.recordId };
    }

    if (action === 'complete') {
      if (approval.kind !== 'create' || !approval.committing) {
        throw new HttpError(400, 'Tamamlanacak kayıt oluşturma onayı yok.');
      }
      pendingApprovals.delete(id);
      approval.pendingCreateRecord = null;
      if (approval.cleanup) approval.cleanup();
      if (!body || !isValidBridgeId(body.id)) {
        approval.reject(new HttpError(500, 'Kayıt oluşturulamadı.'));
        return { id, completed: false };
      }
      approval.resolve({
        created: true,
        id: String(body.id),
        title: String(body.title || approval.recordTitle),
        type: String(body.type || approval.recordType)
      });
      return { id, completed: true, recordId: String(body.id) };
    }

    if (approval.kind === 'create') {
      if (approval.committing) {
        throw new HttpError(409, 'Onay zaten işleniyor.');
      }
      if (!bridgeToken || !activeItems) {
        pendingApprovals.delete(id);
        approval.pendingCreateRecord = null;
        approval.reject(new HttpError(423, 'Vynk köprüsü kilitlendi; onay isteği iptal edildi.', null, 'BRIDGE_LOCKED'));
        return { id, approved: false, recordId: '' };
      }
      approval.committing = true;
      const record = approval.pendingCreateRecord;
      approval.pendingCreateRecord = null;
      return { id, approved: true, kind: 'create', record };
    }

    if (approval.kind === 'fields') {
      const values = validateApprovalFieldValues(approval, body);
      pendingApprovals.delete(id);
      if (approval.cleanup) approval.cleanup();
      if (!bridgeToken || !activeItems) {
        approval.reject(new HttpError(423, 'Vynk köprüsü kilitlendi; onay isteği iptal edildi.', null, 'BRIDGE_LOCKED'));
        return { id, approved: false, recordId: approval.recordId };
      }
      const current = activeItems.find(i => i && String(i.id) === approval.recordId);
      if (!current || current.bridgeExposed !== true) {
        approval.reject(new HttpError(403, 'Kayıt artık köprüye açık değil; onay iptal edildi.', null, 'NOT_EXPOSED'));
        return { id, approved: false, recordId: approval.recordId };
      }
      approval.resolve({
        id: String(current.id),
        title: String(current.title || ''),
        values
      });
      return { id, approved: true, recordId: approval.recordId };
    }

    // Validate the browser-supplied values before consuming the pending request.
    const envVars = validateApprovalValues(approval, body);
    pendingApprovals.delete(id);
    if (approval.cleanup) approval.cleanup();

    // Re-check current bridge state at approval time so revocation/exposure changes take effect.
    if (!bridgeToken || !activeItems) {
      approval.reject(new HttpError(423, 'Vynk köprüsü kilitlendi; onay isteği iptal edildi.', null, 'BRIDGE_LOCKED'));
      return { id, approved: false, recordId: approval.recordId };
    }
    const current = activeItems.find(i => i.type === 'env' && String(i.id) === approval.recordId);
    if (!current || current.bridgeExposed !== true) {
      approval.reject(new HttpError(403, 'Kayıt artık köprüye açık değil; onay iptal edildi.', null, 'NOT_EXPOSED'));
      return { id, approved: false, recordId: approval.recordId };
    }
    // Deliver values only to the waiting request; never store them on the bridge snapshot.
    approval.resolve({
      id: String(current.id),
      title: String(current.title || ''),
      app: String(current.kadranApp || ''),
      target: String(current.kadranServer || ''),
      envVars
    });
    return { id, approved: true, recordId: approval.recordId };
  }

  return {
    lock,
    sync,
    status,
    verifyClientRequest,
    listMetadata,
    findEnvRecord,
    requestEnvAccess,
    requestFieldsAccess,
    requestCreateRecord,
    listApprovals,
    decideApproval
  };
}

async function handleBridgeClientApi(req, res, pathname, bridge) {
  if (pathname === '/api/bridge/client/ping') {
    if (req.method !== 'GET') throw new HttpError(405, 'Desteklenmeyen istek');
    sendJson(res, 200, bridge.status());
    return;
  }

  bridge.verifyClientRequest(req);

  if (pathname === '/api/bridge/client/metadata') {
    if (req.method !== 'GET') throw new HttpError(405, 'Desteklenmeyen istek');
    sendJson(res, 200, { items: bridge.listMetadata() });
    return;
  }

  if (pathname === '/api/bridge/client/env') {
    if (req.method !== 'POST') throw new HttpError(405, 'Desteklenmeyen istek');
    if (!isJsonRequest(req)) throw new HttpError(415, 'JSON bekleniyor');
    const body = await readJsonBody(req);
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.once('close', onClose);
    try {
      const record = await bridge.requestEnvAccess(body.idOrTitle, { signal: abortController.signal });
      sendJson(res, 200, record);
    } finally {
      res.off('close', onClose);
    }
    return;
  }

  if (pathname === '/api/bridge/client/fields') {
    if (req.method !== 'POST') throw new HttpError(405, 'Desteklenmeyen istek');
    if (!isJsonRequest(req)) throw new HttpError(415, 'JSON bekleniyor');
    const body = await readJsonBody(req);
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.once('close', onClose);
    try {
      const result = await bridge.requestFieldsAccess(body.id, body.fields, { signal: abortController.signal });
      sendJson(res, 200, result);
    } finally {
      res.off('close', onClose);
    }
    return;
  }

  if (pathname === '/api/bridge/client/create') {
    if (req.method !== 'POST') throw new HttpError(405, 'Desteklenmeyen istek');
    if (!isJsonRequest(req)) throw new HttpError(415, 'JSON bekleniyor');
    const body = await readJsonBody(req);
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.once('close', onClose);
    try {
      const created = await bridge.requestCreateRecord(body.record, { signal: abortController.signal });
      sendJson(res, 201, created);
    } finally {
      res.off('close', onClose);
    }
    return;
  }

  throw new HttpError(404, 'Bulunamadı');
}

async function handleApi(req, res, pathname, store, bridge) {
  if (pathname === '/api/vault') {
    if (req.method === 'GET') {
      const payload = store.read();
      sendJson(res, 200, payload ? { exists: true, ...payload } : { exists: false });
      return;
    }
    if (req.method === 'POST') {
      if (!isJsonRequest(req)) throw new HttpError(415, 'JSON bekleniyor');
      const payload = await readJsonBody(req);
      if (!isValidVaultPayload(payload)) throw new HttpError(400, 'Geçersiz kasa verisi');
      const forceSnapshot = String(req.headers[SNAPSHOT_HEADER] || '').toLowerCase() === 'force';
      store.write(pickVaultFields(payload), { forceSnapshot });
      sendJson(res, 200, { success: true, savedAt: new Date().toISOString() });
      return;
    }
    throw new HttpError(405, 'Desteklenmeyen istek');
  }

  if (pathname === '/api/vault/history') {
    if (req.method !== 'GET') throw new HttpError(405, 'Desteklenmeyen istek');
    sendJson(res, 200, { entries: store.listSnapshots() });
    return;
  }

  if (pathname === '/api/vault/history/clear') {
    if (req.method !== 'POST') throw new HttpError(405, 'Desteklenmeyen istek');
    store.clearSnapshots();
    sendJson(res, 200, { success: true });
    return;
  }

  const historyMatch = HISTORY_ENTRY_RE.exec(pathname);
  if (historyMatch) {
    if (req.method !== 'GET') throw new HttpError(405, 'Desteklenmeyen istek');
    const snapshot = store.readSnapshot(Number(historyMatch[1]));
    if (!snapshot) throw new HttpError(404, 'Sürüm bulunamadı');
    sendJson(res, 200, pickVaultFields(snapshot));
    return;
  }

  if (pathname === '/api/vault/wipe') {
    if (req.method !== 'POST') throw new HttpError(405, 'Desteklenmeyen istek');
    bridge.lock();
    store.wipe();
    sendJson(res, 200, { success: true });
    return;
  }

  if (pathname === '/api/bridge/status') {
    if (req.method !== 'GET') throw new HttpError(405, 'Desteklenmeyen istek');
    sendJson(res, 200, bridge.status());
    return;
  }

  if (pathname === '/api/bridge/sync') {
    if (req.method !== 'POST') throw new HttpError(405, 'Desteklenmeyen istek');
    if (!isJsonRequest(req)) throw new HttpError(415, 'JSON bekleniyor');
    const body = await readJsonBody(req);
    sendJson(res, 200, bridge.sync(body.items, body.ttlMs));
    return;
  }

  if (pathname === '/api/bridge/lock') {
    if (req.method !== 'POST') throw new HttpError(405, 'Desteklenmeyen istek');
    bridge.lock();
    sendJson(res, 200, { enabled: false });
    return;
  }

  if (pathname === '/api/bridge/approvals') {
    if (req.method !== 'GET') throw new HttpError(405, 'Desteklenmeyen istek');
    sendJson(res, 200, { approvals: bridge.listApprovals() });
    return;
  }

  const approvalMatch = BRIDGE_APPROVAL_ACTION_RE.exec(pathname);
  if (approvalMatch) {
    if (req.method !== 'POST') throw new HttpError(405, 'Desteklenmeyen istek');
    const action = approvalMatch[2];
    let body = null;
    if (action === 'approve' || action === 'complete') {
      if (isJsonRequest(req)) {
        body = await readJsonBody(req);
      } else if (action === 'complete') {
        throw new HttpError(415, 'JSON bekleniyor');
      }
    }
    sendJson(res, 200, bridge.decideApproval(approvalMatch[1], action, body));
    return;
  }

  throw new HttpError(404, 'Bulunamadı');
}

function resolveStaticFile(pathname) {
  if (STATIC_FILES.has(pathname)) {
    return path.join(ROOT_DIR, STATIC_FILES.get(pathname));
  }
  return null;
}

function serveStatic(req, res, pathname, token) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    throw new HttpError(405, 'Desteklenmeyen istek');
  }

  const filePath = resolveStaticFile(pathname);
  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new HttpError(404, 'Dosya bulunamadı.');
  }

  const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()];

  if (filePath.endsWith('index.html')) {
    // The token is generated per server start, so the page must never be cached
    const html = fs.readFileSync(filePath, 'utf8').replace(TOKEN_PLACEHOLDER, token);
    send(res, 200, req.method === 'HEAD' ? undefined : html, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store'
    });
    return;
  }

  res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': contentType, 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  // pipeline handles read errors (e.g. file removed after stat) instead of crashing the process
  pipeline(fs.createReadStream(filePath), res, err => {
    if (err) {
      console.error('Statik dosya gönderilemedi:', err.code || err.message);
      res.destroy();
    }
  });
}

function parsePathname(rawUrl, port) {
  try {
    return new URL(rawUrl, `http://localhost:${port}`).pathname;
  } catch {
    throw new HttpError(400, 'Geçersiz istek');
  }
}

function createServer({ dbFile, bridgeFile, token, maxSnapshots, snapshotIntervalMs, approvalTtlMs }) {
  if (typeof token !== 'string' || token.length < 32) {
    throw new Error('createServer: a session token of at least 32 characters is required');
  }

  const resolvedDbFile = dbFile || defaultDbFile();
  const resolvedBridgeFile = bridgeFile || path.join(path.dirname(resolvedDbFile), 'bridge.token');
  const store = createVaultStore(resolvedDbFile, { maxSnapshots, snapshotIntervalMs });
  let server;
  const bridge = createBridgeBroker(
    resolvedBridgeFile,
    () => (server && server.address() ? server.address().port : DEFAULT_PORT),
    { approvalTtlMs }
  );

  server = http.createServer(async (req, res) => {
    try {
      const { port } = server.address();
      if (!isAllowedHost(req.headers.host, port)) {
        throw new HttpError(403, 'Erişim reddedildi');
      }

      const pathname = parsePathname(req.url, port);

      if (pathname === '/api' || pathname.startsWith('/api/')) {
        if (!isAllowedOrigin(req, port)) {
          throw new HttpError(403, 'Erişim reddedildi');
        }
      }

      if (pathname.startsWith('/api/bridge/client/')) {
        await handleBridgeClientApi(req, res, pathname, bridge);
        return;
      }

      if (pathname === '/api' || pathname.startsWith('/api/')) {
        if (!hasValidToken(req, token)) throw new HttpError(401, 'Yetkisiz istek');
        await handleApi(req, res, pathname, store, bridge);
        return;
      }

      serveStatic(req, res, pathname, token);
    } catch (err) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (err instanceof HttpError) {
        // A rejected oversized body may still be in flight; never reuse that socket
        const headers = err.status === 413 ? { Connection: 'close' } : {};
        const payload = {
          error: err.message,
          ...(err.code ? { code: err.code } : {}),
          ...(err.details && typeof err.details === 'object' ? err.details : {})
        };
        sendJson(res, err.status, payload, headers);
        return;
      }
      console.error('İstek işlenemedi:', err);
      sendJson(res, 500, { error: 'Beklenmeyen bir hata oluştu' });
    }
  });

  server.headersTimeout = 15000;
  server.keepAliveTimeout = 5000;
  server.requestTimeout = 90000;

  server.on('close', () => {
    bridge.lock();
    store.close();
  });
  return server;
}

module.exports = { createServer };

if (require.main === module) {
  const dbFile = defaultDbFile();
  const pidFile = defaultPidFile();
  const token = crypto.randomBytes(32).toString('hex');
  const server = createServer({ dbFile, token });

  const removeOwnPidFile = () => {
    try {
      const raw = fs.readFileSync(pidFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.pid === process.pid) {
        fs.unlinkSync(pidFile);
      }
    } catch {
      // already absent or owned by another instance
    }
  };

  const cleanExit = () => {
    removeOwnPidFile();
    server.close(() => process.exit(0));
  };
  process.on('exit', removeOwnPidFile);
  process.on('SIGINT', cleanExit);
  process.on('SIGTERM', cleanExit);

  server.on('error', err => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${DEFAULT_PORT} zaten kullanımda. Vynk zaten açık olabilir veya başka bir program bu portu kullanıyor.`);
    } else {
      console.error('Sunucu başlatılamadı:', err.message);
    }
    process.exit(1);
  });

  server.listen(DEFAULT_PORT, BIND_HOST, () => {
    try {
      fs.mkdirSync(path.dirname(pidFile), { recursive: true });
      fs.writeFileSync(
        pidFile,
        JSON.stringify({ pid: process.pid, port: DEFAULT_PORT, startedAt: new Date().toISOString() }),
        { encoding: 'utf8', mode: 0o600 }
      );
      try { restrictFilePermissions(pidFile); } catch { /* non-fatal */ }
    } catch {
      // non-fatal
    }
    console.log(`=======================================================`);
    console.log(`🛡️  Vynk Yerel Sunucusu Başlatıldı`);
    console.log(`👉  URL: http://localhost:${DEFAULT_PORT}`);
    console.log(`📁  SQLite Veritabanı: ${dbFile}`);
    console.log(`=======================================================`);
  });
}
