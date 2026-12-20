/**
 * Vynk - Infrastructure & SecOps Utilities (Zero Dependencies)
 * For self-hosted server & developer workflows:
 * - RFC 4253 OpenSSH public key wire-format verification & SHA256:... fingerprint (Web Crypto)
 * - Forced-command authorized_keys line builder (admin & -deploy=app1,app2 scopes)
 * - BIP-173 Bech32 checksum verification for age public (age1...) & secret (AGE-SECRET-KEY-1...) keys
 * - .env / systemd EnvironmentFile parser, serializer & 32-byte hex token generator
 * - Single-use TOTP recovery codes parser & usage tracker (<= 3 low-codes threshold)
 */
(function (root) {
  const cryptoApi = root.crypto;

  const SSH_KEY_TYPES = new Set([
    'ssh-ed25519',
    'ssh-rsa',
    'ecdsa-sha2-nistp256',
    'ecdsa-sha2-nistp384',
    'ecdsa-sha2-nistp521',
    'sk-ssh-ed25519@openssh.com',
    'sk-ecdsa-sha2-nistp256@openssh.com'
  ]);

  const KADRAN_CONNECT_PATH = '/usr/local/lib/kadran/kadran-connect';
  const KADRAN_APP_NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
  const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  const BECH32_GENERATORS = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  const AGE_DATA_CHAR_LENGTH = 52; // 32-byte X25519 key -> ceil(256 / 5) = 52 5-bit words
  const LOW_RECOVERY_CODES_THRESHOLD = 3;
  const MAX_RECOVERY_CODES = 32;
  const MAX_ENV_VARS = 200;

  function base64ToBytes(b64) {
    if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 === 1) {
      throw new Error('INVALID_BASE64');
    }
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToBase64NoPad(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/=+$/, '');
  }

  // Reads the RFC 4253 length-prefixed key type string at the start of an SSH public key blob
  function readWireKeyType(blob) {
    if (!(blob instanceof Uint8Array) || blob.length < 12) {
      throw new Error('INVALID_SSH_WIRE_BLOB');
    }
    const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
    const typeLen = view.getUint32(0, false);
    if (typeLen === 0 || typeLen > 64 || 4 + typeLen >= blob.length) {
      throw new Error('INVALID_SSH_WIRE_BLOB');
    }
    return new TextDecoder().decode(blob.subarray(4, 4 + typeLen));
  }

  // Extracts `<type> <base64> [comment]` from a plain pubkey, authorized_keys line, or known_hosts line
  function extractSshPublicKeyTokens(rawLine) {
    if (typeof rawLine !== 'string') throw new Error('EMPTY_SSH_KEY');
    const line = rawLine.trim().split(/\r?\n/)[0].trim();
    if (!line || line.startsWith('#')) throw new Error('EMPTY_SSH_KEY');

    // Tokenize respecting double-quoted options in authorized_keys (e.g. command="...",restrict)
    const tokens = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i - 1] !== '\\') {
        inQuotes = !inQuotes;
        current += ch;
      } else if (!inQuotes && /\s/.test(ch)) {
        if (current) { tokens.push(current); current = ''; }
      } else {
        current += ch;
      }
    }
    if (inQuotes) throw new Error('MALFORMED_SSH_OPTIONS');
    if (current) tokens.push(current);

    const typeIdx = tokens.findIndex(tok => SSH_KEY_TYPES.has(tok));
    if (typeIdx === -1 || typeIdx + 1 >= tokens.length) {
      throw new Error('UNRECOGNIZED_SSH_KEY_TYPE');
    }

    const keyType = tokens[typeIdx];
    const keyBase64 = tokens[typeIdx + 1];
    const comment = tokens.slice(typeIdx + 2).join(' ').trim();
    const prefix = typeIdx > 0 ? tokens.slice(0, typeIdx).join(' ') : '';

    return { keyType, keyBase64, comment, prefix };
  }

  // Validates wire structure and computes OpenSSH's exact `SHA256:...` fingerprint
  async function parseSshPublicKey(rawLine) {
    const { keyType, keyBase64, comment, prefix } = extractSshPublicKeyTokens(rawLine);
    const blob = base64ToBytes(keyBase64);
    const wireType = readWireKeyType(blob);
    if (wireType !== keyType) {
      throw new Error('SSH_KEY_TYPE_MISMATCH');
    }

    const digest = new Uint8Array(await cryptoApi.subtle.digest('SHA-256', blob));
    const fingerprint = `SHA256:${bytesToBase64NoPad(digest)}`;
    const canonicalKey = comment ? `${keyType} ${keyBase64} ${comment}` : `${keyType} ${keyBase64}`;

    return {
      keyType,
      keyBase64,
      comment,
      prefix,
      canonicalKey,
      fingerprint
    };
  }

  // Validates comma-separated Kadran app names for `-deploy=app1,app2` (mirrors connproto.ParseDeployScope)
  function parseDeployApps(rawScope) {
    if (typeof rawScope !== 'string' || !rawScope.trim()) {
      throw new Error('EMPTY_DEPLOY_SCOPE');
    }
    const seen = new Set();
    const apps = [];
    for (const part of rawScope.split(',')) {
      const name = part.trim();
      if (!name || !KADRAN_APP_NAME_RE.test(name)) {
        throw new Error('INVALID_KADRAN_APP_NAME');
      }
      if (!seen.has(name)) {
        seen.add(name);
        apps.push(name);
      }
    }
    if (apps.length === 0) throw new Error('EMPTY_DEPLOY_SCOPE');
    return apps;
  }

  // Builds a forced-command authorized_keys entry for Kadran (`admin` or `deploy` role)
  async function buildKadranAuthorizedKey(rawPublicKey, { role = 'admin', deployApps = '' } = {}) {
    const parsed = await parseSshPublicKey(rawPublicKey);
    let command = KADRAN_CONNECT_PATH;
    if (role === 'deploy') {
      const apps = parseDeployApps(deployApps);
      command = `${KADRAN_CONNECT_PATH} -deploy=${apps.join(',')}`;
    } else if (role !== 'admin') {
      throw new Error('INVALID_KADRAN_ROLE');
    }
    return `command="${command}",restrict ${parsed.canonicalKey}`;
  }

  // BIP-173 Bech32 checksum verification for `age1...` and `AGE-SECRET-KEY-1...`
  function bech32Polymod(values) {
    let chk = 1;
    for (let i = 0; i < values.length; i++) {
      const top = chk >>> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ values[i];
      for (let b = 0; b < 5; b++) {
        if ((top >>> b) & 1) chk ^= BECH32_GENERATORS[b];
      }
    }
    return chk;
  }

  function bech32HrpExpand(hrp) {
    const out = [];
    for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >>> 5);
    out.push(0);
    for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
    return out;
  }

  function verifyBech32(str, expectedHrp) {
    if (typeof str !== 'string') return false;
    const trimmed = str.trim();
    if (!trimmed) return false;
    // BIP-173 forbids mixed case
    if (trimmed !== trimmed.toLowerCase() && trimmed !== trimmed.toUpperCase()) {
      return false;
    }
    const lower = trimmed.toLowerCase();
    const sep = lower.lastIndexOf('1');
    if (sep < 1 || sep + 7 > lower.length) return false;

    const hrp = lower.slice(0, sep);
    if (hrp !== expectedHrp) return false;

    const dataPart = lower.slice(sep + 1);
    // 52 5-bit data words + 6 checksum words = 58 chars for standard X25519 age keys
    if (dataPart.length !== AGE_DATA_CHAR_LENGTH + 6) return false;

    const data = [];
    for (let i = 0; i < dataPart.length; i++) {
      const idx = BECH32_CHARSET.indexOf(dataPart[i]);
      if (idx === -1) return false;
      data.push(idx);
    }
    return bech32Polymod([...bech32HrpExpand(hrp), ...data]) === 1;
  }

  function validateAgePublicKey(raw) {
    if (typeof raw !== 'string') return false;
    const trimmed = raw.trim();
    // Canonical age recipients are lowercase `age1...`
    return trimmed === trimmed.toLowerCase() && verifyBech32(trimmed, 'age');
  }

  function validateAgeSecretKey(raw) {
    if (typeof raw !== 'string') return false;
    // Allow comment lines around age key files (like `age-keygen` output `# public key: age1...`)
    const keyLine = raw
      .split(/\r?\n/)
      .map(l => l.trim())
      .find(l => l && !l.startsWith('#'));
    if (!keyLine) return false;
    // Canonical age identities are uppercase `AGE-SECRET-KEY-1...`
    return keyLine === keyLine.toUpperCase() && verifyBech32(keyLine, 'age-secret-key-');
  }

  // Extracts `# public key: age1...` comment and `AGE-SECRET-KEY-1...` from age-keygen output
  function parseAgeKeyText(raw) {
    if (typeof raw !== 'string') return { publicKey: '', secretKey: '', validSecret: false, validPublic: false };
    let publicKey = '';
    let secretKey = '';
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const pubMatch = /age1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{58}/.exec(trimmed);
      if (pubMatch && !publicKey) publicKey = pubMatch[0];
      if (/^AGE-SECRET-KEY-1[QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7L]{58}$/.test(trimmed) && !secretKey) {
        secretKey = trimmed;
      }
    }
    return {
      publicKey,
      secretKey,
      validPublic: publicKey ? validateAgePublicKey(publicKey) : false,
      validSecret: secretKey ? validateAgeSecretKey(secretKey) : false
    };
  }

  // Cryptographically random hex token (default 32 bytes = 64 hex chars, like `openssl rand -hex 32`)
  function generateHexToken(byteLength = 32) {
    if (!Number.isInteger(byteLength) || byteLength < 8 || byteLength > 128) {
      throw new RangeError('generateHexToken: byteLength must be an integer in [8, 128]');
    }
    const bytes = new Uint8Array(byteLength);
    cryptoApi.getRandomValues(bytes);
    try {
      return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    } finally {
      bytes.fill(0);
    }
  }

  // Parses .env or systemd EnvironmentFile (e.g. /etc/kadran/notify.conf) into [{ key, value }]
  function parseDotEnv(text) {
    if (typeof text !== 'string') return [];
    const lines = text.split(/\r?\n/);
    const byKey = new Map();

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const withoutExport = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
      const eqIdx = withoutExport.indexOf('=');
      if (eqIdx <= 0) continue;

      const key = withoutExport.slice(0, eqIdx).trim();
      if (!ENV_KEY_RE.test(key)) continue;

      let val = withoutExport.slice(eqIdx + 1).trim();
      if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
        val = val.slice(1, -1)
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
      } else if (val.length >= 2 && val.startsWith("'") && val.endsWith("'")) {
        val = val.slice(1, -1);
      } else {
        // Unquoted inline comment stripping (`FOO=bar # comment`)
        const commentIdx = val.indexOf(' #');
        if (commentIdx !== -1) val = val.slice(0, commentIdx).trim();
      }

      byKey.set(key, val);
      if (byKey.size >= MAX_ENV_VARS) break;
    }

    return Array.from(byKey.entries(), ([key, value]) => ({ key, value }));
  }

  function serializeDotEnv(entries) {
    if (!Array.isArray(entries)) return '';
    return entries
      .filter(e => e && typeof e.key === 'string' && ENV_KEY_RE.test(e.key.trim()))
      .map(({ key, value }) => {
        const k = key.trim();
        const v = typeof value === 'string' ? value : '';
        if (/[\s#"'\r\n\\]/.test(v) || v === '') {
          const escaped = v
            .replace(/\\/g, '\\\\')
            .replace(/"/g, '\\"')
            .replace(/\n/g, '\\n')
            .replace(/\r/g, '\\r');
          return `${k}="${escaped}"`;
        }
        return `${k}=${v}`;
      })
      .join('\n');
  }

  // Parses pasted recovery codes (newline, comma, or whitespace separated) while preserving existing usage state
  function parseRecoveryCodes(rawInput, existingCodes = []) {
    const existingByNormalized = new Map();
    if (Array.isArray(existingCodes)) {
      existingCodes.forEach(entry => {
        if (entry && typeof entry.code === 'string') {
          existingByNormalized.set(normalizeRecoveryCodeKey(entry.code), entry);
        }
      });
    }

    if (Array.isArray(rawInput)) {
      return rawInput
        .filter(e => e && typeof e.code === 'string' && e.code.trim())
        .slice(0, MAX_RECOVERY_CODES)
        .map(e => ({
          code: e.code.trim(),
          usedAt: typeof e.usedAt === 'string' && e.usedAt ? e.usedAt : null
        }));
    }

    if (typeof rawInput !== 'string' || !rawInput.trim()) return [];

    // Support numbered lists (`1. ABCDE-FGHIJ` or `1) ABCDE-FGHIJ`) as well as plain lines/tokens
    const cleanedLines = rawInput
      .split(/[\r\n,;]+/)
      .map(line => line.trim().replace(/^\d+[.)]\s*/, '').trim())
      .filter(Boolean);

    const tokens = [];
    for (const line of cleanedLines) {
      // If a line contains multiple whitespace-separated codes (e.g. 2 columns), split them
      const parts = line.split(/\s+/).filter(Boolean);
      tokens.push(...parts);
    }

    const seen = new Set();
    const out = [];
    for (const tok of tokens) {
      const key = normalizeRecoveryCodeKey(tok);
      if (key.length < 4 || seen.has(key)) continue;
      seen.add(key);
      const prev = existingByNormalized.get(key);
      out.push({
        code: tok.toUpperCase(),
        usedAt: prev && prev.usedAt ? prev.usedAt : null
      });
      if (out.length >= MAX_RECOVERY_CODES) break;
    }
    return out;
  }

  function normalizeRecoveryCodeKey(code) {
    return String(code || '').replace(/[\s-]+/g, '').toUpperCase();
  }

  function countRecoveryCodes(codes) {
    const list = Array.isArray(codes) ? codes : [];
    const total = list.length;
    const remaining = list.filter(c => c && !c.usedAt).length;
    return {
      total,
      remaining,
      used: total - remaining,
      isLow: total > 0 && remaining <= LOW_RECOVERY_CODES_THRESHOLD
    };
  }

  const api = Object.freeze({
    SSH_KEY_TYPES,
    KADRAN_CONNECT_PATH,
    ENV_KEY_RE,
    LOW_RECOVERY_CODES_THRESHOLD,
    parseSshPublicKey,
    parseDeployApps,
    buildKadranAuthorizedKey,
    validateAgePublicKey,
    validateAgeSecretKey,
    parseAgeKeyText,
    generateHexToken,
    parseDotEnv,
    serializeDotEnv,
    parseRecoveryCodes,
    countRecoveryCodes
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.InfraUtils = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
