/**
 * Vynk - Zero-Dependency RFC 6238 / RFC 4226 TOTP Engine
 * Uses Web Crypto API (HMAC-SHA-1 / SHA-256 / SHA-512)
 *
 * Capabilities:
 * - RFC 4648 Base32 decoding (whitespace, hyphen & padding tolerant)
 * - otpauth://totp/... URI & raw Base32 parsing (issuer, account, digits, period, algorithm)
 * - Dynamic HMAC truncation & time-step window progress calculation
 * - Raw secret bytes are wiped in-place after non-extractable CryptoKey import
 */
(function (root) {
  const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const DEFAULT_DIGITS = 6;
  const DEFAULT_PERIOD = 30;
  const DEFAULT_ALGORITHM = 'SHA-1';
  const ALLOWED_DIGITS = new Set([6, 7, 8]);
  const MIN_PERIOD = 10;
  const MAX_PERIOD = 120;

  const ALGORITHM_MAP = Object.freeze({
    SHA1: 'SHA-1',
    'SHA-1': 'SHA-1',
    SHA256: 'SHA-256',
    'SHA-256': 'SHA-256',
    SHA512: 'SHA-512',
    'SHA-512': 'SHA-512'
  });

  const OTPAUTH_RE = /^otpauth:\/\/([a-z0-9]+)\/([^?#]*)(?:\?([^#]*))?$/i;

  const cryptoApi = root.crypto;

  function normalizeBase32(rawSecret) {
    if (typeof rawSecret !== 'string') {
      throw new Error('INVALID_BASE32');
    }
    const cleaned = rawSecret
      .trim()
      .replace(/[\s-]+/g, '')
      .toUpperCase()
      .replace(/=+$/, '');

    if (!cleaned || !/^[A-Z2-7]+$/.test(cleaned)) {
      throw new Error('INVALID_BASE32');
    }
    return cleaned;
  }

  function decodeBase32(rawSecret) {
    const cleaned = normalizeBase32(rawSecret);
    const out = [];
    let buffer = 0;
    let bitsLeft = 0;

    for (let i = 0; i < cleaned.length; i++) {
      const val = BASE32_ALPHABET.indexOf(cleaned[i]);
      if (val === -1) {
        throw new Error('INVALID_BASE32');
      }
      buffer = (buffer << 5) | val;
      bitsLeft += 5;
      if (bitsLeft >= 8) {
        bitsLeft -= 8;
        out.push((buffer >>> bitsLeft) & 0xff);
        buffer &= (1 << bitsLeft) - 1;
      }
    }

    if (out.length === 0) {
      throw new Error('INVALID_BASE32');
    }
    return new Uint8Array(out);
  }

  function normalizeAlgorithm(rawAlgo) {
    if (rawAlgo === undefined || rawAlgo === null || String(rawAlgo).trim() === '') {
      return DEFAULT_ALGORITHM;
    }
    const key = String(rawAlgo).trim().toUpperCase();
    if (!Object.prototype.hasOwnProperty.call(ALGORITHM_MAP, key)) {
      throw new Error('UNSUPPORTED_TOTP_ALGORITHM');
    }
    return ALGORITHM_MAP[key];
  }

  function parseDigits(rawDigits) {
    if (rawDigits === undefined || rawDigits === null || String(rawDigits).trim() === '') {
      return DEFAULT_DIGITS;
    }
    const str = String(rawDigits).trim();
    if (!/^\d+$/.test(str)) throw new Error('INVALID_TOTP_DIGITS');
    const digits = Number(str);
    if (!ALLOWED_DIGITS.has(digits)) {
      throw new Error('INVALID_TOTP_DIGITS');
    }
    return digits;
  }

  function parsePeriod(rawPeriod) {
    if (rawPeriod === undefined || rawPeriod === null || String(rawPeriod).trim() === '') {
      return DEFAULT_PERIOD;
    }
    const str = String(rawPeriod).trim();
    if (!/^\d+$/.test(str)) throw new Error('INVALID_TOTP_PERIOD');
    const period = Number(str);
    if (!Number.isInteger(period) || period < MIN_PERIOD || period > MAX_PERIOD) {
      throw new Error('INVALID_TOTP_PERIOD');
    }
    return period;
  }

  function parseTotpInput(rawInput) {
    if (typeof rawInput !== 'string' || rawInput.trim() === '') {
      throw new Error('EMPTY_TOTP_INPUT');
    }
    const trimmed = rawInput.trim();

    if (/^otpauth:\/\//i.test(trimmed)) {
      const match = OTPAUTH_RE.exec(trimmed);
      if (!match) {
        throw new Error('INVALID_OTPAUTH_URI');
      }
      const otpType = match[1].toLowerCase();
      if (otpType !== 'totp') {
        throw new Error('UNSUPPORTED_OTP_TYPE');
      }

      let decodedLabel = '';
      try {
        decodedLabel = decodeURIComponent(match[2] || '');
      } catch {
        throw new Error('INVALID_OTPAUTH_URI');
      }

      let labelIssuer = '';
      let account = decodedLabel.trim();
      const colonIdx = decodedLabel.indexOf(':');
      if (colonIdx !== -1) {
        labelIssuer = decodedLabel.slice(0, colonIdx).trim();
        account = decodedLabel.slice(colonIdx + 1).trim();
      }

      const params = new URLSearchParams(match[3] || '');
      const secretParam = params.get('secret');
      if (!secretParam) {
        throw new Error('MISSING_TOTP_SECRET');
      }

      const secret = normalizeBase32(secretParam);
      // Verify secret decodes to at least 1 byte
      const checkBytes = decodeBase32(secret);
      checkBytes.fill(0);

      const algorithm = normalizeAlgorithm(params.get('algorithm'));
      const digits = parseDigits(params.get('digits'));
      const period = parsePeriod(params.get('period'));
      const issuer = (params.get('issuer') || labelIssuer || '').trim();

      return {
        secret,
        algorithm,
        digits,
        period,
        issuer,
        account
      };
    }

    const secret = normalizeBase32(trimmed);
    const checkBytes = decodeBase32(secret);
    checkBytes.fill(0);

    return {
      secret,
      algorithm: DEFAULT_ALGORITHM,
      digits: DEFAULT_DIGITS,
      period: DEFAULT_PERIOD,
      issuer: '',
      account: ''
    };
  }

  function isValidTotpInput(rawInput) {
    if (typeof rawInput !== 'string' || rawInput.trim() === '') return false;
    try {
      parseTotpInput(rawInput);
      return true;
    } catch {
      return false;
    }
  }

  function packCounter(counter) {
    const buffer = new ArrayBuffer(8);
    const view = new DataView(buffer);
    const high = Math.floor(counter / 0x100000000);
    const low = counter >>> 0;
    view.setUint32(0, high, false);
    view.setUint32(4, low, false);
    return buffer;
  }

  function getWindowTiming(timestampMs = Date.now(), period = DEFAULT_PERIOD) {
    const validPeriod = parsePeriod(period);
    const totalSeconds = Math.max(0, timestampMs / 1000);
    const counter = Math.floor(totalSeconds / validPeriod);
    const elapsedInPeriod = totalSeconds - counter * validPeriod;
    const remainingExact = Math.max(0, validPeriod - elapsedInPeriod);
    const remainingSeconds = Math.max(1, Math.ceil(remainingExact - 1e-9));
    const progress = Math.min(1, Math.max(0, remainingExact / validPeriod));

    return {
      counter,
      period: validPeriod,
      remainingSeconds,
      progress
    };
  }

  async function generateTotpFromBytes(rawKeyBytes, options = {}) {
    const bytes = rawKeyBytes instanceof Uint8Array ? new Uint8Array(rawKeyBytes) : new Uint8Array(rawKeyBytes);
    const algorithm = normalizeAlgorithm(options.algorithm);
    const digits = parseDigits(options.digits);
    const period = parsePeriod(options.period);
    const timestampMs = options.timestampMs !== undefined ? options.timestampMs : Date.now();

    if (bytes.byteLength === 0) {
      throw new Error('INVALID_BASE32');
    }

    let cryptoKey;
    try {
      cryptoKey = await cryptoApi.subtle.importKey(
        'raw',
        bytes,
        { name: 'HMAC', hash: algorithm },
        false,
        ['sign']
      );
    } finally {
      bytes.fill(0);
    }

    const timing = getWindowTiming(timestampMs, period);
    const counterBuf = packCounter(timing.counter);
    const signature = new Uint8Array(await cryptoApi.subtle.sign('HMAC', cryptoKey, counterBuf));

    const offset = signature[signature.length - 1] & 0x0f;
    const binary =
      ((signature[offset] & 0x7f) << 24) |
      ((signature[offset + 1] & 0xff) << 16) |
      ((signature[offset + 2] & 0xff) << 8) |
      (signature[offset + 3] & 0xff);

    signature.fill(0);

    const mod = 10 ** digits;
    const code = String(binary % mod).padStart(digits, '0');

    return {
      code,
      formatted: formatTotpCode(code),
      digits,
      algorithm,
      ...timing
    };
  }

  async function generateTotp(rawInput, timestampMs = Date.now()) {
    const parsed = parseTotpInput(rawInput);
    const keyBytes = decodeBase32(parsed.secret);
    try {
      const result = await generateTotpFromBytes(keyBytes, {
        algorithm: parsed.algorithm,
        digits: parsed.digits,
        period: parsed.period,
        timestampMs
      });
      return {
        ...result,
        issuer: parsed.issuer,
        account: parsed.account
      };
    } finally {
      keyBytes.fill(0);
    }
  }

  function formatTotpCode(code) {
    const str = String(code || '');
    if (str.length === 6) return `${str.slice(0, 3)} ${str.slice(3)}`;
    if (str.length === 8) return `${str.slice(0, 4)} ${str.slice(4)}`;
    if (str.length === 7) return `${str.slice(0, 3)} ${str.slice(3)}`;
    return str;
  }

  const api = Object.freeze({
    DEFAULT_DIGITS,
    DEFAULT_PERIOD,
    DEFAULT_ALGORITHM,
    normalizeBase32,
    decodeBase32,
    parseTotpInput,
    isValidTotpInput,
    getWindowTiming,
    generateTotpFromBytes,
    generateTotp,
    formatTotpCode
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.TotpEngine = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
