const { test } = require('node:test');
const assert = require('node:assert/strict');

const TotpEngine = require('../totp.js');

const encoder = new TextEncoder();

test('decodeBase32 decodes RFC 4648 vectors and tolerates spaces, hyphens and case', () => {
  const vectors = [
    ['MY======', 'f'],
    ['MZXQ====', 'fo'],
    ['MZXW6===', 'foo'],
    ['MZXW6YQ=', 'foob'],
    ['MZXW6YTB', 'fooba'],
    ['MZXW6YTBOI======', 'foobar'],
    ['mzxw-6ytb oi', 'foobar']
  ];
  for (const [encoded, expected] of vectors) {
    const decoded = new TextDecoder().decode(TotpEngine.decodeBase32(encoded));
    assert.equal(decoded, expected, encoded);
  }
});

test('decodeBase32 rejects empty, non-Base32 or sub-byte inputs', () => {
  for (const bad of ['', '   ', '====', 'A', 'JBSWY3DP0189', '<script>', null, undefined, 123]) {
    assert.throws(() => TotpEngine.decodeBase32(bad), /INVALID_BASE32/);
    assert.equal(TotpEngine.isValidTotpInput(bad), false);
  }
});

test('generateTotpFromBytes matches official RFC 6238 Appendix B test vectors (SHA-1, SHA-256, SHA-512)', async () => {
  const seeds = {
    'SHA-1': encoder.encode('12345678901234567890'),
    'SHA-256': encoder.encode('12345678901234567890123456789012'),
    'SHA-512': encoder.encode('1234567890123456789012345678901234567890123456789012345678901234')
  };

  // Official RFC 6238 Appendix B vectors (includes 20000000000s > 2^32 to test 64-bit counter packing)
  const cases = [
    [59, 'SHA-1', '94287082'],
    [59, 'SHA-256', '46119246'],
    [59, 'SHA-512', '90693936'],
    [1111111109, 'SHA-1', '07081804'],
    [1111111109, 'SHA-256', '68084774'],
    [1111111109, 'SHA-512', '25091201'],
    [1234567890, 'SHA-1', '89005924'],
    [1234567890, 'SHA-256', '91819424'],
    [1234567890, 'SHA-512', '93441116'],
    [2000000000, 'SHA-1', '69279037'],
    [2000000000, 'SHA-256', '90698825'],
    [2000000000, 'SHA-512', '38618901'],
    [20000000000, 'SHA-1', '65353130'],
    [20000000000, 'SHA-256', '77737706'],
    [20000000000, 'SHA-512', '47863826']
  ];

  for (const [sec, algorithm, expected] of cases) {
    const res = await TotpEngine.generateTotpFromBytes(seeds[algorithm], {
      algorithm,
      digits: 8,
      period: 30,
      timestampMs: sec * 1000
    });
    assert.equal(res.code, expected, `${algorithm} @ ${sec}s`);
    assert.equal(res.formatted, `${expected.slice(0, 4)} ${expected.slice(4)}`);
  }
  // Ensure caller's seed array was NOT mutated when generateTotpFromBytes copied & wiped its internal buffer
  assert.equal(new TextDecoder().decode(seeds['SHA-1']), '12345678901234567890');
});

test('generateTotp works end-to-end with Base32 secrets and otpauth:// URIs', async () => {
  // Base32 of "12345678901234567890" is GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
  const base32Seed = 'GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ';
  const r1 = await TotpEngine.generateTotp(base32Seed, 59 * 1000);
  assert.equal(r1.code, '287082'); // 6-digit truncation of 94287082
  assert.equal(r1.formatted, '287 082');
  assert.equal(r1.remainingSeconds, 1);

  const uri = 'otpauth://totp/GitHub:erkan%40example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=GitHub&algorithm=SHA1&digits=8&period=30';
  const r2 = await TotpEngine.generateTotp(uri, 1234567890 * 1000);
  assert.equal(r2.code, '89005924');
  assert.equal(r2.issuer, 'GitHub');
  assert.equal(r2.account, 'erkan@example.com');
});

test('parseTotpInput extracts issuer/account and rejects malformed otpauth:// URIs', () => {
  const parsed = TotpEngine.parseTotpInput(
    'otpauth://totp/Acme%20Cloud:dev@acme.io?secret=JBSWY3DPEHPK3PXP&algorithm=sha256&digits=6&period=60'
  );
  assert.deepEqual(parsed, {
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA-256',
    digits: 6,
    period: 60,
    issuer: 'Acme Cloud',
    account: 'dev@acme.io'
  });

  assert.throws(() => TotpEngine.parseTotpInput('otpauth://hotp/Test:me?secret=JBSWY3DPEHPK3PXP'), /UNSUPPORTED_OTP_TYPE/);
  assert.throws(() => TotpEngine.parseTotpInput('otpauth://totp/Test:me?issuer=Test'), /MISSING_TOTP_SECRET/);
  assert.throws(() => TotpEngine.parseTotpInput('otpauth://totp/Test:me?secret=JBSWY3DPEHPK3PXP&algorithm=MD5'), /UNSUPPORTED_TOTP_ALGORITHM/);
  assert.throws(() => TotpEngine.parseTotpInput('otpauth://totp/Test:me?secret=JBSWY3DPEHPK3PXP&digits=5'), /INVALID_TOTP_DIGITS/);
  assert.throws(() => TotpEngine.parseTotpInput('otpauth://totp/Test:me?secret=JBSWY3DPEHPK3PXP&period=5'), /INVALID_TOTP_PERIOD/);
});

test('getWindowTiming computes exact countdown boundaries across a 30s period', () => {
  assert.equal(TotpEngine.getWindowTiming(0, 30).remainingSeconds, 30);
  assert.equal(TotpEngine.getWindowTiming(1000, 30).remainingSeconds, 29);
  assert.equal(TotpEngine.getWindowTiming(29000, 30).remainingSeconds, 1);
  assert.equal(TotpEngine.getWindowTiming(29999, 30).remainingSeconds, 1);
  assert.equal(TotpEngine.getWindowTiming(30000, 30).remainingSeconds, 30);
  assert.equal(TotpEngine.getWindowTiming(30000, 30).counter, 1);
});
