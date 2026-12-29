<div align="center">

<img src="assets/vynk-icon.svg" alt="Vynk" width="76" height="76">

# Vynk

**A local-first password and developer secrets manager** — keep logins, TOTP seeds, recovery codes, SSH and `age` keys, and project `.env` variables in one encrypted vault.

[![License: Apache 2.0](https://img.shields.io/github/license/erkanrzgc/vynk?style=flat-square&label=license)](LICENSE)
[![CI tests](https://github.com/erkanrzgc/vynk/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/erkanrzgc/vynk/actions/workflows/ci.yml)
[![Node.js >= 22.13](https://img.shields.io/badge/node-%E2%89%A522.13-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Runtime dependencies: 0](https://img.shields.io/badge/runtime%20deps-0-brightgreen?style=flat-square)](package.json)
[![Platform: Windows x64 portable](https://img.shields.io/badge/portable-windows%20x64-0078D6?style=flat-square&logo=windows&logoColor=white)](#windows-x64-portable)

</div>

Vynk runs entirely on your machine — no cloud account and no npm runtime dependencies. Run a project with vault variables injected into the child process environment, or approve a request from an MCP client.

> [!WARNING]
> Vynk has not received an independent security audit. Read the [security model](SECURITY.md) before storing sensitive data.

## Contents

- [Features](#features)
- [Quick start](#quick-start)
  - [Windows x64 (portable)](#windows-x64-portable)
  - [Run from source](#run-from-source)
- [CLI and MCP bridge](#cli-and-mcp-bridge)
- [Security model and limits](#security-model-and-limits)
- [Build and test](#build-and-test)
- [License](#license)

## Features

- **Built-in 2FA / TOTP** — zero-dependency RFC 6238 / RFC 4226 Web Crypto engine (`SHA-1`, `SHA-256`, `SHA-512`, 6–8 digits, `otpauth://` auto-fill, optional native QR image scan, 30-second circular countdown ring).
- **Recovery codes tracker** — paste single-use 2FA recovery codes (`ABCDE-FGHIJ`), copy and mark individual codes as used, and get Watchtower alerts when three or fewer codes remain.
- **SSH and `age` key vault** — verifies RFC 4253 OpenSSH wire headers, computes exact `SHA256:...` fingerprints matching `ssh-keygen -lf`, builds `authorized_keys` forced-command (`restrict` / `-deploy=...`) lines, and verifies BIP-173 Bech32 checksums on `age1...` and `AGE-SECRET-KEY-1...` keys.
- **`.env` secrets and 32-byte hex tokens** — bulk-paste `.env` or systemd `EnvironmentFile` configs, generate 32-byte hex tokens (`openssl rand -hex 32`), copy individual masked values, or run processes without writing `.env` to disk.
- **Command palette (`Ctrl + K`)** — diacritic-insensitive fuzzy search across titles, tags (`#tag`), hosts, SSH `SHA256` fingerprints, and `.env` variable names (secret values are not indexed). Shortcuts: `Enter` (copy primary secret), `Alt+U` (username), `Alt+T` (2FA code), `Alt+A` (`authorized_keys`), `Alt+E` (edit).
- **SQLite Time Machine** — keeps up to 50 encrypted rolling snapshots in `vault_history`. Decrypt any past version in browser memory, inspect added/removed/modified diffs, and roll back in one click.
- **30-day trash and password history** — soft-deleted records stay recoverable for 30 days (with instant toast Undo). Password rotations retain the last 10 historical passwords per record.
- **Offline UI** — monochrome `#f7f7f5` off-white and `#0b0b0a` obsidian LED themes with an animated `<canvas>` scanline dot-matrix lock screen. Self-hosted fonts and assets — no external CDN or font requests.

## Quick start

### Windows x64 (portable)

1. Extract the **entire** portable ZIP into a writable folder and open **Vynk.bat**. The package includes Node.js and uses Microsoft Edge or Google Chrome.
2. Choose a master password of at least 12 characters. There is no password recovery service.
3. Open **Settings → Backups** to download an encrypted backup. Keep it outside the application folder.
4. Press **Ctrl+L** to lock, close the window, then run **Stop.bat** to stop the local server.

The portable build uses port `34781` and a separate browser profile under `app/data/browser`. Keep the whole extracted folder private after first use and distribute only the original ZIP. To migrate, export from your old vault, stop that copy, create a vault in the new folder, and import the backup under **Settings → Backups**. Import replaces the current vault — unlock with the backup password and verify your records before retiring the old copy.

### Run from source

Requires **Node.js 22.13 or newer**.

```sh
npm start
```

Open the local address printed by the server. On Windows, `npm run app` opens a standalone browser window and `npm run down` stops the background server. The source checkout uses port `3000` by default. Use the same browser profile and address each time.

## CLI and MCP bridge

By default the local bridge is **off**. To use the CLI or MCP integration:

1. Unlock Vynk and mark the `.env` records you want to expose with **Expose to bridge**.
2. Click **Settings → Developer → Enable Bridge (Until Lock)**.
3. On lock, the browser asks the server to clear bridge metadata, cancel pending approvals, and remove `data/bridge.token`.

Other processes running as your user may be able to read this token while the bridge is active.

In the portable package, use `runtime\node.exe app\vynk.js` for CLI commands and point your MCP configuration at the full paths to `runtime\node.exe` and `app\mcp-server.js`.

Every CLI or MCP command that needs `.env` values displays an approval prompt in the Vynk UI listing the record and variable names. Each approval is single-use and expires quickly; deny unknown requests. Record lookup is exact by ID, title, or app name — if multiple records match, the command fails with a candidate list instead of guessing.

### Run a project with secrets in memory

```sh
# Check bridge status and list unlocked metadata
node vynk.js status
node vynk.js list

# Inject variables directly into a child process in memory (shell: false, no .env written)
node vynk.js run my-api -- node server.js

# Or write an owner-only .env file (warns if .gitignore does not cover .env)
node vynk.js inject my-api /path/to/project .env.local

# Existing files are never overwritten unless --overwrite is explicit
node vynk.js inject my-api /path/to/project .env-old --overwrite
```

### Connect to Claude Code, Cursor, or Antigravity (MCP)

No master password or secret token is stored in your MCP configuration:

```json
{
  "mcpServers": {
    "vynk": {
      "command": "node",
      "args": ["/absolute/path/to/vynk/mcp-server.js"]
    }
  }
}
```

Exposed MCP tools:

| Tool | Description |
|---|---|
| `vynk_status` | Reports whether Vynk is running and whether the RAM bridge is unlocked. |
| `vynk_list_records` | Lists titles, usernames, URLs, tags, hosts, SSH `SHA256:...` fingerprints, `age1...` public keys, and `.env` variable **names** only (plus a `bridgeExposed` flag for env records). |
| `vynk_inject_dotenv` | Requests writing an exposed `.env` record directly to `<targetDir>/<fileName>` after UI approval. Refuses symlinks and template files (`.env.example`), refuses to overwrite an existing file unless `overwrite: true` is explicit, and applies owner-only permissions (`0600` / Windows ACL). Returns the file path and variable names. Other tools may read the file. |
| `vynk_check_env_parity` | Requests an exposed `.env` record after UI approval and compares `.env.example` variable names to report missing or extra keys without returning values in the tool result. |

## Security model and limits

- **Encryption** — the browser uses Web Crypto to encrypt records. New vaults use PBKDF2-HMAC-SHA256 with 600,000 iterations to derive a wrapping key for a random AES-256-GCM vault key. A password change rewraps that key. Existing exported copies keep their original passwords.
- **Storage** — the browser stores an encrypted payload in local storage and mirrors it to SQLite through a loopback server. When copies differ, the newest timestamp wins. Avoid editing in multiple windows at once. Snapshots live in the same database, so keep a separate backup.
- **Bridge metadata and values** — the optional bridge shares metadata such as usernames, URLs, tags, and variable names. Each request for shared environment values requires a short-lived approval. A local tool that receives values can write them to disk or pass them to another process, and an agent may then read files or logs through other tools.

Read the [security model and independent review checklist](SECURITY.md) before storing sensitive data. Report security findings privately to the maintainer with a minimal synthetic example — never attach a real vault, bridge token, password, or recovery code.

## Build and test

```sh
# Unit and integration tests
npm test

# Optional real-browser tests, isolated from application dependencies
npm ci --prefix e2e --ignore-scripts
npm run test:e2e
```

The browser tests use installed Edge on Windows and Chrome elsewhere. Set `VYNK_BROWSER` to a Chromium executable path to override this. Tests create a temporary database, bridge token, and browser profile per scenario.

### Build the Windows package

Run on Windows x64:

```sh
npm run package:windows
```

The build copies the installed signed Node.js executable, downloads its matching license text, and packages files from an explicit list. Output goes to `dist/Vynk-Windows-x64.zip`. Rebuild to update the bundled runtime. After installing the optional browser test dependency, run `npm run test:portable` to check the archive and exercise the launchers with system Node removed from the test process `PATH`.

## License

Licensed under the [Apache License, Version 2.0](LICENSE) © [erkanrzgc](https://github.com/erkanrzgc). Redistributions must retain the license text and the [NOTICE](NOTICE) file. Font notices are in `fonts/licenses/` in the source tree and `licenses/` in the Windows ZIP. The bundled Node.js license is in `runtime/LICENSE.txt`.
