import { UNKNOWN_CLIPBOARD_HASH } from './dom.js';

export class ClipboardManager {
  CLIPBOARD_CLEAR_MS = 30000;
  clipboardClearTimeout = null;
  pendingClipboardHash = null;

  constructor(app) {
    this.app = app;
  }

  async copyToClipboard(text, isSensitive = false, customToastMessage = '') {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      this.app.showToast(this.app.t('copyFailed'), 'error');
      return;
    }

    if (!isSensitive) {
      this.app.showToast(customToastMessage || this.app.t('copied'), 'success');
      return;
    }

    // Default 30s clipboard clear from plan.md section 18
    this.app.showToast(customToastMessage || this.app.t('copiedWithClear'), 'success');
    if (this.clipboardClearTimeout) clearTimeout(this.clipboardClearTimeout);
    // Only a hash is remembered, so no plaintext secret outlives a lock in memory.
    // UNKNOWN_CLIPBOARD_HASH marks "pending, hash not computed yet" (clear unconditionally).
    this.pendingClipboardHash = UNKNOWN_CLIPBOARD_HASH;
    this.clipboardClearTimeout = setTimeout(() => this.clearClipboardIfOurs(), this.CLIPBOARD_CLEAR_MS);
    const hash = await VaultUtils.hashSecret(text);
    if (this.pendingClipboardHash === UNKNOWN_CLIPBOARD_HASH) {
      this.pendingClipboardHash = hash;
    }
  }

  // True when we can read the clipboard without prompting and it holds something else now
  async clipboardHoldsOtherValue(expectedHash) {
    if (expectedHash === UNKNOWN_CLIPBOARD_HASH) return false;
    try {
      const permission = await navigator.permissions.query({ name: 'clipboard-read' });
      if (permission.state !== 'granted') return false;
      return (await VaultUtils.hashSecret(await navigator.clipboard.readText())) !== expectedHash;
    } catch {
      return false; // Permission API or clipboard read unavailable: clear to be safe
    }
  }

  // Clears the clipboard only if it still holds our secret. Without read permission we
  // cannot check (and must not prompt), so we clear unconditionally.
  async clearClipboardIfOurs() {
    if (this.clipboardClearTimeout) {
      clearTimeout(this.clipboardClearTimeout);
      this.clipboardClearTimeout = null;
    }
    const expectedHash = this.pendingClipboardHash;
    if (expectedHash === null) return;

    if (await this.clipboardHoldsOtherValue(expectedHash)) {
      this.pendingClipboardHash = null;
      return;
    }

    try {
      await navigator.clipboard.writeText('');
      this.pendingClipboardHash = null;
    } catch {
      // Window not focused: the hash stays pending and the focus listener retries
    }
  }

  // Called on lock/wipe: clear a pending secret right away instead of waiting for the timer
  flushPendingClipboardClear() {
    if (this.clipboardClearTimeout) {
      clearTimeout(this.clipboardClearTimeout);
      this.clipboardClearTimeout = null;
    }
    if (this.pendingClipboardHash !== null) {
      this.clearClipboardIfOurs();
    }
  }
}
