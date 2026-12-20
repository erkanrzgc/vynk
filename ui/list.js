import { PASSWORD_MASK, TOTP_PLACEHOLDER, DAY_MS, createEl, createIcon, ICONS } from './dom.js';

export class VaultList {
  constructor(app) {
    this.app = app;
  }

  updateCounts() {
    const active = this.app.activeItems();
    const trashed = this.app.trashedItems();
    const logins = active.filter(i => i.type === 'login').length;
    const totps = active.filter(i => this.app.totp.hasValidTotp(i)).length;
    const sshs = active.filter(i => i.type === 'ssh').length;
    const envs = active.filter(i => i.type === 'env').length;
    const cards = active.filter(i => i.type === 'card').length;
    const notes = active.filter(i => i.type === 'note').length;
    const apis = active.filter(i => i.type === 'api').length;
    const favorites = active.filter(i => i.isFavorite).length;

    this.app.countAll.textContent = active.length;
    this.app.countLogins.textContent = logins;
    if (this.app.countTotp) this.app.countTotp.textContent = totps;
    if (this.app.countSsh) this.app.countSsh.textContent = sshs;
    if (this.app.countEnv) this.app.countEnv.textContent = envs;
    this.app.countCards.textContent = cards;
    this.app.countNotes.textContent = notes;
    this.app.countApis.textContent = apis;
    this.app.countFavorites.textContent = favorites;
    if (this.app.countTrash) this.app.countTrash.textContent = trashed.length;
  }

  matchesCategoryOnly(item) {
    if (this.app.currentCategory === 'trash') return VaultUtils.isTrashed(item);
    if (VaultUtils.isTrashed(item)) return false;
    if (this.app.currentCategory === 'favorite') return Boolean(item.isFavorite);
    if (this.app.currentCategory === 'totp') return this.app.totp.hasValidTotp(item);
    if (this.app.currentCategory !== 'all') return item.type === this.app.currentCategory;
    return true;
  }

  matchesFilters(item) {
    if (!this.matchesCategoryOnly(item)) return false;

    if (this.app.currentCategory !== 'trash' && this.app.selectedTag) {
      if (!Array.isArray(item.tags) || !item.tags.includes(this.app.selectedTag)) return false;
    }

    if (!this.app.searchQuery) return true;
    const query = VaultUtils.foldText(this.app.searchQuery);
    const cleanTagQuery = query.replace(/^#+/, '');
    const textHit = [
      item.title, item.username, item.url, item.notes, item.cardHolder,
      item.sshHost, item.sshFingerprint, item.sshDeployApps, item.agePublicKey,
      item.kadranApp, item.kadranServer
    ].some(value => typeof value === 'string' && VaultUtils.foldText(value).includes(query));
    if (textHit) return true;
    const envHit = Array.isArray(item.envVars)
      && item.envVars.some(e => e && typeof e.key === 'string' && VaultUtils.foldText(e.key).includes(query));
    if (envHit) return true;
    return Boolean(cleanTagQuery) && Array.isArray(item.tags)
      && item.tags.some(tag => VaultUtils.foldText(tag).includes(cleanTagQuery));
  }

  renderTagFilterBar() {
    const isTrash = this.app.currentCategory === 'trash';
    if (this.app.btnEmptyTrash) {
      this.app.btnEmptyTrash.hidden = !(isTrash && this.app.trashedItems().length > 0);
    }
    if (!this.app.tagPillsContainer) return;
    this.app.tagPillsContainer.replaceChildren();
    if (isTrash) return;

    const tagCounts = new Map();
    this.app.vaultItems
      .filter(item => this.matchesCategoryOnly(item))
      .forEach(item => {
        if (!Array.isArray(item.tags)) return;
        item.tags.forEach(tag => tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1));
      });

    if (this.app.selectedTag && !tagCounts.has(this.app.selectedTag)) {
      this.app.selectedTag = '';
    }
    if (tagCounts.size === 0) return;

    const allPill = createEl('button', {
      type: 'button',
      className: `tag-pill${!this.app.selectedTag ? ' active' : ''}`,
      text: this.app.t('allTags')
    });
    allPill.addEventListener('click', () => {
      this.app.selectedTag = '';
      this.renderItems();
    });
    this.app.tagPillsContainer.appendChild(allPill);

    [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'))
      .forEach(([tag, count]) => {
        const pill = createEl('button', {
          type: 'button',
          className: `tag-pill${this.app.selectedTag === tag ? ' active' : ''}`,
          text: `#${tag} (${count})`
        });
        pill.addEventListener('click', () => {
          this.app.selectedTag = this.app.selectedTag === tag ? '' : tag;
          this.renderItems();
        });
        this.app.tagPillsContainer.appendChild(pill);
      });
  }

  renderItems() {
    this.updateCounts();
    this.app.totp.disposeCardTotpWidgets();
    this.renderTagFilterBar();
    this.app.itemsGrid.replaceChildren();

    const filtered = this.app.vaultItems.filter(item => this.matchesFilters(item));

    const isTr = this.app.lang === 'tr';
    const titlesMap = {
      all: { t: this.app.t('all'), d: isTr ? 'Kasada kayıtlı tüm hesaplarınız ve gizli verileriniz' : 'All accounts and encrypted secrets stored in your vault' },
      login: { t: this.app.t('logins'), d: isTr ? 'Web sitesi, e-posta ve uygulama giriş bilgileriniz' : 'Website, email and application login credentials' },
      totp: { t: this.app.t('totpNav'), d: this.app.t('totpDesc') },
      ssh: { t: this.app.t('sshNav'), d: this.app.t('sshDesc') },
      env: { t: this.app.t('envNav'), d: this.app.t('envDesc') },
      card: { t: this.app.t('cards'), d: isTr ? 'Kredi kartları ve banka kartı bilgileriniz' : 'Credit and debit card details' },
      note: { t: this.app.t('notes'), d: isTr ? 'Önemli şifreli metinler ve kurtarma anahtarlarınız' : 'Encrypted notes and recovery phrases' },
      api: { t: this.app.t('apis'), d: isTr ? 'Geliştirici API tokenları, sunucu anahtarları ve sırları' : 'Developer API tokens, server keys and secrets' },
      favorite: { t: this.app.t('favorites'), d: isTr ? 'Hızlı erişim için yıldızladığınız önemli öğeler' : 'Starred items for quick access' },
      trash: { t: this.app.t('trash'), d: this.app.t('trashDesc') }
    };
    const info = titlesMap[this.app.currentCategory] || titlesMap.all;
    this.app.viewCategoryTitle.textContent = info.t;
    this.app.viewCategoryDesc.textContent = info.d;

    if (filtered.length === 0) {
      this.app.totp.syncTotpTicker();
      this.app.itemsGrid.append(this.createEmptyState());
      return;
    }

    filtered.forEach(item => {
      this.app.itemsGrid.appendChild(this.createItemCard(item));
    });
    this.app.totp.syncTotpTicker();
  }

  createEmptyState() {
    const isTrash = this.app.currentCategory === 'trash';
    const icon = createIcon(isTrash
      ? '<svg class="empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>'
      : '<svg class="empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>'
    );
    return createEl('div', { className: 'empty-state' }, [
      icon,
      createEl('h3', { text: isTrash ? this.app.t('trashEmpty') : this.app.t('emptyVault'), style: 'font-size: 1.15rem; font-weight: 600; margin-bottom: 6px;' }),
      createEl('p', { text: isTrash ? this.app.t('trashEmptySub') : this.app.t('emptyVaultSub'), style: 'font-size: 0.88rem; color: var(--text-dim);' })
    ]);
  }

  createAvatar(item) {
    const avatar = createEl('div', { className: 'item-avatar' });
    const initial = item.type === 'login' && item.title ? item.title.trim().charAt(0).toLocaleUpperCase('tr') : '';
    if (initial) {
      avatar.textContent = initial;
    } else {
      avatar.append(createIcon(ICONS[item.type === 'login' ? 'key' : item.type] || ICONS.key));
    }
    return avatar;
  }

  // One preview line; copy values live only in the click handler closure, never in the DOM
  createPreviewRow(label, value, copyValue = '', isSensitive = false) {
    const row = createEl('div', { className: 'preview-row' }, [
      createEl('span', { className: 'preview-label', text: label }),
      createEl('span', { className: 'preview-val', text: value })
    ]);
    if (copyValue) {
      const labelTxt = this.app.t('copyBtn');
      const btn = createEl('button', { type: 'button', className: 'copy-mini-btn', title: labelTxt, text: labelTxt });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.app.clipboard.copyToClipboard(copyValue, isSensitive);
      });
      row.append(btn);
    }
    return row;
  }

  createTotpPreviewRow(item) {
    const parsed = window.TotpEngine.parseTotpInput(item.totp);
    const codeEl = createEl('span', { className: 'totp-code-val', text: TOTP_PLACEHOLDER });
    const { wrap: ringWrap, progressCircle, secEl } = this.app.totp.createTotpRing();
    const copyBtn = createEl('button', {
      type: 'button',
      className: 'copy-mini-btn',
      title: this.app.t('copyBtn'),
      text: this.app.t('copyBtn')
    });

    const row = createEl('div', { className: 'totp-live-row', title: this.app.t('copyBtn') }, [
      createEl('div', { className: 'totp-live-left' }, [
        createEl('span', { className: 'totp-tag', text: '2FA' }),
        codeEl
      ]),
      createEl('div', { className: 'totp-live-right' }, [
        ringWrap,
        copyBtn
      ])
    ]);

    const widget = this.app.totp.registerTotpWidget({
      rawInput: item.totp,
      period: parsed.period,
      container: row,
      codeEl,
      progressCircle,
      secEl,
      isModal: false
    });

    const handleCopy = (e) => {
      e.stopPropagation();
      this.app.totp.copyTotpFromWidget(widget, copyBtn);
    };
    row.addEventListener('click', handleCopy);
    copyBtn.addEventListener('click', handleCopy);

    return row;
  }

  createFieldsPreview(item) {
    const isTr = this.app.lang === 'tr';
    const trashed = VaultUtils.isTrashed(item);
    if (item.type === 'login') {
      const rows = [
        this.createPreviewRow(isTr ? 'Kullanıcı:' : 'User:', item.username || '-', trashed ? '' : item.username, false),
        this.createPreviewRow(isTr ? 'Parola:' : 'Pass:', PASSWORD_MASK, trashed ? '' : item.password, true)
      ];
      if (!trashed && this.app.totp.hasValidTotp(item)) {
        rows.push(this.createTotpPreviewRow(item));
      }
      return rows;
    }
    if (item.type === 'card') {
      // Only the last 4 digits are shown, whatever the stored format (imports may lack spaces)
      const cardDigits = (item.cardNumber || '').replace(/\D/g, '');
      const maskedCard = `•••• •••• •••• ${cardDigits ? cardDigits.slice(-4) : '••••'}`;
      return [
        this.createPreviewRow(isTr ? 'Kart No:' : 'Card:', maskedCard, cardDigits, true),
        this.createPreviewRow(isTr ? 'SKT / CVV:' : 'EXP / CVV:', `${item.cardExpiry || '--/--'} | •••`)
      ];
    }
    if (item.type === 'note') {
      const notes = item.notes || '';
      const excerpt = notes ? notes.substring(0, 60) + (notes.length > 60 ? '...' : '') : '...';
      return [createEl('div', {
        text: excerpt,
        style: 'font-size: 0.82rem; color: var(--text-muted); font-style: italic; overflow: hidden; max-height: 42px;'
      })];
    }
    if (item.type === 'api') {
      return [
        this.createPreviewRow('Key:', item.apiKey ? item.apiKey.substring(0, 14) + '...' : '-', trashed ? '' : item.apiKey, true),
        this.createPreviewRow('Secret:', PASSWORD_MASK, trashed ? '' : item.apiSecret, true)
      ];
    }
    if (item.type === 'ssh') {
      const rows = [];
      if (item.sshFingerprint) {
        const shortFp = item.sshFingerprint.length > 26 ? item.sshFingerprint.slice(0, 26) + '…' : item.sshFingerprint;
        rows.push(this.createPreviewRow('FP:', shortFp, trashed ? '' : item.sshFingerprint, false));
      } else if (item.sshPublicKey) {
        rows.push(this.createPreviewRow('Pub:', item.sshPublicKey.slice(0, 22) + '…', trashed ? '' : item.sshPublicKey, false));
      }
      if (item.sshPrivateKey) {
        rows.push(this.createPreviewRow('Priv:', PASSWORD_MASK, trashed ? '' : item.sshPrivateKey, true));
      }
      if (item.agePublicKey) {
        const shortAge = item.agePublicKey.slice(0, 18) + '…' + item.agePublicKey.slice(-6);
        rows.push(this.createPreviewRow('age pub:', shortAge, trashed ? '' : item.agePublicKey, false));
      }
      if (item.ageSecretKey) {
        rows.push(this.createPreviewRow('age key:', PASSWORD_MASK, trashed ? '' : item.ageSecretKey, true));
      }
      if (!trashed && item.sshPublicKey && (item.sshRole === 'admin' || item.sshRole === 'deploy')) {
        const authBtn = createEl('button', {
          type: 'button',
          className: 'copy-mini-btn',
          style: 'color: var(--accent-secondary); font-weight: 600;',
          text: `⚡ ${this.app.t('copyKadranAuthBtn')}`
        });
        authBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          try {
            const authLine = await window.InfraUtils.buildKadranAuthorizedKey(item.sshPublicKey, {
              role: item.sshRole,
              deployApps: item.sshDeployApps || ''
            });
            await this.app.clipboard.copyToClipboard(authLine, false, this.app.t('kadranAuthKeyCopied'));
          } catch {
            this.app.showToast(this.app.t('sshInvalidDeployScope'), 'error');
          }
        });
        rows.push(createEl('div', { className: 'env-card-actions' }, [authBtn]));
      }
      return rows;
    }
    if (item.type === 'env') {
      const vars = Array.isArray(item.envVars) ? item.envVars : [];
      const rows = vars.slice(0, 3).map(entry =>
        this.createPreviewRow(`${entry.key}:`, PASSWORD_MASK, trashed ? '' : entry.value, true)
      );
      if (vars.length > 3) {
        rows.push(createEl('div', {
          text: isTr ? `+${vars.length - 3} değişken daha` : `+${vars.length - 3} more variables`,
          style: 'font-size: 0.74rem; color: var(--text-dim);'
        }));
      }
      if (!trashed && vars.length > 0) {
        const copyEnvBtn = createEl('button', {
          type: 'button',
          className: 'copy-mini-btn',
          style: 'color: var(--accent-secondary); font-weight: 600;',
          text: isTr ? '📄 .env Kopyala' : '📄 Copy .env'
        });
        copyEnvBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.app.clipboard.copyToClipboard(window.InfraUtils.serializeDotEnv(vars), true, this.app.t('envCopied'));
        });

        const copyNamesBtn = createEl('button', {
          type: 'button',
          className: 'copy-mini-btn',
          text: isTr ? 'Adlar' : 'Names'
        });
        copyNamesBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.app.clipboard.copyToClipboard(vars.map(v => v.key).join(', '), false, this.app.t('envNamesCopied'));
        });

        const actionBtns = [copyEnvBtn, copyNamesBtn];
        const runTarget = item.kadranApp || item.title;
        if (runTarget) {
          const runBtn = createEl('button', {
            type: 'button',
            className: 'copy-mini-btn',
            style: 'color: var(--accent-purple);',
            text: '🚀 vynk run'
          });
          runBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const safeTarget = /\s/.test(runTarget) ? `"${runTarget.replace(/"/g, '\\"')}"` : runTarget;
            this.app.clipboard.copyToClipboard(`node vynk.js run ${safeTarget} -- `, false, this.app.t('vynkRunCopied'));
          });
          actionBtns.push(runBtn);
        }
        rows.push(createEl('div', { className: 'env-card-actions' }, actionBtns));
      }
      return rows;
    }
    return [];
  }

  createActionButton(className, title, iconMarkup) {
    return createEl('button', { type: 'button', className: `btn-icon ${className}`, title }, [createIcon(iconMarkup)]);
  }

  trashDaysRemaining(item) {
    const deletedMs = Date.parse(item.deletedAt || '');
    if (Number.isNaN(deletedMs)) return VaultUtils.TRASH_RETENTION_DAYS;
    const elapsedDays = (Date.now() - deletedMs) / DAY_MS;
    return Math.max(1, Math.ceil(VaultUtils.TRASH_RETENTION_DAYS - elapsedDays));
  }

  async moveItemToTrash(item) {
    const deletedAt = new Date().toISOString();
    const nextItems = this.app.vaultItems.map(i => (i.id === item.id ? { ...i, deletedAt } : i));
    const saved = await this.app.commitItems(nextItems);
    if (!saved) return;
    this.app.showToast(this.app.t('movedToTrash'), 'info', {
      label: this.app.t('undo'),
      onClick: () => this.restoreItemFromTrash(item.id)
    });
  }

  async restoreItemFromTrash(itemId) {
    const nextItems = this.app.vaultItems.map(i => {
      if (i.id !== itemId) return i;
      const copy = { ...i };
      delete copy.deletedAt;
      return copy;
    });
    const saved = await this.app.commitItems(nextItems);
    if (saved) this.app.showToast(this.app.t('restored'), 'success');
  }

  async deleteItemForever(itemId) {
    if (!confirm(this.app.t('confirmDeleteForever'))) return;
    const saved = await this.app.commitItems(this.app.vaultItems.filter(i => i.id !== itemId), { forceSnapshot: true });
    if (saved) this.app.showToast(this.app.t('itemDeleted'), 'info');
  }

  async handleEmptyTrash() {
    if (this.app.trashedItems().length === 0) return;
    if (!confirm(this.app.t('confirmEmptyTrash'))) return;
    const saved = await this.app.commitItems(this.app.activeItems(), { forceSnapshot: true });
    if (saved) this.app.showToast(this.app.t('trashEmptied'), 'info');
  }

  itemSubtitle(item) {
    if (item.type === 'ssh') {
      const roleLabels = {
        admin: 'forced-command (admin)',
        deploy: item.sshDeployApps ? `-deploy=${item.sshDeployApps}` : 'forced-command (-deploy)',
        root: 'ssh',
        'age-vault': 'age (vault.key)',
        'age-offsite': 'age (offsite)'
      };
      const rolePart = roleLabels[item.sshRole] || '';
      return [item.sshHost, rolePart].filter(Boolean).join(' • ');
    }
    if (item.type === 'env') {
      return [item.kadranApp, item.kadranServer].filter(Boolean).join(' @ ');
    }
    return item.url || item.username || item.cardHolder || '';
  }

  createItemCard(item) {
    const typeBadges = {
      login: { className: 'badge badge-cyan', text: this.app.t('logins') },
      ssh: { className: 'badge badge-emerald', text: 'SSH / age' },
      env: { className: 'badge badge-purple', text: '.env' },
      card: { className: 'badge badge-emerald', text: this.app.t('cards') },
      note: { className: 'badge badge-amber', text: this.app.t('notes') },
      api: { className: 'badge badge-rose', text: this.app.t('apis') }
    };

    const trashed = VaultUtils.isTrashed(item);
    const badge = typeBadges[item.type];
    const has2fa = this.app.totp.hasValidTotp(item);
    const recStats = window.InfraUtils ? window.InfraUtils.countRecoveryCodes(item.recoveryCodes) : { total: 0 };
    const recoveryBadge = !trashed && recStats.total > 0
      ? createEl('span', {
        className: `badge ${recStats.isLow ? 'badge-rose' : 'badge-emerald'}`,
        text: this.app.tf('recoveryBadge', { rem: recStats.remaining, tot: recStats.total })
      })
      : null;

    const tagChips = !trashed && Array.isArray(item.tags)
      ? item.tags.slice(0, 3).map(tag => {
        const chip = createEl('span', { className: 'card-tag-chip', text: `#${tag}` });
        chip.addEventListener('click', (e) => {
          e.stopPropagation();
          this.app.selectedTag = this.app.selectedTag === tag ? '' : tag;
          this.renderItems();
        });
        return chip;
      })
      : [];

    const footerBadges = createEl('div', { className: 'item-footer-badges' }, [
      badge ? createEl('span', badge) : null,
      has2fa ? createEl('span', { className: 'badge badge-purple', text: '2FA' }) : null,
      recoveryBadge,
      ...tagChips
    ]);

    if (trashed) {
      const restoreBtn = this.createActionButton('restore-btn', this.app.t('restoreBtn'), ICONS.restore);
      restoreBtn.style.color = 'var(--accent-emerald)';
      const purgeBtn = this.createActionButton('delete-btn', this.app.t('deleteForever'), ICONS.trash);
      purgeBtn.style.color = 'var(--accent-rose)';

      restoreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.restoreItemFromTrash(item.id);
      });
      purgeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deleteItemForever(item.id);
      });

      const days = this.trashDaysRemaining(item);
      return createEl('div', { className: 'item-card is-trashed' }, [
        createEl('div', { className: 'item-card-top' }, [
          createEl('div', { className: 'item-card-info' }, [
            this.createAvatar(item),
            createEl('div', { className: 'item-titles' }, [
              createEl('h3', { title: item.title, text: item.title }),
              createEl('span', { text: this.itemSubtitle(item) })
            ])
          ]),
          createEl('div', { className: 'card-actions' }, [restoreBtn, purgeBtn])
        ]),
        createEl('div', { className: 'item-fields-preview' }, this.createFieldsPreview(item)),
        createEl('div', { className: 'item-card-footer' }, [
          footerBadges,
          createEl('span', { className: 'trash-countdown', text: this.app.tf('daysLeft', { n: days }) })
        ])
      ]);
    }

    const isTrUi = this.app.lang === 'tr';
    const favBtn = this.createActionButton(`fav-btn${item.isFavorite ? ' active' : ''}`, isTrUi ? 'Favori' : 'Favorite', ICONS.star);
    favBtn.firstElementChild.setAttribute('fill', item.isFavorite ? '#fbbf24' : 'none');
    const editBtn = this.createActionButton('edit-btn', isTrUi ? 'Düzenle' : 'Edit', ICONS.edit);
    const deleteBtn = this.createActionButton('delete-btn', isTrUi ? 'Sil' : 'Delete', ICONS.trash);
    deleteBtn.style.color = 'var(--accent-rose)';

    const card = createEl('div', { className: 'item-card' }, [
      createEl('div', { className: 'item-card-top' }, [
        createEl('div', { className: 'item-card-info' }, [
          this.createAvatar(item),
          createEl('div', { className: 'item-titles' }, [
            createEl('h3', { title: item.title, text: item.title }),
            createEl('span', { text: this.itemSubtitle(item) })
          ])
        ]),
        createEl('div', { className: 'card-actions' }, [favBtn, editBtn, deleteBtn])
      ]),
      createEl('div', { className: 'item-fields-preview' }, this.createFieldsPreview(item)),
      createEl('div', { className: 'item-card-footer' }, [
        footerBadges,
        createEl('span', { text: new Date(item.updatedAt || item.createdAt).toLocaleDateString() })
      ])
    ]);

    favBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.app.commitItems(this.app.vaultItems.map(i => (i.id === item.id ? { ...i, isFavorite: !i.isFavorite } : i)));
    });

    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.app.editor.openEditModal(item);
    });

    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.moveItemToTrash(item);
    });

    card.addEventListener('click', () => {
      this.app.editor.openEditModal(item);
    });

    return card;
  }
}
