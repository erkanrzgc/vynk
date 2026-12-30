const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const { execFileSync } = childProcess;

const {
  resolveVynkDataDir,
  restrictFilePermissions,
  assertDotEnvOverwriteAllowed,
  writeDotEnvFile
} = require('../node-security.js');

function loadNodeSecurityWithExecMock(impl) {
  const modulePath = require.resolve('../node-security.js');
  const originalExec = childProcess.execFileSync;
  delete require.cache[modulePath];
  childProcess.execFileSync = impl;
  try {
    return require('../node-security.js');
  } finally {
    childProcess.execFileSync = originalExec;
  }
}

function unloadNodeSecurityCache() {
  delete require.cache[require.resolve('../node-security.js')];
}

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

test('Windows ACL helpers call System32 executables by full path instead of PATH lookup', () => {
  if (process.platform !== 'win32') return;
  const calls = [];
  const systemRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  let security;
  try {
    security = loadNodeSecurityWithExecMock((file, args) => {
      calls.push({ file, args });
      if (/whoami\.exe$/i.test(String(file))) {
        return '"DESKTOP\\user","S-1-5-21-111-222-333-1001"\r\n';
      }
      return '';
    });
    const dir = makeTempDir();
    try {
      const outPath = path.join(dir, 'acl.txt');
      fs.writeFileSync(outPath, 'x', 'utf8');
      security.restrictFilePermissions(outPath);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } finally {
    unloadNodeSecurityCache();
  }

  const whoamiCall = calls.find(c => /whoami\.exe$/i.test(String(c.file)));
  const icaclsCall = calls.find(c => /icacls\.exe$/i.test(String(c.file)));
  assert.ok(whoamiCall, 'whoami.exe was never called');
  assert.ok(icaclsCall, 'icacls.exe was never called');
  assert.equal(
    whoamiCall.file.toLowerCase(),
    path.join(systemRoot, 'System32', 'whoami.exe').toLowerCase()
  );
  assert.equal(
    icaclsCall.file.toLowerCase(),
    path.join(systemRoot, 'System32', 'icacls.exe').toLowerCase()
  );
});

test('writeDotEnvFile deletes the newly created empty file when permissions cannot be restricted', () => {
  const dir = makeTempDir();
  try {
    const outPath = path.join(dir, '.env');
    if (process.platform === 'win32') {
      let security;
      try {
        security = loadNodeSecurityWithExecMock(file => {
          if (/whoami\.exe$/i.test(String(file))) {
            return '"DESKTOP\\user","S-1-5-21-111-222-333-1001"\r\n';
          }
          throw new Error('icacls failed for test');
        });
        assert.throws(() => security.writeDotEnvFile(outPath, 'SECRET=value\n'), /icacls failed/i);
      } finally {
        unloadNodeSecurityCache();
      }
    } else {
      const originalChmod = fs.chmodSync;
      fs.chmodSync = () => { throw new Error('chmod failed for test'); };
      try {
        assert.throws(() => writeDotEnvFile(outPath, 'SECRET=value\n'), /chmod failed/i);
      } finally {
        fs.chmodSync = originalChmod;
      }
    }
    assert.equal(fs.existsSync(outPath), false, 'partial empty .env file must be removed on ACL failure');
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

test('resolveVynkDataDir defaults to <base>/data, creates missing absolute VYNK_DATA_DIR, and rejects relative paths', () => {
  const dir = makeTempDir();
  try {
    const defaultDir = resolveVynkDataDir(dir, {});
    assert.equal(defaultDir, path.join(dir, 'data'));
    assert.equal(fs.existsSync(defaultDir), false, 'default path lookup must not pre-create directory');

    assert.throws(() => resolveVynkDataDir(dir, { VYNK_DATA_DIR: 'relative/data' }), /absolute path/i);
    assert.throws(() => resolveVynkDataDir(dir, { VYNK_DATA_DIR: './local-data' }), /absolute path/i);
    if (process.platform === 'win32') {
      assert.throws(() => resolveVynkDataDir(dir, { VYNK_DATA_DIR: '\\drive-relative' }), /absolute path/i);
    }

    const custom = path.join(dir, 'nested', 'custom-data');
    assert.equal(resolveVynkDataDir(dir, { VYNK_DATA_DIR: custom }), custom);
    assert.equal(fs.existsSync(custom), true, 'missing VYNK_DATA_DIR must be created automatically');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
