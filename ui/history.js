import { TM_CHANGE_PREVIEW_LIMIT, createEl } from './dom.js';

export class VaultHistory {
  tmOpenId = null;

  constructor(app) {
    this.app = app;
  }

  // ==========================================================================
  // SQLite Time Machine (Encrypted Rolling Snapshots)
  // ==========================================================================
  async loadTimeMachine() {
    if (!this.app.timeMachineList || !this.app.vaultKey) return;
    this.tmOpenId = null;

    try {
      const res = await fetch('/api/vault/history', { headers: this.app.apiHeaders(), cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.app.isServerConnected = true;
      const json = await res.json();
      const entries = Array.isArray(json.entries) ? json.entries : [];
      this.renderTimeMachineEntries(entries);
    } catch {
      this.app.timeMachineList.replaceChildren(
        createEl('div', { className: 'tm-empty', text: this.app.isServerConnected ? this.app.t('tmLoadFailed') : this.app.t('tmOffline') })
      );
      if (this.app.btnClearHistory) this.app.btnClearHistory.disabled = true;
    }
  }

  renderTimeMachineEntries(entries) {
    this.app.timeMachineList.replaceChildren();
    if (this.app.btnClearHistory) this.app.btnClearHistory.disabled = entries.length === 0;

    if (entries.length === 0) {
      this.app.timeMachineList.appendChild(createEl('div', { className: 'tm-empty', text: this.app.t('tmEmpty') }));
      return;
    }

    entries.forEach(entry => {
      const inspectBtn = createEl('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        text: this.app.t('tmInspect')
      });
      const detailBox = createEl('div', { className: 'tm-detail' });
      detailBox.hidden = true;

      const primaryTime = new Date(entry.savedAt).toLocaleString();
      const subTime = entry.updatedAt ? new Date(entry.updatedAt).toLocaleString() : '';

      const card = createEl('div', { className: 'tm-entry' }, [
        createEl('div', { className: 'tm-entry-head' }, [
          createEl('span', { className: 'tm-dot' }),
          createEl('div', { className: 'tm-when' }, [
            createEl('strong', { text: `#${entry.id} • ${primaryTime}` }),
            subTime ? createEl('span', { text: subTime }) : null
          ]),
          inspectBtn
        ]),
        detailBox
      ]);

      inspectBtn.addEventListener('click', () => this.toggleInspectSnapshot(entry, card, detailBox, inspectBtn));
      this.app.timeMachineList.appendChild(card);
    });
  }

  async toggleInspectSnapshot(entry, card, detailBox, inspectBtn) {
    if (!detailBox.hidden) {
      detailBox.hidden = true;
      detailBox.replaceChildren();
      card.classList.remove('is-open');
      inspectBtn.textContent = this.app.t('tmInspect');
      return;
    }

    inspectBtn.disabled = true;
    try {
      const res = await fetch(`/api/vault/history/${entry.id}`, { headers: this.app.apiHeaders(), cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const snapshotPayload = await res.json();

      let snapshotItems = null;
      try {
        const authCheck = await window.cryptoEngine.decrypt(snapshotPayload.auth, this.app.vaultKey);
        if (!window.cryptoEngine.isValidAuthToken(authCheck)) throw new Error('FOREIGN_KEY');
        snapshotItems = JSON.parse(await window.cryptoEngine.decrypt(snapshotPayload.data, this.app.vaultKey));
      } catch {
        snapshotItems = null;
      }

      if (!this.app.vaultKey) return;
      this.renderSnapshotDetail(detailBox, snapshotItems);
      detailBox.hidden = false;
      card.classList.add('is-open');
      inspectBtn.textContent = this.app.t('tmHide');
    } catch {
      this.app.showToast(this.app.t('tmLoadFailed'), 'error');
    } finally {
      inspectBtn.disabled = false;
    }
  }

  renderSnapshotDetail(detailBox, snapshotItems) {
    detailBox.replaceChildren();
    if (!Array.isArray(snapshotItems)) {
      detailBox.appendChild(createEl('div', { className: 'tm-note', text: this.app.t('tmForeign') }));
      return;
    }

    const diff = VaultUtils.diffItems(this.app.vaultItems, snapshotItems);
    const totalDiff = diff.added.length + diff.removed.length + diff.changed.length;

    const stats = createEl('div', { className: 'tm-stats' }, [
      createEl('span', { className: 'badge badge-cyan', text: this.app.tf('tmItems', { n: snapshotItems.length }) }),
      diff.added.length > 0 ? createEl('span', { className: 'badge badge-emerald', text: this.app.tf('tmAdded', { n: diff.added.length }) }) : null,
      diff.removed.length > 0 ? createEl('span', { className: 'badge badge-rose', text: this.app.tf('tmRemoved', { n: diff.removed.length }) }) : null,
      diff.changed.length > 0 ? createEl('span', { className: 'badge badge-amber', text: this.app.tf('tmChanged', { n: diff.changed.length }) }) : null
    ]);
    detailBox.appendChild(stats);

    if (totalDiff === 0) {
      detailBox.appendChild(createEl('div', { className: 'tm-note', text: this.app.t('tmIdentical') }));
      return;
    }

    const changes = [
      ...diff.added.map(item => ({ sign: '+', cls: 'add', title: item.title })),
      ...diff.removed.map(item => ({ sign: '-', cls: 'del', title: item.title })),
      ...diff.changed.map(item => ({ sign: '~', cls: 'mod', title: item.title }))
    ];

    const listEl = createEl('div', { className: 'tm-change-list' });
    changes.slice(0, TM_CHANGE_PREVIEW_LIMIT).forEach(ch => {
      listEl.appendChild(createEl('div', { className: 'tm-change' }, [
        createEl('span', { className: `tm-sign ${ch.cls}`, text: ch.sign }),
        createEl('span', { text: ch.title })
      ]));
    });
    if (changes.length > TM_CHANGE_PREVIEW_LIMIT) {
      listEl.appendChild(createEl('div', {
        className: 'tm-note',
        text: this.app.tf('tmMore', { n: changes.length - TM_CHANGE_PREVIEW_LIMIT })
      }));
    }
    detailBox.appendChild(listEl);

    const restoreBtn = createEl('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      style: 'align-self: flex-start;',
      text: this.app.t('tmRestore')
    });
    restoreBtn.addEventListener('click', () => this.rollbackToSnapshot(snapshotItems));
    detailBox.appendChild(restoreBtn);
  }

  async rollbackToSnapshot(snapshotItems) {
    if (!confirm(this.app.t('tmConfirmRestore'))) return;
    const saved = await this.app.commitItems(snapshotItems, { forceSnapshot: true });
    if (saved) {
      this.app.showToast(this.app.t('tmRestored'), 'success');
      await this.loadTimeMachine();
    }
  }

  async handleClearHistory() {
    if (!confirm(this.app.t('tmConfirmClear'))) return;
    try {
      const res = await fetch('/api/vault/history/clear', {
        method: 'POST',
        headers: this.app.apiHeaders()
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.app.showToast(this.app.t('tmCleared'), 'info');
      await this.loadTimeMachine();
    } catch {
      this.app.showToast(this.app.t('tmLoadFailed'), 'error');
    }
  }
}
