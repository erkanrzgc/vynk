import { PASSWORD_MASK, TOTP_PLACEHOLDER, createEl } from './dom.js';

export class ItemEditor {
  modalRecoveryState = [];

  constructor(app) {
    this.app = app;
  }

  // ==========================================================================
  // Modal Handling
  // ==========================================================================
  openAddModal() {
    this.resetItemForm();
    this.app.itemModalTitle.textContent = this.app.t('newItem');
    const directTypes = ['login', 'ssh', 'env', 'card', 'note', 'api'];
    this.app.itemTypeSelect.value = directTypes.includes(this.app.currentCategory) ? this.app.currentCategory : 'login';
    this.updateModalFieldsByType();
    if (this.app.itemTypeSelect.value === 'env') {
      this.appendEnvEditorRow('', '', false);
    }
    this.app.itemModal.classList.add('active');
    setTimeout(() => this.app.itemTitle.focus(), 150);
  }

  openEditModal(itemRef, options = {}) {
    // Callers may hold an older snapshot (e.g. the audit list); always edit the current version
    const item = this.app.vaultItems.find(i => i.id === itemRef.id);
    if (!item || VaultUtils.isTrashed(item)) return;

    this.resetItemForm();
    this.app.itemId.value = item.id;
    this.app.itemModalTitle.textContent = item.title;
    this.app.itemTypeSelect.value = item.type;
    this.app.itemTitle.value = item.title || '';
    this.app.itemUrl.value = item.url || '';
    this.app.itemUsername.value = item.username || '';
    this.app.itemPassword.value = item.password || '';
    if (this.app.itemTotp) this.app.itemTotp.value = item.totp || '';

    // Recovery codes
    this.modalRecoveryState = Array.isArray(item.recoveryCodes)
      ? item.recoveryCodes.map(c => ({ code: c.code, usedAt: c.usedAt || null }))
      : [];
    if (this.app.itemRecoveryInput) {
      this.app.itemRecoveryInput.value = this.modalRecoveryState.map(c => c.code).join('\n');
    }
    this.renderModalRecoveryChips();

    // SSH & age fields
    if (this.app.sshRole) this.app.sshRole.value = item.sshRole || 'root';
    if (this.app.sshHost) this.app.sshHost.value = item.sshHost || '';
    if (this.app.sshDeployApps) this.app.sshDeployApps.value = item.sshDeployApps || '';
    if (this.app.sshPublicKey) this.app.sshPublicKey.value = item.sshPublicKey || '';
    if (this.app.sshPrivateKey) this.app.sshPrivateKey.value = item.sshPrivateKey || '';
    if (this.app.sshPassphrase) this.app.sshPassphrase.value = item.sshPassphrase || '';
    if (this.app.agePublicKey) this.app.agePublicKey.value = item.agePublicKey || '';
    if (this.app.ageSecretKey) this.app.ageSecretKey.value = item.ageSecretKey || '';

    // Env (.env) fields
    if (this.app.kadranApp) this.app.kadranApp.value = item.kadranApp || '';
    if (this.app.kadranServer) this.app.kadranServer.value = item.kadranServer || '';
    if (this.app.envBridgeExposed) this.app.envBridgeExposed.checked = item.bridgeExposed === true;
    if (this.app.envRowsContainer) {
      const vars = Array.isArray(item.envVars) ? item.envVars : [];
      if (vars.length > 0) {
        vars.forEach(v => this.appendEnvEditorRow(v.key, v.value, false));
      } else if (item.type === 'env') {
        this.appendEnvEditorRow('', '', false);
      }
    }

    this.app.cardHolder.value = item.cardHolder || '';
    this.app.cardNumber.value = item.cardNumber || '';
    this.app.cardExpiry.value = item.cardExpiry || '';
    this.app.cardCvv.value = item.cardCvv || '';
    this.app.apiKeyVal.value = item.apiKey || '';
    this.app.apiSecretVal.value = item.apiSecret || '';
    if (this.app.itemTags) this.app.itemTags.value = Array.isArray(item.tags) ? item.tags.join(', ') : '';
    this.app.itemNotes.value = item.notes || '';
    this.app.itemIsFavorite.checked = !!item.isFavorite;

    this.updateModalFieldsByType();
    if (item.password) {
      this.app.audit.updatePasswordStrength(item.password, this.app.itemStrengthFill);
    }
    this.renderPasswordHistory(item.passwordHistory);
    this.handleModalTotpInput(false);
    this.updateSshLiveMeta();
    this.updateAgeLiveMeta(false);
    this.app.itemModal.classList.add('active');
    if (options.focusTotp && this.app.itemTotp) {
      setTimeout(() => this.app.itemTotp.focus(), 150);
    } else if (options.openRecovery && this.app.recoveryCodesBox) {
      this.app.recoveryCodesBox.open = true;
      setTimeout(() => this.app.itemRecoveryInput && this.app.itemRecoveryInput.focus(), 150);
    }
  }

  // ==========================================================================
  // Modal Helpers: Recovery Codes, SSH/age Verification & .env Editor
  // ==========================================================================
  syncModalRecoveryPreview() {
    if (!this.app.itemRecoveryInput || !window.InfraUtils) return;
    this.modalRecoveryState = window.InfraUtils.parseRecoveryCodes(
      this.app.itemRecoveryInput.value,
      this.modalRecoveryState
    );
    this.renderModalRecoveryChips();
  }

  renderModalRecoveryChips() {
    if (!this.app.recoveryCodesList || !this.app.lblRecoveryCodes || !window.InfraUtils) return;
    this.app.recoveryCodesList.replaceChildren();
    const stats = window.InfraUtils.countRecoveryCodes(this.modalRecoveryState);

    if (stats.total === 0) {
      this.app.lblRecoveryCodes.textContent = this.app.t('recoverySummaryEmpty');
      this.app.recoveryCodesList.hidden = true;
      return;
    }

    this.app.lblRecoveryCodes.textContent = this.app.tf('recoverySummary', { rem: stats.remaining, tot: stats.total });
    this.app.recoveryCodesList.hidden = false;

    this.modalRecoveryState.forEach((entry, idx) => {
      const isUsed = Boolean(entry.usedAt);
      const actionBtn = createEl('button', {
        type: 'button',
        className: 'copy-mini-btn',
        style: isUsed ? '' : 'color: var(--accent-emerald); font-weight: 600;',
        text: isUsed ? this.app.t('unmarkCodeBtn') : this.app.t('useCodeBtn')
      });

      actionBtn.addEventListener('click', async () => {
        if (isUsed) {
          this.modalRecoveryState[idx] = { ...entry, usedAt: null };
        } else {
          this.modalRecoveryState[idx] = { ...entry, usedAt: new Date().toISOString() };
          await this.app.clipboard.copyToClipboard(entry.code, true, this.app.t('recoveryUsedToast'));
        }
        this.renderModalRecoveryChips();
      });

      const chip = createEl('div', { className: `recovery-chip${isUsed ? ' is-used' : ''}` }, [
        createEl('span', { className: 'recovery-code-text', text: entry.code }),
        actionBtn
      ]);
      this.app.recoveryCodesList.appendChild(chip);
    });
  }

  updateSshRoleVisibility() {
    if (!this.app.sshRole) return;
    const role = this.app.sshRole.value;
    if (this.app.sshDeployAppsGroup) {
      this.app.sshDeployAppsGroup.style.display = role === 'deploy' ? 'flex' : 'none';
    }
    const isAgeOnly = role === 'age-vault' || role === 'age-offsite';
    if (this.app.sshKeyGroup) this.app.sshKeyGroup.style.display = isAgeOnly ? 'none' : 'block';
  }

  async updateSshLiveMeta() {
    if (!this.app.sshPublicKey || !this.app.sshLiveMeta || !window.InfraUtils) return;
    const raw = this.app.sshPublicKey.value.trim();
    this.app.sshLiveMeta.replaceChildren();
    if (!raw || this.app.itemTypeSelect.value !== 'ssh') {
      this.app.sshLiveMeta.hidden = true;
      this.app.sshLiveMeta.classList.remove('is-invalid');
      return;
    }

    try {
      const parsed = await window.InfraUtils.parseSshPublicKey(raw);
      if (this.app.sshPublicKey.value.trim() !== raw) return; // stale async check

      const copyFp = createEl('button', {
        type: 'button',
        className: 'copy-mini-btn',
        text: this.app.t('copyFpBtn')
      });
      copyFp.addEventListener('click', () => this.app.clipboard.copyToClipboard(parsed.fingerprint, false, this.app.t('sshFpCopied')));

      const actions = [copyFp];
      const role = this.app.sshRole ? this.app.sshRole.value : 'admin';
      if (role === 'admin' || role === 'deploy') {
        const copyAuth = createEl('button', {
          type: 'button',
          className: 'copy-mini-btn',
          style: 'color: var(--accent-secondary);',
          text: this.app.t('copyKadranAuthBtn')
        });
        copyAuth.addEventListener('click', async () => {
          try {
            const line = await window.InfraUtils.buildKadranAuthorizedKey(raw, {
              role,
              deployApps: this.app.sshDeployApps ? this.app.sshDeployApps.value : ''
            });
            await this.app.clipboard.copyToClipboard(line, false, this.app.t('kadranAuthKeyCopied'));
          } catch {
            this.app.showToast(this.app.t('sshInvalidDeployScope'), 'error');
          }
        });
        actions.push(copyAuth);
      }

      this.app.sshLiveMeta.classList.remove('is-invalid');
      this.app.sshLiveMeta.hidden = false;
      this.app.sshLiveMeta.append(
        createEl('span', { className: 'infra-fp-text', text: parsed.fingerprint }),
        createEl('div', { className: 'infra-live-actions' }, actions)
      );
    } catch {
      this.app.sshLiveMeta.classList.add('is-invalid');
      this.app.sshLiveMeta.hidden = false;
      this.app.sshLiveMeta.append(createEl('span', { text: this.app.t('sshInvalidPub') }));
    }
  }

  updateAgeLiveMeta(allowExtractFromSecret = false) {
    if (!this.app.ageLiveMeta || !window.InfraUtils) return;
    this.app.ageLiveMeta.replaceChildren();

    if (allowExtractFromSecret && this.app.ageSecretKey && this.app.ageSecretKey.value.includes('age1')) {
      const extracted = window.InfraUtils.parseAgeKeyText(this.app.ageSecretKey.value);
      if (extracted.secretKey) this.app.ageSecretKey.value = extracted.secretKey;
      if (extracted.publicKey && this.app.agePublicKey && !this.app.agePublicKey.value.trim()) {
        this.app.agePublicKey.value = extracted.publicKey;
      }
    }

    const pub = this.app.agePublicKey ? this.app.agePublicKey.value.trim() : '';
    const sec = this.app.ageSecretKey ? this.app.ageSecretKey.value.trim() : '';
    if ((!pub && !sec) || this.app.itemTypeSelect.value !== 'ssh') {
      this.app.ageLiveMeta.hidden = true;
      this.app.ageLiveMeta.classList.remove('is-invalid');
      return;
    }

    const pubOk = !pub || window.InfraUtils.validateAgePublicKey(pub);
    const secOk = !sec || window.InfraUtils.validateAgeSecretKey(sec);

    this.app.ageLiveMeta.hidden = false;
    if (!pubOk || !secOk) {
      this.app.ageLiveMeta.classList.add('is-invalid');
      this.app.ageLiveMeta.append(createEl('span', { text: this.app.t('ageInvalid') }));
      return;
    }

    this.app.ageLiveMeta.classList.remove('is-invalid');
    const msgKey = pub && sec ? 'ageValidBoth' : (sec ? 'ageValidSec' : 'ageValidPub');
    this.app.ageLiveMeta.append(createEl('span', { className: 'infra-fp-text', text: this.app.t(msgKey) }));
  }

  appendEnvEditorRow(key = '', value = '', focusKey = false) {
    if (!this.app.envRowsContainer) return;
    const keyInput = createEl('input', {
      type: 'text',
      placeholder: this.app.lang === 'tr' ? 'KEY (ör. PING_TOKEN)' : 'KEY (e.g. PING_TOKEN)',
      autocomplete: 'off',
      spellcheck: 'false'
    });
    keyInput.value = key;

    const valInput = createEl('input', {
      type: 'password',
      placeholder: 'VALUE',
      autocomplete: 'new-password',
      spellcheck: 'false'
    });
    valInput.value = value;

    const hexBtn = createEl('button', {
      type: 'button',
      className: 'copy-mini-btn',
      title: 'openssl rand -hex 32',
      style: 'color: var(--accent-secondary);',
      text: '32B'
    });
    hexBtn.addEventListener('click', () => {
      valInput.value = window.InfraUtils.generateHexToken(32);
      valInput.type = 'text';
      this.app.showToast(this.app.t('hexGenerated'), 'info');
    });

    const toggleBtn = createEl('button', {
      type: 'button',
      className: 'copy-mini-btn',
      text: this.app.t('showBtn')
    });
    toggleBtn.addEventListener('click', () => {
      const hidden = valInput.type === 'password';
      valInput.type = hidden ? 'text' : 'password';
      toggleBtn.textContent = hidden ? this.app.t('hideBtn') : this.app.t('showBtn');
    });

    const delBtn = createEl('button', {
      type: 'button',
      className: 'copy-mini-btn',
      style: 'color: var(--accent-rose);',
      text: '×'
    });

    const row = createEl('div', { className: 'env-row' }, [
      keyInput,
      valInput,
      createEl('div', { className: 'env-row-actions' }, [hexBtn, toggleBtn, delBtn])
    ]);
    delBtn.addEventListener('click', () => row.remove());

    this.app.envRowsContainer.appendChild(row);
    if (focusKey) keyInput.focus();
  }

  readEnvEditorRows() {
    if (!this.app.envRowsContainer || !window.InfraUtils) return [];
    const byKey = new Map();
    this.app.envRowsContainer.querySelectorAll('.env-row').forEach(row => {
      const inputs = row.querySelectorAll('input');
      const k = (inputs[0] ? inputs[0].value : '').trim();
      const v = inputs[1] ? inputs[1].value : '';
      if (k && window.InfraUtils.ENV_KEY_RE.test(k)) {
        byKey.set(k, v);
      }
    });
    return Array.from(byKey.entries(), ([key, value]) => ({ key, value }));
  }

  applyPastedDotEnv() {
    if (!this.app.envPasteTextarea || !window.InfraUtils) return;
    const parsed = window.InfraUtils.parseDotEnv(this.app.envPasteTextarea.value);
    if (parsed.length === 0) {
      this.app.showToast(this.app.t('envEmptyToast'), 'error');
      return;
    }

    // Merge with any non-empty rows already in the editor
    const existing = new Map(this.readEnvEditorRows().map(e => [e.key, e.value]));
    parsed.forEach(({ key, value }) => existing.set(key, value));

    this.app.envRowsContainer.replaceChildren();
    existing.forEach((value, key) => this.appendEnvEditorRow(key, value, false));

    this.app.envPasteTextarea.value = '';
    if (this.app.envPasteBox) this.app.envPasteBox.hidden = true;
    this.app.showToast(this.app.tf('envParsedToast', { n: parsed.length }), 'success');
  }

  renderPasswordHistory(history) {
    if (!this.app.passwordHistoryBox || !this.app.passwordHistoryList || !this.app.passwordHistorySummary) return;
    this.app.passwordHistoryList.replaceChildren();
    this.app.passwordHistoryBox.open = false;

    const entries = Array.isArray(history) ? history.filter(h => h && typeof h.password === 'string' && h.password) : [];
    if (entries.length === 0) {
      this.app.passwordHistoryBox.hidden = true;
      return;
    }

    this.app.passwordHistorySummary.textContent = this.app.tf('passwordHistory', { n: entries.length });
    this.app.passwordHistoryBox.hidden = false;

    entries.forEach(entry => {
      let revealed = false;
      const valSpan = createEl('span', { className: 'ph-mask', text: PASSWORD_MASK });
      const dateStr = entry.changedAt ? new Date(entry.changedAt).toLocaleString() : '';
      const dateSpan = createEl('span', { className: 'ph-date', text: dateStr });
      const toggleBtn = createEl('button', { type: 'button', className: 'copy-mini-btn', text: this.app.t('showBtn') });
      const copyBtn = createEl('button', { type: 'button', className: 'copy-mini-btn', text: this.app.t('copyBtn') });

      toggleBtn.addEventListener('click', () => {
        revealed = !revealed;
        valSpan.textContent = revealed ? entry.password : PASSWORD_MASK;
        toggleBtn.textContent = revealed ? this.app.t('hideBtn') : this.app.t('showBtn');
      });
      copyBtn.addEventListener('click', () => {
        this.app.clipboard.copyToClipboard(entry.password, true);
      });

      this.app.passwordHistoryList.appendChild(
        createEl('div', { className: 'password-history-row' }, [valSpan, dateSpan, toggleBtn, copyBtn])
      );
    });
  }

  handleModalTotpInput(allowAutofill = false) {
    if (!this.app.itemTotp || !this.app.modalTotpPreview) return;
    if (this.app.totp.modalTotpWidget) {
      this.app.totp.modalTotpWidget.isAlive = false;
      this.app.totp.modalTotpWidget = null;
    }
    this.app.modalTotpPreview.replaceChildren();

    const raw = this.app.itemTotp.value.trim();
    if (!raw || this.app.itemTypeSelect.value !== 'login') {
      this.app.modalTotpPreview.hidden = true;
      this.app.modalTotpPreview.classList.remove('is-invalid');
      this.app.totp.syncTotpTicker();
      return;
    }

    try {
      const parsed = window.TotpEngine.parseTotpInput(raw);
      if (allowAutofill && /^otpauth:\/\//i.test(raw)) {
        if (!this.app.itemTitle.value.trim() && parsed.issuer) {
          this.app.itemTitle.value = parsed.issuer;
        }
        if (!this.app.itemUsername.value.trim() && parsed.account) {
          this.app.itemUsername.value = parsed.account;
        }
      }

      const codeEl = createEl('span', { className: 'totp-code-val', text: TOTP_PLACEHOLDER });
      const metaText = `${parsed.algorithm} • ${parsed.digits}d • ${parsed.period}s`;
      const { wrap: ringWrap, progressCircle, secEl } = this.app.totp.createTotpRing();
      const copyBtn = createEl('button', {
        type: 'button',
        className: 'copy-mini-btn',
        text: this.app.t('copyBtn')
      });

      this.app.modalTotpPreview.classList.remove('is-invalid');
      this.app.modalTotpPreview.hidden = false;
      this.app.modalTotpPreview.append(
        createEl('div', { className: 'totp-live-left' }, [
          createEl('span', { className: 'totp-tag', text: '2FA' }),
          codeEl,
          createEl('span', { className: 'totp-preview-meta', text: metaText })
        ]),
        createEl('div', { className: 'totp-live-right' }, [ringWrap, copyBtn])
      );

      const widget = this.app.totp.registerTotpWidget({
        rawInput: raw,
        period: parsed.period,
        container: this.app.modalTotpPreview,
        codeEl,
        progressCircle,
        secEl,
        isModal: true
      });
      copyBtn.addEventListener('click', () => this.app.totp.copyTotpFromWidget(widget, copyBtn));
    } catch {
      this.app.modalTotpPreview.classList.add('is-invalid');
      this.app.modalTotpPreview.hidden = false;
      this.app.modalTotpPreview.append(createEl('span', { text: this.app.t('totpPreviewInvalid') }));
      this.app.totp.syncTotpTicker();
    }
  }

  // Clears every field (including secrets) and hides revealed password inputs again
  resetItemForm() {
    this.app.itemForm.reset();
    this.app.itemId.value = '';
    this.app.itemStrengthFill.style.width = '0%';
    if (this.app.totp.modalTotpWidget) {
      this.app.totp.modalTotpWidget.isAlive = false;
      this.app.totp.modalTotpWidget.currentCode = '';
      this.app.totp.modalTotpWidget = null;
    }
    if (this.app.modalTotpPreview) {
      this.app.modalTotpPreview.replaceChildren();
      this.app.modalTotpPreview.hidden = true;
      this.app.modalTotpPreview.classList.remove('is-invalid');
    }
    if (this.app.passwordHistoryList) this.app.passwordHistoryList.replaceChildren();
    if (this.app.passwordHistoryBox) {
      this.app.passwordHistoryBox.open = false;
      this.app.passwordHistoryBox.hidden = true;
    }
    this.modalRecoveryState = [];
    if (this.app.recoveryCodesList) {
      this.app.recoveryCodesList.replaceChildren();
      this.app.recoveryCodesList.hidden = true;
    }
    if (this.app.recoveryCodesBox) this.app.recoveryCodesBox.open = false;
    if (this.app.lblRecoveryCodes) this.app.lblRecoveryCodes.textContent = this.app.t('recoverySummaryEmpty');
    if (this.app.sshLiveMeta) {
      this.app.sshLiveMeta.replaceChildren();
      this.app.sshLiveMeta.hidden = true;
      this.app.sshLiveMeta.classList.remove('is-invalid');
    }
    if (this.app.ageLiveMeta) {
      this.app.ageLiveMeta.replaceChildren();
      this.app.ageLiveMeta.hidden = true;
      this.app.ageLiveMeta.classList.remove('is-invalid');
    }
    if (this.app.envRowsContainer) this.app.envRowsContainer.replaceChildren();
    if (this.app.envBridgeExposed) this.app.envBridgeExposed.checked = false;
    if (this.app.envPasteTextarea) this.app.envPasteTextarea.value = '';
    if (this.app.envPasteBox) this.app.envPasteBox.hidden = true;
    this.app.totp.syncTotpTicker();
    document.querySelectorAll('.toggle-password-visibility').forEach(btn => {
      const input = document.getElementById(btn.getAttribute('data-target'));
      if (input) input.type = 'password';
      btn.style.color = '';
    });
  }

  closeModal() {
    this.app.itemModal.classList.remove('active');
    this.resetItemForm();
  }

  updateModalFieldsByType() {
    const type = this.app.itemTypeSelect.value;
    this.app.fieldsLogin.style.display = type === 'login' ? 'block' : 'none';
    if (this.app.fieldsSsh) this.app.fieldsSsh.style.display = type === 'ssh' ? 'block' : 'none';
    if (this.app.fieldsEnv) this.app.fieldsEnv.style.display = type === 'env' ? 'block' : 'none';
    this.app.fieldsCard.style.display = type === 'card' ? 'block' : 'none';
    this.app.fieldsApi.style.display = type === 'api' ? 'block' : 'none';
    if (type === 'ssh') {
      this.updateSshRoleVisibility();
      this.updateSshLiveMeta();
      this.updateAgeLiveMeta(false);
    }
    if (type === 'env' && this.app.envRowsContainer && this.app.envRowsContainer.children.length === 0) {
      this.appendEnvEditorRow('', '', false);
    }
    this.handleModalTotpInput(false);
  }

  async handleSaveItem() {
    const id = this.app.itemId.value;
    const type = this.app.itemTypeSelect.value;
    const title = this.app.itemTitle.value.trim();

    if (!title) {
      this.app.showToast(this.app.t('titleRequired'), 'error');
      return;
    }

    const rawTotp = type === 'login' && this.app.itemTotp ? this.app.itemTotp.value.trim() : '';
    if (rawTotp && (!window.TotpEngine || !window.TotpEngine.isValidTotpInput(rawTotp))) {
      this.app.showToast(this.app.t('invalidTotp'), 'error');
      if (this.app.itemTotp) this.app.itemTotp.focus();
      return;
    }

    // Validate SSH & age inputs when saving an infra record
    let sshFingerprint = '';
    const sshRole = type === 'ssh' && this.app.sshRole ? this.app.sshRole.value : '';
    const sshDeployApps = type === 'ssh' && sshRole === 'deploy' && this.app.sshDeployApps ? this.app.sshDeployApps.value.trim() : '';
    const sshPublicKey = type === 'ssh' && this.app.sshPublicKey ? this.app.sshPublicKey.value.trim() : '';
    const agePublicKey = type === 'ssh' && this.app.agePublicKey ? this.app.agePublicKey.value.trim() : '';
    const ageSecretKey = type === 'ssh' && this.app.ageSecretKey ? this.app.ageSecretKey.value.trim() : '';

    if (type === 'ssh' && window.InfraUtils) {
      if (sshRole === 'deploy') {
        try {
          window.InfraUtils.parseDeployApps(sshDeployApps);
        } catch {
          this.app.showToast(this.app.t('sshInvalidDeployScope'), 'error');
          if (this.app.sshDeployApps) this.app.sshDeployApps.focus();
          return;
        }
      }
      if (sshPublicKey && sshRole !== 'age-vault' && sshRole !== 'age-offsite') {
        try {
          const parsedSsh = await window.InfraUtils.parseSshPublicKey(sshPublicKey);
          sshFingerprint = parsedSsh.fingerprint;
        } catch {
          this.app.showToast(this.app.t('sshInvalidPub'), 'error');
          if (this.app.sshPublicKey) this.app.sshPublicKey.focus();
          return;
        }
      }
      if ((agePublicKey && !window.InfraUtils.validateAgePublicKey(agePublicKey))
        || (ageSecretKey && !window.InfraUtils.validateAgeSecretKey(ageSecretKey))) {
        this.app.showToast(this.app.t('ageInvalid'), 'error');
        return;
      }
    }

    // If user left unapplied text inside the .env paste textarea, parse & include it automatically
    if (type === 'env' && this.app.envPasteTextarea && this.app.envPasteTextarea.value.trim()) {
      this.applyPastedDotEnv();
    }

    const recoveryCodes = type === 'login' && window.InfraUtils
      ? window.InfraUtils.parseRecoveryCodes(
        this.app.itemRecoveryInput ? this.app.itemRecoveryInput.value : '',
        this.modalRecoveryState
      )
      : [];

    const now = new Date().toISOString();
    const existing = id ? this.app.vaultItems.find(i => i.id === id) : null;
    const nextPassword = this.app.itemPassword.value;
    const passwordHistory = VaultUtils.nextPasswordHistory(existing, nextPassword, now);
    const reusedHistorical = Boolean(
      existing
      && nextPassword
      && existing.password !== nextPassword
      && Array.isArray(existing.passwordHistory)
      && existing.passwordHistory.some(h => h && h.password === nextPassword)
    );

    const itemObj = {
      id: existing ? existing.id : crypto.randomUUID(),
      type: type,
      title: title,
      url: this.app.itemUrl.value.trim(),
      username: this.app.itemUsername.value.trim(),
      password: nextPassword,
      passwordHistory,
      totp: rawTotp,
      recoveryCodes,
      sshRole,
      sshHost: type === 'ssh' && this.app.sshHost ? this.app.sshHost.value.trim() : '',
      sshDeployApps,
      sshPublicKey: sshRole === 'age-vault' || sshRole === 'age-offsite' ? '' : sshPublicKey,
      sshPrivateKey: type === 'ssh' && this.app.sshPrivateKey ? this.app.sshPrivateKey.value.trim() : '',
      sshPassphrase: type === 'ssh' && this.app.sshPassphrase ? this.app.sshPassphrase.value : '',
      sshFingerprint,
      agePublicKey,
      ageSecretKey,
      kadranApp: type === 'env' && this.app.kadranApp ? this.app.kadranApp.value.trim() : '',
      kadranServer: type === 'env' && this.app.kadranServer ? this.app.kadranServer.value.trim() : '',
      envVars: type === 'env' ? this.readEnvEditorRows() : [],
      bridgeExposed: type === 'env' && Boolean(this.app.envBridgeExposed && this.app.envBridgeExposed.checked),
      cardHolder: this.app.cardHolder.value.trim(),
      cardNumber: this.app.cardNumber.value.trim(),
      cardExpiry: this.app.cardExpiry.value.trim(),
      cardCvv: this.app.cardCvv.value.trim(),
      apiKey: this.app.apiKeyVal.value.trim(),
      apiSecret: this.app.apiSecretVal.value.trim(),
      tags: VaultUtils.parseTags(this.app.itemTags ? this.app.itemTags.value : ''),
      notes: this.app.itemNotes.value.trim(),
      isFavorite: this.app.itemIsFavorite.checked,
      createdAt: existing ? (existing.createdAt || now) : now,
      updatedAt: now
    };

    const nextItems = existing
      ? this.app.vaultItems.map(i => (i.id === existing.id ? itemObj : i))
      : [itemObj, ...this.app.vaultItems];

    this.closeModal();
    const saved = await this.app.commitItems(nextItems);
    if (saved) {
      this.app.showToast(this.app.t('itemSaved'), 'success');
      if (reusedHistorical) this.app.showToast(this.app.t('reusedOldPassword'), 'info');
    }
  }
}
