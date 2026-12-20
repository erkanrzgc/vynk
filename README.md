<div align="center">

# VYNK

### Zero-knowledge, local-first password & secrets manager — with zero npm dependencies and an approval-gated, scope-limited MCP bridge.

[![Node 22.13+](https://img.shields.io/badge/node-%3E%3D22.13-10b981.svg)](https://nodejs.org/)
[![Dependencies: 0](https://img.shields.io/badge/dependencies-0-6366f1.svg)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-090b10.svg)](package.json)

</div>

---

**Vynk** is an offline, local-first desktop vault built purely on native Node.js (`node:http`, `node:sqlite`) and the Web Crypto API (`PBKDF2-HMAC-SHA256` + `AES-256-GCM`). There is **no cloud**, **no account**, and **zero third-party `npm` dependencies** — eliminating supply-chain attack surface entirely.

Beyond standard logins, cards, and notes, Vynk treats **developer and self-hosting secrets** as first-class citizens: live **RFC 6238 TOTP (2FA)** codes, **single-use recovery code** tracking, **OpenSSH `SHA256:...` wire-verified keys** (with forced-command `authorized_keys` generation), **BIP-173 Bech32-verified `age` keys**, **`.env` environment vaults**, **encrypted SQLite Time Machine snapshots**, and an opt-in **MCP & CLI bridge** that keeps secrets out of AI context windows and gates every value request behind a single-use approval prompt in the Vynk UI. The bridge is not a guarantee against a malicious local process; see [Security limits of the bridge](#security-limits-of-the-bridge).

---

## Quick Start

Requires **Node.js 22.13+** (tested on Node 24). Zero installation step (`npm install` is not even needed).

```bash
git clone https://github.com/erkanrzgc/vynk.git
cd vynk

# Start the local server on http://127.0.0.1:3000
npm start

# Windows: launch directly in a native standalone desktop window
npm run app
```

Run the full test suite (75+ cryptographic, server, TOTP, SSH/age, Time Machine, and MCP bridge tests):

```bash
npm test
```

---

## Architecture & Security Model

```text
┌─ Browser / App Window (Web Crypto) ──────────────┐      ┌─ Local Node.js Process (127.0.0.1 only) ──────┐
│                                                  │      │                                               │
│  Master Password ──PBKDF2 (600k)──► KEK          │      │  server.js (0 dependencies)                   │
│  KEK unwraps ──► 256-bit AES-GCM Vault Key       │      │    • Strict Host check (anti-DNS rebinding)   │
│    (non-extractable CryptoKey in RAM;            │◄────►│    • Per-start X-Vault-Token (no CORS)        │
│     raw bytes zeroed immediately)                │      │    • data/vault.db (node:sqlite, ciphertext)  │
│                                                  │      │    • Encrypted rolling snapshots (Time Machine│
└──────────────────────────────────────────────────┘      └───────────────────────▲───────────────────────┘
                                                                                  │ (Opt-in RAM bridge,
                                                                                  │  owner-only bridge.token,
                                                                                  │  wiped on lock)
                                                          ┌───────────────────────┴───────────────────────┐
                                                          │  mcp-server.js (MCP)       │  vynk.js (CLI)  │
                                                          │  • Metadata & env NAMES     │  • vynk run --  │
                                                          │  • UI approval per value    │    (RAM env,    │
                                                          │    request (single-use)     │     shell:false)│
                                                          │  • No secret values to AI   │                 │
                                                          └───────────────────────────────────────────────┘
```

### Key Invariants

1. **Two-tier key hierarchy:** Your master password never encrypts records directly. `PBKDF2-HMAC-SHA256` (600,000 iterations, random 128-bit salt) derives a Key Encryption Key (KEK) that wraps a randomly generated 256-bit AES-GCM Vault Key. Rotating your master password re-wraps only the Vault Key.
2. **Non-extractable session key:** Once unwrapped, the Vault Key is imported into Web Crypto with `extractable: false` and the raw byte buffer is zeroed in place (`bytes.fill(0)`). Locking the vault (`Ctrl + L` or auto-lock) drops the key reference, clears all decrypted DOM nodes, stops TOTP timers, and flushes pending secrets from the clipboard.
3. **Loopback hardening:** `server.js` binds exclusively to `127.0.0.1`, sends no CORS headers, enforces `Host` header validation against DNS rebinding, requires a per-start 256-bit `X-Vault-Token` checked via `crypto.timingSafeEqual`, enforces `application/json` on writes, and serves a fixed static allowlist under strict CSP (`script-src 'self'`).
4. **Approval-gated MCP bridge (not an absolute zero-leak guarantee):** No MCP tool returns a password, private key, TOTP seed, or `.env` value to the AI context. The bridge sync payload carries non-secret metadata and variable names only — never `.env` values, even for records marked **Expose to bridge**; the server rejects sync payloads that contain values. Every value request (`POST /api/bridge/client/env`) creates a short-lived, single-use approval visible in the unlocked Vynk UI showing the record and requested variable names. Only when you click **Approve** does the browser read the values from the open vault and send them with the approval; the server hands them once to the waiting request and does not store them. Exact-only record matching prevents fuzzy mismatches, and ambiguous matches return a candidate list instead of guessing.

### Security limits of the bridge

The "zero-leak" property applies to **MCP tool output and AI context**, not to the local machine as a whole. Be aware of these limits:

- `data/bridge.token` contains the local bridge token while the bridge is enabled. Any local process running as your OS user that can read that file (and who you approve requests for) can reach the local bridge API. Approval mitigates silent token-only exfiltration, but it is not a guarantee against a user who clicks **Approve** or against malware already running with your privileges.
- Only `.env` records explicitly marked **Expose to bridge** can return values; all other records expose non-secret metadata and variable names only. Approvals are single-use and expire after a short window (default 60 seconds).
- `vynk inject` and `vynk_inject_dotenv` never overwrite an existing `.env` unless `overwrite` is passed explicitly (`--overwrite` in the CLI). Injected files are locked to the current user: `0600` on POSIX, and on Windows an explicit **ACL** (inherited permissions removed, current user only) because `mode: 0o600` is ignored on Windows.
- Locking the vault clears the RAM bridge data, cancels pending approvals, and deletes `data/bridge.token`.

---

## Capabilities

| Capability | Details |
|---|---|
| **Built-in 2FA / TOTP** | Zero-dependency RFC 6238 / RFC 4226 Web Crypto engine (`SHA-1`, `SHA-256`, `SHA-512`, 6–8 digits, `otpauth://` auto-fill, optional native QR image scan, 30s circular countdown ring). |
| **Recovery Codes Tracker** | Paste single-use 2FA recovery codes (`ABCDE-FGHIJ`), copy & mark individual codes as used, and get Watchtower alerts when `<= 3` codes remain. |
| **SSH & `age` Key Vault** | Verifies RFC 4253 OpenSSH wire headers, computes exact `SHA256:...` fingerprints matching `ssh-keygen -lf`, builds `authorized_keys` forced-command (`restrict` / `-deploy=...`) lines, and verifies BIP-173 Bech32 checksums on `age1...` and `AGE-SECRET-KEY-1...` keys. |
| **`.env` Secrets & 32B Hex** | Bulk-paste `.env` or systemd `EnvironmentFile` configs, generate 32-byte hex tokens (`openssl rand -hex 32`), copy individual masked values, or run processes without writing `.env` to disk. |
| **`Ctrl + K` Command Palette** | Diacritic-insensitive fuzzy search across titles, tags (`#tag`), hosts, SSH `SHA256` fingerprints, and `.env` variable names (without indexing secret values). Keyboard shortcuts: `Enter` (copy primary secret), `Alt+U` (username), `Alt+T` (2FA code), `Alt+A` (`authorized_keys`), `Alt+E` (edit). |
| **SQLite Time Machine** | Keeps up to 50 encrypted rolling snapshots in `vault_history`. Decrypt any past version in browser RAM, inspect added/removed/modified diffs, and roll back in one click. |
| **30-Day Trash & Password History** | Soft-deleted records stay recoverable for 30 days (with instant toast Undo). Password rotations automatically retain the last 10 historical passwords per record. |
| **100% Offline Editorial UI** | Monochrome `#f7f7f5` off-white & `#0b0b0a` obsidian LED themes with a real-time 60fps `<canvas>` scanline dot-matrix lock screen. Self-hosted fonts and assets — zero external CDN or font requests. |

---

## Local CLI (`vynk.js`) & MCP Server (`mcp-server.js`)

By default, the local bridge is **OFF**. To use CLI or MCP integration, unlock Vynk, mark the `.env` records you want to expose with **Expose to bridge**, and click **Settings → Enable Bridge (Until Lock)**. Locking Vynk immediately wipes the RAM snapshot, cancels pending approvals, and deletes `data/bridge.token`.

Every CLI/MCP command that needs `.env` values displays an approval prompt in the Vynk UI listing the record and variable names. Each approval is single-use and expires quickly; deny unknown requests. Record lookup is exact by ID, title, or app name — if multiple records match, the command fails with a candidate list instead of guessing.

### Run a project with secrets in RAM (no `.env` file on disk)

```bash
# Check bridge status and list unlocked metadata
node vynk.js status
node vynk.js list

# Inject variables directly into a child process in RAM (shell: false, no .env written)
node vynk.js run my-api -- node server.js

# Or write an owner-only .env file (warns if .gitignore does not cover .env)
node vynk.js inject my-api /path/to/project .env.local

# Existing files are never overwritten unless --overwrite is explicit
node vynk.js inject my-api /path/to/project .env-old --overwrite
```

### Connect to Claude Code / Cursor / Antigravity (MCP)

Notice that **no master password or secret token is stored in your MCP configuration**:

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
- `vynk_status` — Reports whether Vynk is running and whether the RAM bridge is unlocked.
- `vynk_list_records` — Lists titles, tags, hosts, SSH `SHA256:...` fingerprints, `age1...` public keys, and `.env` variable **names** only (plus an `exposed` flag for env records).
- `vynk_inject_dotenv` — Requests writing an exposed `.env` record directly to `<targetDir>/<fileName>` after UI approval. Refuses symlinks and template files (`.env.example`), refuses to overwrite an existing file unless `overwrite: true` is explicit, and applies owner-only permissions (`0600` / Windows ACL). Returns only variable names to the AI.
- `vynk_check_env_parity` — Requests an exposed `.env` record after UI approval and compares `.env.example` variable names to report missing or extra keys without exposing values to the AI.

---

## License

MIT © [erkanrzgc](https://github.com/erkanrzgc)
