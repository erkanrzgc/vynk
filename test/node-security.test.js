const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const {
  restrictFilePermissions,
  assertDotEnvOverwriteAllowed,
  writeDotEnvFile
} = require('../node-security.js');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'vynk-node-security-'));
}

function assertRestrictedWindowsAcl(filePath) {
  const acl = execFileSync('icacls.exe', [filePath], { encoding: 'utf8', windowsHide: true });
  assert.doesNotMatch(acl, /\(I\)/, 'ACL must not contain inherited entries');
  assert.doesNotMatch(acl, /Everyone|BUILTIN\\Users/i, 'ACL must not grant broad access');
  const currentUser = execFileSync('whoami.exe', [], { encoding: 'utf8', windowsHide: true }).trim();
  assert.ok(acl.toLowerCase().includes(currentUser.toLowerCase()), `ACL missing current user ${currentUser}: ${acl}`);
}

test('writeDotEnvFile refuses to replace an existing file unless overwrite is explicit', () => {
  const dir = makeTempDir();
  try {
    const outPath = path.join(dir, '.env');
    fs.writeFileSync(outPath, 'KEEP=1\n', 'utf8');

    assert.throws(() => assertDotEnvOverwriteAllowed(outPath, false), /overwrite|exists/i);
    assert.throws(() => writeDotEnvFile(outPath, 'NEW=2\n'), /overwrite|exists/i);
    assert.equal(fs.readFileSync(outPath, 'utf8'), 'KEEP=1\n');

    assert.doesNotThrow(() => assertDotEnvOverwriteAllowed(outPath, true));
    writeDotEnvFile(outPath, 'NEW=2\n', { overwrite: true });
    assert.equal(fs.readFileSync(outPath, 'utf8'), 'NEW=2\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeDotEnvFile creates a new file with restrictive permissions/ACL', () => {
  const dir = makeTempDir();
  try {
    const outPath = path.join(dir, '.env');
    writeDotEnvFile(outPath, 'SECRET=value\n');
    assert.equal(fs.readFileSync(outPath, 'utf8'), 'SECRET=value\n');

    if (process.platform === 'win32') {
      assertRestrictedWindowsAcl(outPath);
    } else {
      assert.equal(fs.statSync(outPath).mode & 0o777, 0o600);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('restrictFilePermissions tightens an existing file (and overwrite path)', () => {
  const dir = makeTempDir();
  try {
    const outPath = path.join(dir, '.env');
    fs.writeFileSync(outPath, 'OLD=1\n', 'utf8');
    restrictFilePermissions(outPath);
    if (process.platform === 'win32') {
      assertRestrictedWindowsAcl(outPath);
    } else {
      assert.equal(fs.statSync(outPath).mode & 0o777, 0o600);
    }

    writeDotEnvFile(outPath, 'NEW=2\n', { overwrite: true });
    assert.equal(fs.readFileSync(outPath, 'utf8'), 'NEW=2\n');
    if (process.platform === 'win32') {
      assertRestrictedWindowsAcl(outPath);
    } else {
      assert.equal(fs.statSync(outPath).mode & 0o777, 0o600);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
