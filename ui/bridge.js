import { createEl } from './dom.js';

export class BridgeController {
  isMcpBridgeEnabled = false;
  currentBridgeApproval = null;
  bridgeApprovalBusy = false;

  constructor(app) {
    this.app = app;
  }

  // ==========================================================================
  // Approval-gated MCP & CLI Bridge
  // ==========================================================================
  bridgeTtlMs() {
    const mins = parseInt(this.app.autoLockSelect ? this.app.autoLockSelect.value : '10', 10);
    return mins > 0 ? mins * 60 * 1000 : 30 * 60 * 1000;
  }

  updateMcpBridgeUi() {
    if (this.app.mcpBridgeBadge) {
      this.app.mcpBridgeBadge.textContent = this.isMcpBridgeEnabled ? this.app.t('mcpBridgeOnBadge') : this.app.t('mcpBridgeOffBadge');
      this.app.mcpBridgeBadge.className = `badge ${this.isMcpBridgeEnabled ? 'badge-emerald' : 'badge-rose'}`;
    }
    if (this.app.txtBtnMcpBridge) {
      this.app.txtBtnMcpBridge.textContent = this.isMcpBridgeEnabled ? this.app.t('mcpBridgeDisableBtn') : this.app.t('mcpBridgeEnableBtn');
    }
    if (this.app.btnQuickBridge) {
      this.app.btnQuickBridge.classList.toggle('is-active', this.isMcpBridgeEnabled);
    }
    if (this.app.txtQuickBridge) {
      this.app.txtQuickBridge.textContent = this.isMcpBridgeEnabled ? this.app.t('bridgeQuickOn') : this.app.t('bridgeQuickOff');
    }
  }

  async refreshMcpBridgeStatus() {
    try {
      const res = await fetch('/api/bridge/status', { headers: this.app.apiHeaders(), cache: 'no-store' });
      if (!res.ok) throw new Error('STATUS_FAILED');
      const data = await res.json();
      this.isMcpBridgeEnabled = Boolean(data.enabled);
    } catch {
      this.isMcpBridgeEnabled = false;
    }
    this.app.renderHeroInspector();
    this.updateMcpBridgeUi();
  }

  async pushMcpBridgeItems() {
    if (!this.app.vaultKey) return false;
    try {
      // Never send secrets or .env values: bridge sync carries non-secret metadata and
      // .env variable names only (the server re-sanitizes as defense in depth).
      const items = VaultUtils.buildBridgeSyncPayload(this.app.activeItems());
      const res = await fetch('/api/bridge/sync', {
        method: 'POST',
        headers: this.app.apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ items, ttlMs: this.bridgeTtlMs() })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.isMcpBridgeEnabled = true;
      this.app.renderHeroInspector();
      this.updateMcpBridgeUi();
      return true;
    } catch {
      this.isMcpBridgeEnabled = false;
      this.app.renderHeroInspector();
      this.updateMcpBridgeUi();
      return false;
    }
  }

  disableMcpBridgeQuietly() {
    const wasEnabled = this.isMcpBridgeEnabled;
    this.isMcpBridgeEnabled = false;
    this.hideBridgeApproval();
    this.currentBridgeApproval = null;
    this.app.renderHeroInspector();
    this.updateMcpBridgeUi();
    if (wasEnabled || this.app.isServerConnected) {
      fetch('/api/bridge/lock', { method: 'POST', headers: this.app.apiHeaders() }).catch(() => {});
    }
  }

  // ==========================================================================
  // Bridge Value-Access Approval Prompt (single-use, short-lived)
  // ==========================================================================
  autoDenyBridgeApproval(approvalId) {
    if (typeof approvalId !== 'string' || !approvalId) return;
    fetch(`/api/bridge/approvals/${encodeURIComponent(approvalId)}/deny`, {
      method: 'POST',
      headers: this.app.apiHeaders()
    }).catch(() => {});
  }

  async pollBridgeApprovals() {
    if (!this.app.vaultKey || this.bridgeApprovalBusy) return;
    // Clear a locally expired request even if the server is unreachable right now.
    if (this.currentBridgeApproval) {
      const expiresMs = Date.parse(this.currentBridgeApproval.expiresAt);
      if (Number.isFinite(expiresMs) && Date.now() >= expiresMs) {
        this.currentBridgeApproval = null;
        this.hideBridgeApproval();
      }
    }
    try {
      const res = await fetch('/api/bridge/approvals', { headers: this.app.apiHeaders(), cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (!this.app.vaultKey) return;
      const rawApprovals = Array.isArray(data.approvals) ? data.approvals : [];

      // Server names are untrusted for display: validate each request against the open
      // vault and silently deny anything missing, trashed, unexposed, or key-mismatched.
      const validViews = [];
      for (const raw of rawApprovals) {
        const view = VaultUtils.buildBridgeApprovalView(raw, this.app.vaultItems);
        if (!view) {
          this.autoDenyBridgeApproval(raw && raw.id);
          continue;
        }
        validViews.push(view);
      }
      if (this.currentBridgeApproval && !validViews.some(v => v.id === this.currentBridgeApproval.id)) {
        this.currentBridgeApproval = null;
        this.hideBridgeApproval();
      }

      // Keep the currently displayed request until it is decided or expires; never swap
      // it out for a newly arrived request while the user may be clicking Approve/Deny.
      const chosen = VaultUtils.selectBridgeApproval(
        this.currentBridgeApproval,
        validViews,
        Date.now()
      );
      if (!chosen) {
        if (this.currentBridgeApproval) {
          this.currentBridgeApproval = null;
          this.hideBridgeApproval();
        }
        return;
      }
      if (!this.currentBridgeApproval || this.currentBridgeApproval.id !== chosen.id) {
        this.renderBridgeApproval(chosen);
      }
    } catch {
      // Server offline or not connected; nothing to prompt
    }
  }

  renderBridgeApproval(approval) {
    this.currentBridgeApproval = approval;
    if (!this.app.bridgeApprovalModal) return;
    const title = String(approval.recordTitle || approval.recordId || '');
    const app = String(approval.recordApp || '');
    const server = String(approval.recordServer || '');
    if (this.app.bridgeApprovalRecord) {
      if (approval.kind === 'create') {
        this.app.bridgeApprovalRecord.textContent = this.app.tf('bridgeApprovalCreateLabel', {
          title,
          type: String(approval.recordType || 'login')
        });
      } else if (app && server) {
        this.app.bridgeApprovalRecord.textContent = this.app.tf('bridgeApprovalRecordMetaFull', { title, app, server });
      } else if (app) {
        this.app.bridgeApprovalRecord.textContent = this.app.tf('bridgeApprovalRecordMeta', { title, app });
      } else if (server) {
        this.app.bridgeApprovalRecord.textContent = this.app.tf('bridgeApprovalRecordServerOnly', { title, server });
      } else {
        this.app.bridgeApprovalRecord.textContent = this.app.tf('bridgeApprovalRecordLabel', { title });
      }
    }
    if (this.app.bridgeApprovalKeys) {
      const nodes = [createEl('span', { text: this.app.t('bridgeApprovalKeysLabel') })];
      (Array.isArray(approval.keys) ? approval.keys : []).forEach(key => {
        nodes.push(createEl('code', { className: 'bridge-approval-key', text: String(key) }));
      });
      this.app.bridgeApprovalKeys.replaceChildren(...nodes);
    }
    if (this.app.btnBridgeApprovalApprove) this.app.btnBridgeApprovalApprove.disabled = false;
    if (this.app.btnBridgeApprovalDeny) this.app.btnBridgeApprovalDeny.disabled = false;
    this.app.bridgeApprovalModal.classList.add('active');
  }

  hideBridgeApproval() {
    if (this.app.bridgeApprovalModal) this.app.bridgeApprovalModal.classList.remove('active');
  }

  async decideBridgeApproval(action) {
    if (!this.currentBridgeApproval || this.bridgeApprovalBusy) return;
    const approvalId = this.currentBridgeApproval.id;
    const approval = this.currentBridgeApproval;
    this.bridgeApprovalBusy = true;
    if (this.app.btnBridgeApprovalApprove) this.app.btnBridgeApprovalApprove.disabled = true;
    if (this.app.btnBridgeApprovalDeny) this.app.btnBridgeApprovalDeny.disabled = true;
    try {
      if (action === 'approve' && approval.kind === 'create') {
        const res = await fetch(
          `/api/bridge/approvals/${encodeURIComponent(approvalId)}/approve`,
          { method: 'POST', headers: this.app.apiHeaders() }
        );
        if (!res.ok) {
          this.app.showToast(this.app.t('bridgeApprovalExpiredToast'), 'info');
          return;
        }
        const data = await res.json();
        if (!data || !data.record || !this.app.vaultKey) {
          this.app.showToast(this.app.t('bridgeApprovalExpiredToast'), 'info');
          return;
        }
        const nowIso = new Date().toISOString();
        const rawUuid = (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function')
          ? globalThis.crypto.randomUUID().replace(/-/g, '')
          : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
        const newItem = {
          ...data.record,
          id: `vynk_${rawUuid}`,
          createdAt: nowIso,
          updatedAt: nowIso
        };
        const saved = await this.app.commitItems([newItem, ...this.app.vaultItems], { forceSnapshot: true });
        await fetch(`/api/bridge/approvals/${encodeURIComponent(approvalId)}/complete`, {
          method: 'POST',
          headers: this.app.apiHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(saved ? { id: newItem.id, title: newItem.title, type: newItem.type } : {})
        }).catch(() => {});
        this.app.showToast(
          this.app.t(saved ? 'bridgeApprovalApprovedToast' : 'saveFailed'),
          saved ? 'success' : 'error'
        );
        return;
      }

      let body;
      if (action === 'approve') {
        // Re-validate against the open vault; then values are read from the local vault in
        // the browser at the moment of approval (the server never held them before this).
        const view = VaultUtils.buildBridgeApprovalView(approval, this.app.vaultItems);
        const record = view
          ? this.app.vaultItems.find(i => String(i.id) === String(view.recordId))
          : null;
        if (view && view.kind === 'fields') {
          const values = VaultUtils.buildBridgeApprovalFieldValues(record, view.keys);
          if (!values) {
            await fetch(`/api/bridge/approvals/${encodeURIComponent(approvalId)}/deny`, {
              method: 'POST',
              headers: this.app.apiHeaders()
            }).catch(() => {});
            this.app.showToast(this.app.t('bridgeApprovalExpiredToast'), 'info');
            return;
          }
          body = JSON.stringify({ values });
        } else {
          const envVars = view ? VaultUtils.buildBridgeApprovalEnvVars(record, view.keys) : null;
          if (!envVars) {
            await fetch(`/api/bridge/approvals/${encodeURIComponent(approvalId)}/deny`, {
              method: 'POST',
              headers: this.app.apiHeaders()
            }).catch(() => {});
            this.app.showToast(this.app.t('bridgeApprovalExpiredToast'), 'info');
            return;
          }
          body = JSON.stringify({ envVars });
        }
      }
      const res = await fetch(
        `/api/bridge/approvals/${encodeURIComponent(approvalId)}/${action === 'approve' ? 'approve' : 'deny'}`,
        {
          method: 'POST',
          headers: this.app.apiHeaders(body ? { 'Content-Type': 'application/json' } : {}),
          body
        }
      );
      if (res.ok) {
        this.app.showToast(
          this.app.t(action === 'approve' ? 'bridgeApprovalApprovedToast' : 'bridgeApprovalDeniedToast'),
          action === 'approve' ? 'success' : 'info'
        );
      } else {
        this.app.showToast(this.app.t('bridgeApprovalExpiredToast'), 'info');
      }
    } catch {
      this.app.showToast(this.app.t('bridgeApprovalExpiredToast'), 'error');
    } finally {
      this.bridgeApprovalBusy = false;
      this.currentBridgeApproval = null;
      this.hideBridgeApproval();
      if (this.app.btnBridgeApprovalApprove) this.app.btnBridgeApprovalApprove.disabled = false;
      if (this.app.btnBridgeApprovalDeny) this.app.btnBridgeApprovalDeny.disabled = false;
      this.pollBridgeApprovals();
    }
  }

  async handleToggleMcpBridge() {
    if (!this.app.vaultKey) return;
    if (this.isMcpBridgeEnabled) {
      this.disableMcpBridgeQuietly();
      this.app.showToast(this.app.t('mcpBridgeDisabledToast'), 'info');
      return;
    }
    const ok = await this.pushMcpBridgeItems();
    if (ok) {
      this.app.showToast(this.app.t('mcpBridgeEnabledToast'), 'success');
    } else {
      this.app.showToast(this.app.t('mcpBridgeOfflineToast'), 'error');
    }
  }
}
