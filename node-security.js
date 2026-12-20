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
const { execFileSync } = require('node:child_process');

function currentWindowsPrincipal() {
  try {
    const out = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], {
      encoding: 'utf8',
      windowsHide: true
    }).trim();
    const match = /"(S-\d-\d+(?:-\d+)+)"/.exec(out) || /\b(S-\d-\d+(?:-\d+)+)\b/.exec(out);
    if (match) return `*${match[1]}`;
  } catch {
    // fall through to username-based principal
  }
  try {
    const out = execFileSync('whoami.exe', [], { encoding: 'utf8', windowsHide: true }).trim();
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
    execFileSync('icacls.exe', [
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

// Contents are written after the file is locked down so plaintext is never exposed under inherited ACLs.
function writeDotEnvFile(outPath, content, { overwrite = false } = {}) {
  const allowOverwrite = overwrite === true;
  assertDotEnvOverwriteAllowed(outPath, allowOverwrite);

  if (allowOverwrite && fs.existsSync(outPath)) {
    if (fs.lstatSync(outPath).isSymbolicLink()) {
      throw new Error(`Refusing to overwrite symbolic link: ${outPath}`);
    }
    restrictFilePermissions(outPath);
  }

  const fd = fs.openSync(outPath, allowOverwrite ? 'w' : 'wx', 0o600);
  try {
    restrictFilePermissions(outPath);
    fs.writeSync(fd, content, null, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = {
  restrictFilePermissions,
  assertDotEnvOverwriteAllowed,
  writeDotEnvFile
};
