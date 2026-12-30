/**
 * Vynk - Node-only file security helpers (Zero Dependencies)
 * - POSIX: chmod 0600 (owner read/write only)
 * - Windows: POSIX mode bits are ignored by Node, so replace the inherited DACL with a
 *   single explicit full-control ACE for the current user via icacls.exe.
 * - Writes .env files without replacing an existing target unless overwrite is explicit.
 */

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// Always invoke the OS binaries by absolute System32 path: Git Bash (or a hijacked PATH)
// can otherwise resolve `whoami`/`icacls` to incompatible POSIX/Git tools.
function windowsSystem32Exe(name) {
  const systemRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  return path.join(systemRoot, 'System32', name);
}

function currentWindowsPrincipal() {
  const whoami = windowsSystem32Exe('whoami.exe');
  try {
    const out = execFileSync(whoami, ['/user', '/fo', 'csv', '/nh'], {
      encoding: 'utf8',
      windowsHide: true
    }).trim();
    const match = /"(S-\d-\d+(?:-\d+)+)"/.exec(out) || /\b(S-\d-\d+(?:-\d+)+)\b/.exec(out);
    if (match) return `*${match[1]}`;
  } catch {
    // fall through to username-based principal
  }
  try {
    const out = execFileSync(whoami, [], { encoding: 'utf8', windowsHide: true }).trim();
    if (out) return out;
  } catch {
    // fall through
  }
  const username = process.env.USERNAME || os.userInfo().username;
  return process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${username}` : username;
}

function restrictFilePermissions(filePath) {
  if (process.platform === 'win32') {
    const principal = currentWindowsPrincipal();
    execFileSync(windowsSystem32Exe('icacls.exe'), [
      filePath,
      '/inheritance:r',
      '/grant:r',
      `${principal}:F`
    ], { stdio: 'ignore', windowsHide: true });
    return;
  }
  fs.chmodSync(filePath, 0o600);
}

function assertDotEnvOverwriteAllowed(outPath, overwrite = false) {
  if (overwrite === true) return;
  if (fs.existsSync(outPath)) {
    throw new Error(`FILE_EXISTS: ${outPath} already exists. Pass overwrite explicitly to replace it.`);
  }
}

function isSymlink(filePath) {
  try {
    return fs.lstatSync(filePath).isSymbolicLink();
  } catch {
    return false;
  }
}

// Contents are written after the file is locked down so plaintext is never exposed under inherited ACLs.
function writeDotEnvFile(outPath, content, { overwrite = false } = {}) {
  const allowOverwrite = overwrite === true;
  if (isSymlink(outPath)) {
    throw new Error(`Refusing to overwrite symbolic link: ${outPath}`);
  }
  assertDotEnvOverwriteAllowed(outPath, allowOverwrite);
  const existedBefore = fs.existsSync(outPath);

  if (allowOverwrite && existedBefore) {
    restrictFilePermissions(outPath);
  }

  let fd = fs.openSync(outPath, allowOverwrite ? 'w' : 'wx', 0o600);
  try {
    restrictFilePermissions(outPath);
    fs.writeSync(fd, content, null, 'utf8');
  } catch (err) {
    try { fs.closeSync(fd); } catch { /* already closed */ }
    fd = null;
    // Do not leave behind a newly created empty .env if we could not lock it down.
    if (!existedBefore) {
      try { fs.unlinkSync(outPath); } catch { /* already removed */ }
    }
    throw err;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function isStrictAbsolutePath(p) {
  if (typeof p !== 'string' || p.length === 0) return false;
  if (!path.isAbsolute(p)) return false;
  // Reject drive-relative root paths on Windows (e.g. "\foo"), while allowing UNC ("\\server\share").
  if (process.platform === 'win32' && /^[\\/](?![\\/])/.test(p)) return false;
  return true;
}

function resolveVynkDataDir(baseDir = __dirname, env = process.env) {
  const raw = env && env.VYNK_DATA_DIR;
  if (raw === undefined || raw === '') {
    return path.join(baseDir, 'data');
  }
  const dir = String(raw);
  if (!isStrictAbsolutePath(dir)) {
    throw new Error(`VYNK_DATA_DIR must be an absolute path: ${dir}`);
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

module.exports = {
  windowsSystem32Exe,
  resolveVynkDataDir,
  restrictFilePermissions,
  assertDotEnvOverwriteAllowed,
  writeDotEnvFile
};
