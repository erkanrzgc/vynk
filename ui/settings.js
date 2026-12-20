import { MAX_IMPORT_FILE_BYTES, MIN_MASTER_PASSWORD_LENGTH, createEl } from './dom.js';

export class VaultSettings {
  section = 'vault';

  constructor(app) {
    this.app = app;
  }

  bindNavigation() {
    this.buttons = this.app.viewSettings.querySelectorAll('[data-settings]');
    this.resetOptions = document.getElementById('resetOptions');
    this.buttons.forEach(button => {
      button.addEventListener('click', () => this.showSection(button.dataset.settings));
    });
  }

  showSection(section = 'vault') {
    this.section = section;
    this.resetOptions.open = false;
    this.buttons.forEach(button => {
      const selected = button.dataset.settings === section;
      button.setAttribute('aria-pressed', String(selected));
      document.getElementById(button.getAttribute('aria-controls')).hidden = !selected;
    });
    if (section === 'developer') this.app.bridge.refreshMcpBridgeStatus();
    if (section === 'backups') this.app.history.loadTimeMachine();
  }

  // ==========================================================================
  // Settings: Master Password (plan.md section 27), Backup & Wipe
  // ==========================================================================
  async handleChangeMasterPassword() {
    const curr = this.app.currentMasterPass.value;
    const next = this.app.newMasterPass.value;

    if (!this.app.vaultKey) return;
    if (next.length < MIN_MASTER_PASSWORD_LENGTH) {
      this.app.showToast(this.app.t('passwordTooShort'), 'error');
      return;
    }

    try {
      await this.app.enqueueVaultWrite(async () => {
        const vaultPayload = this.app.readLocalPayload();
        if (!vaultPayload) throw new Error('VAULT_PAYLOAD_MISSING');

        // Verifies the current password and re-wraps only the vault key (plan.md Section 27)
        const newPayload = await window.cryptoEngine.changeMasterPassword(curr, next, vaultPayload);
        const savedLocally = this.app.writeLocalPayload(newPayload);
        const savedOnServer = await this.app.saveToServer(newPayload, { forceSnapshot: true });
        if (!savedLocally && !savedOnServer) throw new Error('VAULT_NOT_STORED');
        // The pre-restore safety copy still opens with an old password; drop it
        localStorage.removeItem(this.app.PREV_STORAGE_KEY);
      });

      this.app.currentMasterPass.value = '';
      this.app.newMasterPass.value = '';
      this.app.showToast(this.app.t('passwordChanged'), 'success');
    } catch (err) {
      const messageKey = {
        UPGRADE_REQUIRED: 'upgradeRequired',
        VAULT_NOT_STORED: 'saveFailed'
      }[err.message] || 'wrongPassword';
      this.app.showToast(this.app.t(messageKey), 'error');
    }
  }

  downloadFile(content, fileName, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = createEl('a', { href: url, download: fileName });
    a.click();
    // Revoking synchronously can cancel the download in some browsers
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  exportEncryptedBackup() {
    const vaultPayload = this.app.readLocalPayload();
    if (!vaultPayload) return;

    this.downloadFile(JSON.stringify(vaultPayload), 'my-vault.vynk', 'application/json'); // plan.md Section 23
    this.app.showToast(this.app.t('exportEncSuccess'), 'success');
  }

  readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsText(file);
    });
  }

  async handleImportFile(event) {
    const file = event.target.files[0];
    if (!file) return;

    try {
      if (!this.app.vaultKey || file.size > MAX_IMPORT_FILE_BYTES) throw new Error('IMPORT_REJECTED');

      const content = await this.readFileAsText(file);
      if (file.name.toLowerCase().endsWith('.csv')) {
        await this.importItems(VaultUtils.csvToItems(content));
        return;
      }

      const parsed = JSON.parse(content);
      if (VaultUtils.isValidVaultPayload(parsed)) {
        await this.restoreBackup(parsed);
      } else if (Array.isArray(parsed)) {
        await this.importItems(parsed.map(VaultUtils.normalizeImportedItem).filter(Boolean));
      } else {
        throw new Error('UNKNOWN_IMPORT_FORMAT');
      }
    } catch (err) {
      console.error('Import failed:', err.message);
      this.app.showToast(this.app.t('importError'), 'error');
    } finally {
      this.app.importFileInput.value = '';
    }
  }

  async importItems(items) {
    if (items.length === 0) throw new Error('NOTHING_TO_IMPORT');
    // On a storage failure (e.g. quota) commitItems rolls back and has already shown an error
    const saved = await this.app.commitItems([...items, ...this.app.vaultItems], { forceSnapshot: true });
    if (saved) this.app.showToast(`${this.app.t('importSuccess')} (${items.length})`, 'success');
  }

  // Replaces the vault with an encrypted backup; the current vault is kept as a safety copy
  async restoreBackup(backupPayload) {
    if (!confirm(this.app.t('restoreConfirm'))) return;

    const restoredOk = await this.app.enqueueVaultWrite(async () => {
      const currentPayload = this.app.readLocalPayload();
      if (currentPayload) {
        // Throws on a full storage, which aborts the restore before anything is replaced
        localStorage.setItem(this.app.PREV_STORAGE_KEY, JSON.stringify(currentPayload));
      }

      // Bump updatedAt so the restored vault wins the newest-copy sync
      const restored = { ...VaultUtils.pickVaultFields(backupPayload), updatedAt: new Date().toISOString() };
      const savedLocally = this.app.writeLocalPayload(restored);
      const savedOnServer = await this.app.saveToServer(restored, { forceSnapshot: true });
      return savedLocally || savedOnServer;
    });

    if (!restoredOk) {
      this.app.showToast(this.app.t('saveFailed'), 'error');
      return;
    }
    this.app.lockVault();
    this.app.showToast(this.app.t('restoreDone'), 'success');
  }

  readPreviousPayload() {
    try {
      const raw = localStorage.getItem(this.app.PREV_STORAGE_KEY);
      const payload = raw ? JSON.parse(raw) : null;
      return payload && VaultUtils.isValidVaultPayload(payload) ? payload : null;
    } catch {
      return null;
    }
  }

  updateRevertButton() {
    this.app.btnRevertRestore.hidden = this.readPreviousPayload() === null;
  }

  // Undo for a backup restore that turned out to be the wrong file or has an unknown password
  async revertToPreviousVault() {
    const previous = this.readPreviousPayload();
    if (!previous || !confirm(this.app.t('revertConfirm'))) return;

    const reverted = await this.app.enqueueVaultWrite(async () => {
      // Bump updatedAt so the reverted vault wins the newest-copy sync
      const payload = { ...previous, updatedAt: new Date().toISOString() };
      const savedLocally = this.app.writeLocalPayload(payload);
      const savedOnServer = await this.app.saveToServer(payload, { forceSnapshot: true });
      if (!savedLocally && !savedOnServer) return false;
      localStorage.removeItem(this.app.PREV_STORAGE_KEY);
      return true;
    });

    if (!reverted) {
      this.app.showToast(this.app.t('saveFailed'), 'error');
      return;
    }
    this.updateRevertButton();
    this.app.showToast(this.app.t('revertDone'), 'success');
    this.app.unlockPassword.focus();
  }

  async handleWipeVault() {
    if (!confirm(this.app.t('confirmWipe'))) return;

    // Queued so a save still in flight cannot recreate the vault after the wipe.
    // The server copy goes first: if it cannot be deleted, nothing is deleted, otherwise
    // the server vault would silently come back on the next start.
    const wiped = await this.app.enqueueVaultWrite(async () => {
      await this.app.fetchServerVault(); // refresh connection state
      if (!(await this.app.wipeFromServer())) return false;
      [this.app.STORAGE_KEY, this.app.COMPAT_STORAGE_KEY, this.app.LEGACY_STORAGE_KEY, this.app.PREV_STORAGE_KEY, 'aegis_vault_payload_prev']
        .forEach(key => localStorage.removeItem(key));
      return true;
    });

    if (!wiped) {
      this.app.showToast(this.app.t('wipeFailed'), 'error');
      return;
    }

    this.app.vaultKey = null;
    this.app.vaultItems = [];
    this.app.clearSensitiveUi();
    this.app.clipboard.flushPendingClipboardClear();
    this.app.checkInitialVaultState();
    this.app.showToast(this.app.t('wipeDone'), 'info');
  }
}
