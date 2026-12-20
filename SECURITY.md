# Vynk security model

Vynk is a local password and developer secrets manager. This document describes intended behaviour and review scope. No independent audit report accompanies this build.

## What needs to be trusted

- **Host and browser.** The browser runs the code served by the local Node process. Anyone who controls that code, an extension with page access, or the OS account may be able to observe an unlocked vault. The loopback server and session header do not authenticate the user to other programs running as that account.
- **Storage.** Vault payloads and snapshots are encrypted in the browser. SQLite and browser storage also contain metadata. An encrypted backup is a separate copy that can still be opened with the password used when it was created. Changing a password or resetting a vault does not revoke exported backups or erase other profiles.
- **Copies outside Vynk.** Clipboard management is best effort. Clipboard history, terminal logs, child processes and files written by tools are outside Vynk's control. Closing a window may leave the local server running. Lock the vault before closing it.
- **Recovery.** There is no password recovery service. Keep a separate encrypted backup and test restoring it with disposable data before relying on it. Time Machine uses the same database as the current vault.

## Bridge permissions

The bridge starts disabled. While enabled, clients with the bridge token can read metadata for active records, including titles, URLs, usernames, tags, hostnames, public keys or fingerprints, and environment variable names. Avoid placing secret values in these fields.

Only shared environment records are eligible for value requests. The unlocked browser displays the record and keys and supplies the values on approval. The prompt does not establish the identity of the requesting process or the destination of its output. Decline unexpected requests. Locking attempts to cancel pending requests and remove the bridge token. Previously delivered values remain available to their recipients.

The MCP tools omit secret fields from their normal results. An agent with access to the working directory or terminal can still read an injected file or process output. The parity tool currently requests the record values even though it reports only variable names.

## Independent review checklist

Review a fixed revision using generated fixtures and isolated browser profiles. Record the OS, browser, runtime version, revision and results. Keep real vaults and tokens out of reports.

| Area | Evidence to collect |
| --- | --- |
| Storage and recovery | Restore an exported backup into a fresh profile. Verify rotation, old backup behaviour, snapshot rollback and interrupted writes. |
| Session lifecycle | Observe manual and automatic lock with the editor, command palette, clipboard and a pending approval. Verify which data remains on screen and on disk. |
| Local server | Review loopback binding, request validation, static file list and separation of browser and bridge permissions. |
| CLI and MCP | Confirm metadata scope, approval expiry and denial, output contents, file permissions and overwrite prompts. |
| Windows distribution | Compare the archive to the source manifest. Check the bundled runtime signature and notices. Test startup, shutdown and upgrades under a standard user account. |

Run the local and browser tests described in README.md as supporting evidence. Report findings privately to the maintainer with a minimal synthetic example. Do not attach a real vault, bridge token, password, or recovery code.
