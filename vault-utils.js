/**
 * Vynk - Pure helpers shared by the browser app, the local server and the tests.
 * No DOM access here: password generation, import normalization, CSV parsing, payload validation.
 */
(function (root) {
  const ITEM_TYPES = ['login', 'card', 'note', 'api', 'ssh', 'env'];
  const BRIDGE_ID_RE = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;
  const BRIDGE_FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
  const TYPE_BRIDGE_FIELDS = {
    login: ['username', 'password', 'url', 'totp', 'notes'],
    api: ['apiKey', 'apiSecret', 'notes'],
    ssh: ['sshHost', 'sshPublicKey', 'sshPrivateKey', 'sshPassphrase', 'agePublicKey', 'ageSecretKey', 'notes'],
    card: ['cardHolder', 'cardNumber', 'cardExpiry', 'cardCvv', 'notes'],
    note: ['notes']
  };
  const STRING_FIELDS = [
    'title', 'url', 'username', 'password', 'totp', 'cardHolder', 'cardNumber',
    'cardExpiry', 'cardCvv', 'apiKey', 'apiSecret',
    'sshPublicKey', 'sshPrivateKey', 'sshPassphrase', 'sshFingerprint', 'sshHost', 'sshRole', 'sshDeployApps',
    'agePublicKey', 'ageSecretKey', 'ageRole',
    'kadranServer', 'kadranApp',
    'notes'
  ];
  const VAULT_FIELDS = ['version', 'createdAt', 'updatedAt', 'salt', 'kdf', 'encryptedVaultKey', 'auth', 'data'];
  const MAX_FIELD_LENGTH = 2048;
  const MAX_NOTES_LENGTH = 20000;
  const IMPORT_FALLBACK_TITLE = 'İçe aktarılan kayıt';
  const DEFAULT_PASSWORD_LENGTH = 20;
  const PASSPHRASE_WORD_COUNT = 6;
  const MIN_KDF_ITERATIONS = 100000;
  const MAX_KDF_ITERATIONS = 10000000;
  const UINT32_RANGE = 2 ** 32;
  const PASSWORD_HISTORY_LIMIT = 10;
  const TRASH_RETENTION_DAYS = 30;
  const MAX_TAGS_PER_ITEM = 10;
  const MAX_TAG_LENGTH = 24;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const WORD_BOUNDARY_RE = /[\s\-_.@/:]/;
  // Weighted fields used when ranking items in the command palette
  const RANK_FIELDS = [
    ['title', 1], ['sshFingerprint', 0.92], ['kadranApp', 0.9], ['kadranServer', 0.85],
    ['username', 0.8], ['sshHost', 0.8], ['url', 0.7], ['cardHolder', 0.6], ['notes', 0.3]
  ];

  const CHARSETS = {
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'abcdefghijklmnopqrstuvwxyz',
    numbers: '0123456789',
    symbols: '!@#$%^&*()_+~|}{[]:;?><,.-='
  };
  const AMBIGUOUS_CHARS = /[OIlo01|]/g;

  // CSV header aliases (our own export, Chrome, Firefox, Bitwarden, 1Password-style)
  const CSV_HEADER_ALIASES = {
    type: 'type',
    title: 'title', name: 'title',
    url: 'url', login_uri: 'url', uri: 'url', website: 'url',
    username: 'username', login_username: 'username', user: 'username', email: 'username',
    password: 'password', login_password: 'password',
    totp: 'totp', login_totp: 'totp', otp: 'totp', otpauth: 'totp', '2fa': 'totp', mfa: 'totp',
    notes: 'notes', note: 'notes', extra: 'notes',
    tags: 'tags', folder: 'tags',
    favorite: 'isFavorite',
    cardholder: 'cardHolder', cardnumber: 'cardNumber', cardexpiry: 'cardExpiry'
  };
  // A CSV row is only an item if at least one of these has a value
  const CSV_KEY_FIELDS = ['title', 'url', 'username', 'password', 'totp', 'notes', 'cardNumber'];

  const cryptoApi = root.crypto;

  // Uniform random integer in [0, max) using rejection sampling (no modulo bias).
  function randomInt(max) {
    if (!Number.isInteger(max) || max <= 0 || max > UINT32_RANGE) {
      throw new RangeError('randomInt: max must be an integer in (0, 2^32]');
    }
    const limit = UINT32_RANGE - (UINT32_RANGE % max);
    const buf = new Uint32Array(1);
    for (;;) {
      cryptoApi.getRandomValues(buf);
      if (buf[0] < limit) return buf[0] % max;
    }
  }

  function pickChar(charset) {
    return charset[randomInt(charset.length)];
  }

  function shuffle(chars) {
    const result = [...chars];
    for (let i = result.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function generatePassword(options = {}) {
    const {
      length = DEFAULT_PASSWORD_LENGTH,
      upper = true,
      lower = true,
      numbers = true,
      symbols = true,
      noAmbiguous = false
    } = options;

    const enabled = Object.entries({ upper, lower, numbers, symbols })
      .filter(([, isOn]) => isOn)
      .map(([name]) => name);
    const groups = (enabled.length > 0 ? enabled : ['lower'])
      .map(name => (noAmbiguous ? CHARSETS[name].replace(AMBIGUOUS_CHARS, '') : CHARSETS[name]));

    const pool = groups.join('');
    const guaranteed = groups.map(pickChar);
    const rest = Array.from({ length: Math.max(0, length - guaranteed.length) }, () => pickChar(pool));

    return shuffle([...guaranteed, ...rest]).slice(0, length).join('');
  }

  function generatePassphrase(words, wordCount = PASSPHRASE_WORD_COUNT) {
    if (!Array.isArray(words) || words.length === 0) {
      throw new Error('generatePassphrase: word list is empty');
    }
    const picked = Array.from({ length: wordCount }, () => words[randomInt(words.length)]);
    const number = String(10 + randomInt(90));
    return [...picked, number].join('-');
  }

  function toBoundedString(value, maxLength) {
    if (typeof value !== 'string') return '';
    return value.trim().slice(0, maxLength);
  }

  function toBoolean(value) {
    return value === true || value === 1 || value === '1' || value === 'true';
  }

  function parseTags(raw) {
    const parts = Array.isArray(raw)
      ? raw
      : (typeof raw === 'string' ? raw.split(/[,;]+/) : []);
    const seen = new Set();
    const out = [];
    for (const entry of parts) {
      if (typeof entry !== 'string') continue;
      const cleaned = entry.trim().replace(/^#+/, '').trim().toLocaleLowerCase('tr').slice(0, MAX_TAG_LENGTH);
      if (!cleaned || seen.has(cleaned)) continue;
      seen.add(cleaned);
      out.push(cleaned);
      if (out.length >= MAX_TAGS_PER_ITEM) break;
    }
    return out;
  }

  // Turns untrusted import data into a vault item with only known, bounded string fields.
  function normalizeImportedItem(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;

    const own = key => (Object.prototype.hasOwnProperty.call(raw, key) ? raw[key] : undefined);
    const now = new Date().toISOString();
    const fields = Object.fromEntries(STRING_FIELDS.map(key => [
      key,
      toBoundedString(own(key), (key === 'notes' || key === 'sshPrivateKey') ? MAX_NOTES_LENGTH : MAX_FIELD_LENGTH)
    ]));
    // Passwords are kept verbatim (leading/trailing spaces can be meaningful)
    const rawPassword = own('password');
    const password = typeof rawPassword === 'string' ? rawPassword.slice(0, MAX_FIELD_LENGTH) : '';

    return {
      ...fields,
      password,
      id: cryptoApi.randomUUID(),
      type: ITEM_TYPES.includes(own('type')) ? own('type') : 'login',
      title: fields.title || IMPORT_FALLBACK_TITLE,
      tags: parseTags(own('tags')),
      isFavorite: toBoolean(own('isFavorite')),
      createdAt: now,
      updatedAt: now
    };
  }

  // RFC 4180-style CSV parser: quoted fields, escaped quotes, embedded commas and newlines.
  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (ch === '"') { inQuotes = false; }
        else { field += ch; }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field); field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        rows.push(row); row = [];
      } else {
        field += ch;
      }
    }
    if (field !== '' || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows.filter(r => r.some(cell => cell.trim() !== ''));
  }

  function csvToItems(text) {
    const [header, ...records] = parseCsv(text);
    if (!header) return [];
    const columns = header.map(h => {
      const name = h.trim().toLowerCase().replace(/\s+/g, '');
      return Object.prototype.hasOwnProperty.call(CSV_HEADER_ALIASES, name) ? CSV_HEADER_ALIASES[name] : undefined;
    });
    if (!columns.some(key => CSV_KEY_FIELDS.includes(key))) {
      throw new Error('CSV_UNRECOGNIZED');
    }

    // When several columns map to the same field (e.g. username + email), a non-empty cell wins
    const toRecord = cells => columns.reduce((record, key, idx) => {
      const value = (cells[idx] || '').trim() === '' ? '' : cells[idx];
      if (!key || (value === '' && record[key])) return record;
      return { ...record, [key]: value };
    }, {});

    return records
      .map(toRecord)
      .filter(record => CSV_KEY_FIELDS.some(key => record[key]))
      .map(normalizeImportedItem)
      .filter(Boolean);
  }

  function isEncryptedBlob(value) {
    return value !== null && typeof value === 'object'
      && typeof value.iv === 'string' && value.iv.length > 0
      && typeof value.ciphertext === 'string' && value.ciphertext.length > 0;
  }

  function isValidKdf(kdf) {
    if (kdf === undefined) return true;
    return kdf !== null && typeof kdf === 'object'
      && kdf.name === 'PBKDF2'
      && Number.isInteger(kdf.iterations)
      && kdf.iterations >= MIN_KDF_ITERATIONS
      && kdf.iterations <= MAX_KDF_ITERATIONS;
  }

  // Structural check for an encrypted vault (does not prove it decrypts).
  function isValidVaultPayload(payload) {
    if (payload === null || typeof payload !== 'object') return false;
    if (payload.version !== 1 && payload.version !== 2) return false;
    if (typeof payload.salt !== 'string' || payload.salt.length === 0) return false;
    if (!isEncryptedBlob(payload.auth) || !isEncryptedBlob(payload.data)) return false;
    if (payload.version === 2 && !isEncryptedBlob(payload.encryptedVaultKey)) return false;
    return isValidKdf(payload.kdf);
  }

  // Drops anything that is not part of the vault format (e.g. a smuggled "exists" flag)
  function pickVaultFields(payload) {
    return Object.fromEntries(
      VAULT_FIELDS
        .filter(key => Object.prototype.hasOwnProperty.call(payload, key))
        .map(key => [key, payload[key]])
    );
  }

  // Lets the app remember which secret it put on the clipboard without keeping the plaintext
  async function hashSecret(text) {
    const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  }

  function payloadTimestamp(payload) {
    const time = Date.parse(payload.updatedAt || payload.createdAt || '');
    return Number.isNaN(time) ? 0 : time;
  }

  function pickNewestPayload(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    return payloadTimestamp(b) > payloadTimestamp(a) ? b : a;
  }

  // Case and diacritic insensitive form for searching ("Şifre", "sifre", "ŞİFRE" all match; I/ı/İ fold to i)
  function foldText(value) {
    if (typeof value !== 'string') return '';
    return value
      .toLocaleLowerCase('tr')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ı/g, 'i');
  }

  // Higher is better, -1 means no match. Prefix > word-boundary substring > substring > subsequence.
  function fuzzyScore(query, text) {
    const q = foldText(query).trim();
    const t = foldText(text);
    if (!q) return 0;
    if (!t) return -1;

    const idx = t.indexOf(q);
    if (idx === 0) return 1000 - Math.min(t.length, 200);
    if (idx > 0) {
      const base = WORD_BOUNDARY_RE.test(t[idx - 1]) ? 800 : 600;
      return base - Math.min(idx, 100) - Math.min(t.length, 200) * 0.1;
    }

    let score = 0;
    let from = 0;
    let prev = -2;
    for (const ch of q) {
      if (ch === ' ') continue;
      const found = t.indexOf(ch, from);
      if (found === -1) return -1;
      score += found === prev + 1 ? 15 : 5;
      if (found === 0 || WORD_BOUNDARY_RE.test(t[found - 1])) score += 10;
      prev = found;
      from = found + 1;
    }
    return Math.min(score, 400) - Math.min(t.length, 200) * 0.1;
  }

  // Best weighted fuzzy score of an item across its searchable fields
  function scoreItem(item, query) {
    let best = -1;
    for (const [field, weight] of RANK_FIELDS) {
      const s = fuzzyScore(query, item[field]);
      if (s >= 0) best = Math.max(best, s * weight);
    }
    if (Array.isArray(item.tags)) {
      const cleanQ = String(query || '').trim().replace(/^#+/, '');
      for (const tag of item.tags) {
        const s = fuzzyScore(cleanQ, tag);
        if (s >= 0) best = Math.max(best, s * 0.85);
      }
    }
    if (Array.isArray(item.envVars)) {
      for (const entry of item.envVars) {
        if (entry && typeof entry.key === 'string') {
          const s = fuzzyScore(query, entry.key);
          if (s >= 0) best = Math.max(best, s * 0.82);
        }
      }
    }
    return best;
  }

  function rankItems(items, query, limit = 8) {
    return items
      .map(item => ({ item, score: scoreItem(item, query) }))
      .filter(r => r.score >= 0)
      .sort((a, b) => b.score - a.score || String(a.item.title).localeCompare(String(b.item.title), 'tr'))
      .slice(0, limit)
      .map(r => r.item);
  }

  // Returns the history list for an item whose password is about to become nextPassword
  function nextPasswordHistory(existing, nextPassword, changedAt = new Date().toISOString()) {
    const previous = existing && Array.isArray(existing.passwordHistory) ? existing.passwordHistory : [];
    if (!existing || !existing.password || existing.password === nextPassword) return previous;
    return [{ password: existing.password, changedAt }, ...previous].slice(0, PASSWORD_HISTORY_LIMIT);
  }

  function isTrashed(item) {
    return Boolean(item && item.deletedAt);
  }

  // Projects a vault item onto the local bridge surface: non-secret metadata and env
  // variable NAMES only. The server never receives env values before approval; the browser
  // supplies them only when the user clicks Approve.
  function isValidBridgeId(id) {
    return typeof id === 'string' && id.length > 0 && id.length <= 128 && BRIDGE_ID_RE.test(id);
  }

  function isValidBridgeField(name) {
    return typeof name === 'string' && name.length > 0 && name.length <= 128 && BRIDGE_FIELD_RE.test(name);
  }

  function getItemBridgeFieldNames(item) {
    if (!item || typeof item !== 'object') return [];
    const type = ITEM_TYPES.includes(item.type) ? item.type : 'login';
    if (type === 'env') {
      const sourceVars = Array.isArray(item.envVars)
        ? item.envVars.filter(e => e && typeof e.key === 'string' && e.key.length > 0)
        : [];
      if (sourceVars.length > 0) return sourceVars.map(e => e.key);
      if (Array.isArray(item.envKeys)) return item.envKeys.filter(k => typeof k === 'string' && k.length > 0);
      return [];
    }
    const allowed = TYPE_BRIDGE_FIELDS[type] || [];
    const present = new Set(allowed.filter(field => typeof item[field] === 'string' && item[field].length > 0));
    if (Array.isArray(item.fieldNames)) {
      item.fieldNames.forEach(k => {
        if (typeof k === 'string' && allowed.includes(k)) present.add(k);
      });
    }
    return allowed.filter(field => present.has(field));
  }

  function toBridgeSyncItem(item) {
    if (!item || typeof item !== 'object' || isTrashed(item)) return null;
    const type = ITEM_TYPES.includes(item.type) ? item.type : 'login';
    const sourceVars = Array.isArray(item.envVars)
      ? item.envVars.filter(e => e && typeof e.key === 'string')
      : [];
    const envKeys = sourceVars.length > 0
      ? sourceVars.map(e => e.key)
      : (Array.isArray(item.envKeys) ? item.envKeys.filter(k => typeof k === 'string') : []);
    const fieldNames = getItemBridgeFieldNames(item);
    const exposed = item.bridgeExposed === true;

    return {
      id: String(item.id || ''),
      type,
      title: String(item.title || ''),
      tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
      url: String(item.url || ''),
      username: String(item.username || ''),
      sshHost: String(item.sshHost || ''),
      sshRole: String(item.sshRole || ''),
      sshDeployApps: String(item.sshDeployApps || ''),
      sshFingerprint: String(item.sshFingerprint || ''),
      agePublicKey: String(item.agePublicKey || ''),
      kadranApp: String(item.kadranApp || ''),
      kadranServer: String(item.kadranServer || ''),
      envKeys,
      fieldNames,
      envVars: [],
      bridgeExposed: exposed,
      // Preserve the boolean flags when an already-sanitized payload passes through a
      // second time (browser -> server), where raw secret fields are intentionally absent.
      hasPassword: item.password !== undefined ? Boolean(item.password) : item.hasPassword === true,
      hasTotp: item.totp !== undefined ? Boolean(item.totp) : item.hasTotp === true,
      isFavorite: Boolean(item.isFavorite),
      updatedAt: String(item.updatedAt || item.createdAt || '')
    };
  }

  function buildBridgeSyncPayload(items) {
    if (!Array.isArray(items)) return [];
    return items.map(toBridgeSyncItem).filter(Boolean);
  }

  // Pulls requested field values from an open vault item upon user approval.
  function buildBridgeApprovalFieldValues(item, fields) {
    if (!item || isTrashed(item) || item.bridgeExposed !== true) return null;
    if (!Array.isArray(fields) || fields.length === 0) return null;
    const values = Object.create(null);
    if (item.type === 'env') {
      if (!Array.isArray(item.envVars)) return null;
      const map = new Map();
      for (const entry of item.envVars) {
        if (!entry || typeof entry.key !== 'string' || typeof entry.value !== 'string') continue;
        if (map.has(entry.key)) return null;
        map.set(entry.key, entry.value);
      }
      for (const field of fields) {
        if (!isValidBridgeField(field) || !map.has(field)) return null;
        values[field] = map.get(field);
      }
      return values;
    }
    const allowed = TYPE_BRIDGE_FIELDS[item.type] || [];
    for (const field of fields) {
      if (!isValidBridgeField(field) || !allowed.includes(field)) return null;
      if (typeof item[field] !== 'string' || item[field].length === 0) return null;
      values[field] = item[field];
    }
    return values;
  }

  // Called in the browser when the user approves a pending bridge request: pulls the exact
  // requested env values from the open vault item. Returns null if anything does not match.
  function buildBridgeApprovalEnvVars(item, keys) {
    if (!item || item.type !== 'env' || item.bridgeExposed !== true) return null;
    if (!Array.isArray(keys) || !Array.isArray(item.envVars)) return null;
    const values = new Map();
    for (const entry of item.envVars) {
      if (!entry || typeof entry.key !== 'string' || typeof entry.value !== 'string') continue;
      if (values.has(entry.key)) return null;
      values.set(entry.key, entry.value);
    }
    const envVars = [];
    for (const key of keys) {
      if (typeof key !== 'string' || !values.has(key)) return null;
      envVars.push({ key, value: values.get(key) });
    }
    return envVars;
  }

  // Builds the approval modal view from untrusted server metadata plus the local open vault.
  // Only id/recordId/keys/expiresAt come from the server; record title/app/server labels are
  // always read from the decrypted vault item so a forged sync title cannot mislead the user.
  // Returns null when the record is missing, trashed, not exposed, or when requested variable
  // names do not exactly match the record's variables (caller auto-denies such requests).
  function buildBridgeApprovalView(approval, vaultItems) {
    if (!approval || typeof approval !== 'object') return null;
    const id = approval.id;
    const kind = approval.kind || 'env';
    const expiresAt = approval.expiresAt;
    if (typeof id !== 'string' || id.length === 0) return null;
    if (typeof expiresAt !== 'string' || !Number.isFinite(Date.parse(expiresAt))) return null;
    if (!Array.isArray(approval.keys) || approval.keys.length === 0) return null;

    const requestedKeys = [];
    const seenRequested = new Set();
    for (const key of approval.keys) {
      if (typeof key !== 'string' || key.length === 0 || seenRequested.has(key)) return null;
      seenRequested.add(key);
      requestedKeys.push(key);
    }

    if (kind === 'create') {
      const title = typeof approval.recordTitle === 'string' ? approval.recordTitle.trim() : '';
      const recordType = ITEM_TYPES.includes(approval.recordType) ? approval.recordType : null;
      if (!title || !recordType) return null;
      return {
        id,
        kind: 'create',
        recordId: '',
        recordType,
        keys: requestedKeys,
        expiresAt,
        recordTitle: title,
        recordApp: String(approval.recordApp || ''),
        recordServer: String(approval.recordServer || '')
      };
    }

    const recordId = approval.recordId;
    if (typeof recordId !== 'string' || recordId.length === 0) return null;
    if (!Array.isArray(vaultItems)) return null;
    const item = vaultItems.find(entry => entry && String(entry.id) === recordId);
    if (!item || isTrashed(item) || item.bridgeExposed !== true) return null;

    if (kind === 'fields') {
      if (!buildBridgeApprovalFieldValues(item, requestedKeys)) return null;
      return {
        id,
        kind: 'fields',
        recordId: String(item.id),
        recordType: item.type,
        keys: requestedKeys,
        expiresAt,
        recordTitle: String(item.title || ''),
        recordApp: String(item.kadranApp || ''),
        recordServer: String(item.kadranServer || '')
      };
    }

    if (item.type !== 'env' || !Array.isArray(item.envVars)) return null;

    const recordKeys = [];
    const seenRecord = new Set();
    for (const entry of item.envVars) {
      if (!entry || typeof entry.key !== 'string' || entry.key.length === 0 || typeof entry.value !== 'string') {
        return null;
      }
      if (seenRecord.has(entry.key)) return null;
      seenRecord.add(entry.key);
      recordKeys.push(entry.key);
    }
    if (recordKeys.length !== requestedKeys.length) return null;
    const sortedRequested = requestedKeys.slice().sort();
    const sortedRecord = recordKeys.slice().sort();
    if (sortedRequested.some((key, index) => key !== sortedRecord[index])) return null;

    return {
      id,
      recordId: String(item.id),
      keys: requestedKeys,
      expiresAt,
      recordTitle: String(item.title || ''),
      recordApp: String(item.kadranApp || ''),
      recordServer: String(item.kadranServer || '')
    };
  }

  // Picks which pending bridge approval modal should stay visible. Once a request is shown it
  // stays on screen until the user decides (it disappears from the pending list) or its
  // expiresAt passes; a newly arriving request must never replace it mid-click.
  function selectBridgeApproval(current, approvals, nowMs = Date.now()) {
    const list = (Array.isArray(approvals) ? approvals : []).filter(
      a => a && typeof a.id === 'string' && a.id.length > 0
    );
    const isExpired = approval => {
      const expiresMs = Date.parse(approval && approval.expiresAt);
      return Number.isFinite(expiresMs) && nowMs >= expiresMs;
    };
    if (current && typeof current.id === 'string' && current.id.length > 0) {
      const stillPending = list.some(a => a.id === current.id);
      if (stillPending && !isExpired(current)) return current;
    }
    return list.find(a => !isExpired(a)) || null;
  }

  // Drops trashed items older than the retention window
  function purgeExpiredTrash(items, nowMs = Date.now(), retentionDays = TRASH_RETENTION_DAYS) {
    const cutoff = nowMs - retentionDays * DAY_MS;
    return items.filter(item => {
      if (!isTrashed(item)) return true;
      const deletedMs = Date.parse(item.deletedAt);
      return Number.isNaN(deletedMs) || deletedMs > cutoff;
    });
  }

  function stableStringify(value) {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    if (value && typeof value === 'object') {
      return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
    }
    return JSON.stringify(value === undefined ? null : value);
  }

  // What would change if `current` were replaced by `target` (matched by item id)
  function diffItems(current, target) {
    const currentById = new Map(current.map(i => [i.id, i]));
    const targetById = new Map(target.map(i => [i.id, i]));
    return {
      added: target.filter(i => !currentById.has(i.id)),
      removed: current.filter(i => !targetById.has(i.id)),
      changed: target.filter(i => currentById.has(i.id) && stableStringify(currentById.get(i.id)) !== stableStringify(i))
    };
  }

  const api = Object.freeze({
    ITEM_TYPES,
    MAX_FIELD_LENGTH,
    MAX_NOTES_LENGTH,
    IMPORT_FALLBACK_TITLE,
    DEFAULT_PASSWORD_LENGTH,
    randomInt,
    generatePassword,
    generatePassphrase,
    normalizeImportedItem,
    parseCsv,
    csvToItems,
    isValidVaultPayload,
    pickVaultFields,
    hashSecret,
    pickNewestPayload,
    PASSWORD_HISTORY_LIMIT,
    TRASH_RETENTION_DAYS,
    parseTags,
    foldText,
    fuzzyScore,
    rankItems,
    nextPasswordHistory,
    isTrashed,
    BRIDGE_ID_RE,
    BRIDGE_FIELD_RE,
    isValidBridgeId,
    isValidBridgeField,
    getItemBridgeFieldNames,
    toBridgeSyncItem,
    buildBridgeSyncPayload,
    buildBridgeApprovalEnvVars,
    buildBridgeApprovalFieldValues,
    buildBridgeApprovalView,
    selectBridgeApproval,
    purgeExpiredTrash,
    diffItems
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.VaultUtils = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
