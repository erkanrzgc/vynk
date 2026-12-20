import { PALETTE_ITEM_LIMIT, PALETTE_RECENT_LIMIT, createEl, createIcon, ICONS } from './dom.js';

export class CommandPalette {
  paletteEntries = [];
  paletteIndex = 0;
  paletteReturnFocus = null;

  constructor(app) {
    this.app = app;
  }

  // ==========================================================================
  // Spotlight Command Palette (Ctrl + K)
  // ==========================================================================
  isPaletteOpen() {
    return Boolean(this.app.commandPalette && !this.app.commandPalette.hidden);
  }

  togglePalette() {
    if (this.isPaletteOpen()) this.closePalette();
    else this.openPalette();
  }

  openPalette() {
    if (!this.app.vaultKey || !this.app.commandPalette) return;
    this.paletteReturnFocus = document.activeElement;
    this.app.commandPalette.hidden = false;
    this.app.paletteInput.value = '';
    this.paletteIndex = 0;
    this.renderPalette();
    setTimeout(() => this.app.paletteInput.focus(), 20);
  }

  closePalette() {
    if (!this.app.commandPalette || this.app.commandPalette.hidden) return;
    this.app.commandPalette.hidden = true;
    this.app.paletteInput.value = '';
    this.app.paletteResults.replaceChildren();
    this.app.paletteFooter.replaceChildren();
    this.paletteEntries = [];
    this.paletteIndex = 0;
    if (this.paletteReturnFocus && typeof this.paletteReturnFocus.focus === 'function') {
      try { this.paletteReturnFocus.focus(); } catch { /* ignore detached node */ }
    }
    this.paletteReturnFocus = null;
  }

  getPaletteCommands() {
    return [
      {
        id: 'new-item',
        title: this.app.t('cmdNewItem'),
        kbd: 'Ctrl N',
        icon: ICONS.plus,
        keywords: 'new add yeni ekle kayit parola',
        run: () => this.app.editor.openAddModal()
      },
      {
        id: 'gen-copy',
        title: this.app.t('cmdGenCopy'),
        icon: ICONS.dice,
        keywords: 'generate random password uret rastgele kopyala',
        run: () => this.app.clipboard.copyToClipboard(VaultUtils.generatePassword(), true)
      },
      {
        id: 'hex-copy',
        title: this.app.t('cmdHexCopy'),
        icon: ICONS.api,
        keywords: 'hex token openssl rand 32 ping_token secret kadran nabiz',
        run: () => this.app.clipboard.copyToClipboard(window.InfraUtils.generateHexToken(32), true)
      },
      {
        id: 'ssh-view',
        title: this.app.t('cmdSshView'),
        icon: ICONS.ssh,
        keywords: 'ssh age ed25519 vault.key kadran-connect authorized_keys fingerprint sha256',
        run: () => this.app.activateSidebarTarget({ category: 'ssh' })
      },
      {
        id: 'env-view',
        title: this.app.t('cmdEnvView'),
        icon: ICONS.env,
        keywords: 'env dotenv ortam kadran app notify.conf',
        run: () => this.app.activateSidebarTarget({ category: 'env' })
      },
      {
        id: 'totp-view',
        title: this.app.t('cmdTotp'),
        icon: ICONS.clock,
        keywords: '2fa totp otp authenticator kod',
        run: () => this.app.activateSidebarTarget({ category: 'totp' })
      },
      {
        id: 'favorites-view',
        title: this.app.t('cmdFavorites'),
        icon: ICONS.star,
        keywords: 'favorites starred favoriler yildiz',
        run: () => this.app.activateSidebarTarget({ category: 'favorite' })
      },
      {
        id: 'all-view',
        title: this.app.t('cmdAll'),
        icon: ICONS.folder,
        keywords: 'all items tum ogeler kasa',
        run: () => this.app.activateSidebarTarget({ category: 'all' })
      },
      {
        id: 'audit-view',
        title: this.app.t('cmdAudit'),
        icon: ICONS.shield,
        keywords: 'audit security watchtower denetim guvenlik zayif',
        run: () => this.app.activateSidebarTarget({ view: 'audit' })
      },
      {
        id: 'generator-view',
        title: this.app.t('cmdGenerator'),
        icon: ICONS.dice,
        keywords: 'generator passphrase parola uretici kelime',
        run: () => this.app.activateSidebarTarget({ view: 'generator' })
      },
      {
        id: 'time-machine',
        title: this.app.t('cmdTimeMachine'),
        icon: ICONS.history,
        keywords: 'time machine snapshot rollback zaman makinesi gecmis surum',
        run: () => {
          this.app.activateSidebarTarget({ view: 'settings', section: 'backups' });
          setTimeout(() => {
            if (this.app.timeMachineList) this.app.timeMachineList.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 80);
        }
      },
      {
        id: 'trash-view',
        title: this.app.t('cmdTrash'),
        icon: ICONS.trash,
        keywords: 'trash deleted cop kutusu silinen',
        run: () => this.app.activateSidebarTarget({ category: 'trash' })
      },
      {
        id: 'export-backup',
        title: this.app.t('cmdBackup'),
        icon: ICONS.download,
        keywords: 'backup export download yedek indir disa aktar',
        run: () => this.app.settings.exportEncryptedBackup()
      },
      {
        id: 'settings-view',
        title: this.app.t('cmdSettings'),
        icon: ICONS.gear,
        keywords: 'settings preferences ayarlar',
        run: () => this.app.activateSidebarTarget({ view: 'settings' })
      },
      {
        id: 'toggle-theme',
        title: this.app.t('cmdTheme'),
        icon: ICONS.moon,
        keywords: 'theme dark light tema koyu acik',
        run: () => this.app.applyTheme(this.app.theme === 'dark' ? 'light' : 'dark')
      },
      {
        id: 'toggle-lang',
        title: this.app.t('cmdLang'),
        icon: ICONS.globe,
        keywords: 'language tr en dil turkce english',
        run: () => this.app.btnToggleLang.click()
      },
      {
        id: 'lock-vault',
        title: this.app.t('cmdLock'),
        kbd: 'Ctrl L',
        icon: ICONS.lock,
        keywords: 'lock kilitle cikis',
        run: () => this.app.lockVault()
      }
    ];
  }

  buildPaletteEntries(rawQuery) {
    const query = (rawQuery || '').trim();
    const active = this.app.activeItems();
    const commands = this.getPaletteCommands();

    if (!query) {
      const recentItems = [...active]
        .sort((a, b) => Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite))
          || Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || ''))
        .slice(0, PALETTE_RECENT_LIMIT)
        .map(item => ({ kind: 'item', section: this.app.t('paletteRecent'), item }));

      const cmdEntries = commands.map(cmd => ({ kind: 'command', section: this.app.t('paletteCommands'), command: cmd }));
      return [...recentItems, ...cmdEntries];
    }

    const matchedItems = VaultUtils.rankItems(active, query, PALETTE_ITEM_LIMIT)
      .map(item => ({ kind: 'item', section: this.app.t('paletteItems'), item }));

    const matchedCommands = commands
      .map(cmd => ({
        cmd,
        score: Math.max(VaultUtils.fuzzyScore(query, cmd.title), VaultUtils.fuzzyScore(query, cmd.keywords) * 0.75)
      }))
      .filter(entry => entry.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map(({ cmd }) => ({ kind: 'command', section: this.app.t('paletteCommands'), command: cmd }));

    return [...matchedItems, ...matchedCommands];
  }

  createPaletteRowIcon(entry) {
    const box = createEl('div', { className: 'palette-row-icon' });
    if (entry.kind === 'command') {
      box.append(createIcon(entry.command.icon));
      return box;
    }
    const item = entry.item;
    const initial = item.type === 'login' && item.title ? item.title.trim().charAt(0).toLocaleUpperCase('tr') : '';
    if (initial) box.textContent = initial;
    else box.append(createIcon(ICONS[item.type === 'login' ? 'key' : item.type] || ICONS.key));
    return box;
  }

  renderPalette() {
    if (!this.isPaletteOpen()) return;
    this.paletteEntries = this.buildPaletteEntries(this.app.paletteInput.value);
    if (this.paletteIndex >= this.paletteEntries.length) {
      this.paletteIndex = Math.max(0, this.paletteEntries.length - 1);
    }

    this.app.paletteResults.replaceChildren();
    if (this.paletteEntries.length === 0) {
      this.app.paletteResults.appendChild(createEl('div', { className: 'palette-empty', text: this.app.t('paletteNoResults') }));
      this.renderPaletteFooter();
      return;
    }

    let lastSection = '';
    this.paletteEntries.forEach((entry, idx) => {
      if (entry.section !== lastSection) {
        lastSection = entry.section;
        this.app.paletteResults.appendChild(createEl('div', { className: 'palette-section', text: lastSection }));
      }

      const metaNodes = [];
      if (entry.kind === 'command' && entry.command.kbd) {
        metaNodes.push(createEl('kbd', { className: 'palette-kbd', text: entry.command.kbd }));
      } else if (entry.kind === 'item') {
        if (this.app.totp.hasValidTotp(entry.item)) {
          metaNodes.push(createEl('span', { className: 'badge badge-purple', text: '2FA' }));
        }
        if (Array.isArray(entry.item.tags) && entry.item.tags[0]) {
          metaNodes.push(createEl('span', { className: 'card-tag-chip', text: `#${entry.item.tags[0]}` }));
        }
      }

      const subtitle = entry.kind === 'item' ? this.app.list.itemSubtitle(entry.item) : '';

      const row = createEl('div', {
        className: `palette-row${idx === this.paletteIndex ? ' selected' : ''}`,
        role: 'option',
        'aria-selected': idx === this.paletteIndex ? 'true' : 'false'
      }, [
        this.createPaletteRowIcon(entry),
        createEl('div', { className: 'palette-row-text' }, [
          createEl('span', { className: 'palette-row-title', text: entry.kind === 'item' ? entry.item.title : entry.command.title }),
          subtitle ? createEl('span', { className: 'palette-row-sub', text: subtitle }) : null
        ]),
        metaNodes.length > 0 ? createEl('div', { className: 'palette-row-meta' }, metaNodes) : null
      ]);

      row.addEventListener('mouseenter', () => {
        if (this.paletteIndex !== idx) {
          this.paletteIndex = idx;
          this.updatePaletteSelection(false);
        }
      });
      row.addEventListener('click', () => {
        this.paletteIndex = idx;
        this.runPaletteEntry(entry);
      });
      this.app.paletteResults.appendChild(row);
    });

    this.renderPaletteFooter();
  }

  updatePaletteSelection(scrollIntoView = true) {
    const rows = this.app.paletteResults.querySelectorAll('.palette-row');
    rows.forEach((row, idx) => {
      const selected = idx === this.paletteIndex;
      row.classList.toggle('selected', selected);
      row.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (selected && scrollIntoView) row.scrollIntoView({ block: 'nearest' });
    });
    this.renderPaletteFooter();
  }

  createPaletteHint(kbdText, descText) {
    return createEl('span', { className: 'palette-hint' }, [
      createEl('kbd', { text: kbdText }),
      createEl('span', { text: descText })
    ]);
  }

  primaryHintForItem(item) {
    if (item.type === 'login' && item.password) return this.app.t('hintCopyPass');
    if (item.type === 'login' && this.app.totp.hasValidTotp(item)) return this.app.t('hintCopyTotp');
    if (item.type === 'ssh' && item.sshFingerprint) return this.app.t('hintCopyFp');
    if (item.type === 'ssh' && item.ageSecretKey) return this.app.t('hintCopyAge');
    if (item.type === 'env' && Array.isArray(item.envVars) && item.envVars.length > 0) return this.app.t('hintCopyEnv');
    if (item.type === 'card' && item.cardNumber) return this.app.t('hintCopyCard');
    if (item.type === 'api' && item.apiSecret) return this.app.t('hintCopySecret');
    if (item.type === 'api' && item.apiKey) return this.app.t('hintCopyKey');
    return this.app.t('hintOpen');
  }

  renderPaletteFooter() {
    if (!this.app.paletteFooter) return;
    this.app.paletteFooter.replaceChildren();

    const hints = [this.createPaletteHint('↑↓', this.app.t('hintNavigate'))];
    const current = this.paletteEntries[this.paletteIndex];
    if (current) {
      if (current.kind === 'command') {
        hints.push(this.createPaletteHint('↵', this.app.t('hintRun')));
      } else {
        const item = current.item;
        hints.push(this.createPaletteHint('↵', this.primaryHintForItem(item)));
        if (item.username) hints.push(this.createPaletteHint('Alt+U', this.app.t('hintCopyUser')));
        if (this.app.totp.hasValidTotp(item)) hints.push(this.createPaletteHint('Alt+T', this.app.t('hintCopyTotp')));
        if (item.type === 'ssh' && item.sshPublicKey && (item.sshRole === 'admin' || item.sshRole === 'deploy')) {
          hints.push(this.createPaletteHint('Alt+A', this.app.t('hintCopyAuthKey')));
        }
        hints.push(this.createPaletteHint('Alt+E', this.app.t('hintEdit')));
      }
    }
    hints.push(this.createPaletteHint('Esc', this.app.t('hintClose')));
    hints.forEach(h => this.app.paletteFooter.appendChild(h));
  }

  async handlePaletteKeydown(e) {
    const count = this.paletteEntries.length;
    if (e.key === 'ArrowDown' && count > 0) {
      e.preventDefault();
      this.paletteIndex = (this.paletteIndex + 1) % count;
      this.updatePaletteSelection(true);
      return;
    }
    if (e.key === 'ArrowUp' && count > 0) {
      e.preventDefault();
      this.paletteIndex = (this.paletteIndex - 1 + count) % count;
      this.updatePaletteSelection(true);
      return;
    }
    const current = this.paletteEntries[this.paletteIndex];
    if (!current) return;

    if (e.key === 'Enter') {
      e.preventDefault();
      await this.runPaletteEntry(current);
      return;
    }

    if (current.kind === 'item' && e.altKey) {
      const k = e.key.toLowerCase();
      const item = current.item;
      if (k === 'u' && item.username) {
        e.preventDefault();
        this.closePalette();
        await this.app.clipboard.copyToClipboard(item.username, false);
      } else if (k === 't' && this.app.totp.hasValidTotp(item)) {
        e.preventDefault();
        this.closePalette();
        const res = await window.TotpEngine.generateTotp(item.totp);
        await this.app.clipboard.copyToClipboard(res.code, true, this.app.t('totpCopied'));
      } else if (k === 'a' && item.type === 'ssh' && item.sshPublicKey && (item.sshRole === 'admin' || item.sshRole === 'deploy')) {
        e.preventDefault();
        this.closePalette();
        try {
          const authLine = await window.InfraUtils.buildKadranAuthorizedKey(item.sshPublicKey, {
            role: item.sshRole,
            deployApps: item.sshDeployApps || ''
          });
          await this.app.clipboard.copyToClipboard(authLine, false, this.app.t('kadranAuthKeyCopied'));
        } catch {
          this.app.showToast(this.app.t('sshInvalidDeployScope'), 'error');
        }
      } else if (k === 'e') {
        e.preventDefault();
        this.closePalette();
        this.app.editor.openEditModal(item);
      }
    }
  }

  async runPaletteEntry(entry) {
    this.closePalette();
    if (entry.kind === 'command') {
      entry.command.run();
      return;
    }
    await this.runPaletteItemPrimary(entry.item);
  }

  async runPaletteItemPrimary(item) {
    if (item.type === 'login') {
      if (item.password) {
        await this.app.clipboard.copyToClipboard(item.password, true);
        return;
      }
      if (this.app.totp.hasValidTotp(item)) {
        const res = await window.TotpEngine.generateTotp(item.totp);
        await this.app.clipboard.copyToClipboard(res.code, true, this.app.t('totpCopied'));
        return;
      }
    } else if (item.type === 'ssh') {
      if (item.sshFingerprint) {
        await this.app.clipboard.copyToClipboard(item.sshFingerprint, false, this.app.t('sshFpCopied'));
        return;
      }
      if (item.ageSecretKey) {
        await this.app.clipboard.copyToClipboard(item.ageSecretKey, true);
        return;
      }
    } else if (item.type === 'env') {
      if (Array.isArray(item.envVars) && item.envVars.length > 0) {
        await this.app.clipboard.copyToClipboard(window.InfraUtils.serializeDotEnv(item.envVars), true, this.app.t('envCopied'));
        return;
      }
    } else if (item.type === 'card' && item.cardNumber) {
      const digits = item.cardNumber.replace(/\D/g, '');
      if (digits) {
        await this.app.clipboard.copyToClipboard(digits, true);
        return;
      }
    } else if (item.type === 'api') {
      if (item.apiSecret) {
        await this.app.clipboard.copyToClipboard(item.apiSecret, true);
        return;
      }
      if (item.apiKey) {
        await this.app.clipboard.copyToClipboard(item.apiKey, true);
        return;
      }
    }
    this.app.editor.openEditModal(item);
  }
}
