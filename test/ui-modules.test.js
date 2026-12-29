const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const VaultUtils = require('../vault-utils.js');
const InfraUtils = require('../infra-utils.js');

function moduleUrl(relPath) {
  return pathToFileURL(path.join(__dirname, '..', relPath)).href;
}

function makeFakeElement(tag = 'div') {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    textContent: '',
    innerHTML: '',
    style: {},
    hidden: false,
    disabled: false,
    children: [],
    classList: {
      add: (...names) => names.forEach(n => classes.add(n)),
      remove: (...names) => names.forEach(n => classes.delete(n)),
      toggle: (name, force) => {
        const next = force === undefined ? !classes.has(name) : Boolean(force);
        if (next) classes.add(name); else classes.delete(name);
        return next;
      },
      contains: name => classes.has(name)
    },
    get className() { return [...classes].join(' '); },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach(n => classes.add(n));
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k); },
    append(...nodes) { this.children.push(...nodes); },
    appendChild(node) { this.children.push(node); return node; },
    replaceChildren(...nodes) { this.children = [...nodes]; },
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    querySelector() { return null; },
    get firstElementChild() { return this.children[0] || null; }
  };
  return el;
}

test('ui/audit.js scores passwords and detects weak, reused, missing-2FA, and unencrypted SSH issues', async () => {
  globalThis.window = { InfraUtils };
  globalThis.VaultUtils = VaultUtils;
  globalThis.document = { createElement: tag => makeFakeElement(tag) };

  const { PasswordTools } = await import(moduleUrl('ui/audit.js'));
  const items = [
    { id: '1', type: 'login', title: 'Weak Login', password: 'password123', totp: '' },
    { id: '2', type: 'login', title: 'Reused A', password: 'SuperStrong!Unique99#', totp: 'JBSWY3DPEHPK3PXP' },
    { id: '3', type: 'login', title: 'Reused B', password: 'SuperStrong!Unique99#', totp: '' },
    {
      id: '4',
      type: 'ssh',
      title: 'Unprotected Key',
      sshPrivateKey: '-----BEGIN OPENSSH PRIVATE KEY-----',
      sshPassphrase: ''
    },
    { id: '5', type: 'env', title: 'Exposed Env', bridgeExposed: true, envVars: [{ key: 'A', value: '1' }] }
  ];

  const app = {
    lang: 'en',
    t: k => k,
    tf: (k, v) => `${k}:${JSON.stringify(v)}`,
    activeItems: () => items,
    totp: { hasValidTotp: item => Boolean(item.totp) },
    statTotalItems: makeFakeElement('div'),
    statWeakCount: makeFakeElement('div'),
    statReusedCount: makeFakeElement('div'),
    statStrongCount: makeFakeElement('div'),
    statTotpCount: makeFakeElement('div'),
    auditScoreVal: makeFakeElement('span'),
    auditScoreCircle: makeFakeElement('div'),
    auditHealthRating: makeFakeElement('h3'),
    auditHealthSummary: makeFakeElement('p'),
    auditIssuesList: makeFakeElement('div'),
    editor: { openEditModal() {} }
  };

  const tools = new PasswordTools(app);

  assert.equal(tools.calculatePasswordStrength('').score, 0);
  assert.ok(tools.calculatePasswordStrength('password123').score < 40);
  assert.ok(tools.calculatePasswordStrength('V9!kL2#pQ8$mR4@zT7&x').score >= 80);

  const report = tools.collectAuditIssues();
  assert.equal(report.totalItemsCount, 5);
  assert.equal(report.weakCount, 1);
  assert.equal(report.reusedCount, 2);
  assert.equal(report.totpCount, 1);
  assert.equal(report.bridgeExposedCount, 1);
  assert.ok(report.issues.some(i => i.type === 'weak'));
  assert.ok(report.issues.some(i => i.type === 'reused'));
  assert.ok(report.issues.some(i => i.type === 'ssh-no-passphrase'));
  assert.ok(report.issues.some(i => i.type === 'missing-totp'));

  tools.runSecurityAudit();
  assert.equal(app.statTotalItems.textContent, 5);
  assert.equal(app.statWeakCount.textContent, 1);
  assert.ok(Number(app.auditScoreVal.textContent) < 100);
});

test('ui/clipboard.js tracks sensitive hashes and only clears when clipboard still holds our secret', async () => {
  globalThis.VaultUtils = VaultUtils;
  let clipboardText = '';
  let permState = 'granted';
  const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async text => { clipboardText = text; },
        readText: async () => clipboardText
      },
      permissions: {
        query: async () => ({ state: permState })
      }
    }
  });

  try {
    const { ClipboardManager } = await import(moduleUrl('ui/clipboard.js'));
    const toasts = [];
    const mgr = new ClipboardManager({
      t: k => k,
      showToast: (msg, type) => toasts.push({ msg, type })
    });
    mgr.CLIPBOARD_CLEAR_MS = 60000;

    // Non-sensitive copy does not schedule clear
    await mgr.copyToClipboard('alice@example.com', false);
    assert.equal(clipboardText, 'alice@example.com');
    assert.equal(mgr.pendingClipboardHash, null);

    // Sensitive copy records hash and clears on flush
    await mgr.copyToClipboard('s3cr3t-pass', true);
    assert.equal(clipboardText, 's3cr3t-pass');
    assert.ok(mgr.pendingClipboardHash && mgr.pendingClipboardHash.length === 64);

    await mgr.clearClipboardIfOurs();
    assert.equal(clipboardText, '');
    assert.equal(mgr.pendingClipboardHash, null);

    // If user copied something else meanwhile, do not overwrite their clipboard
    await mgr.copyToClipboard('s3cr3t-2', true);
    clipboardText = 'something-else-user-copied';
    await mgr.clearClipboardIfOurs();
    assert.equal(clipboardText, 'something-else-user-copied');
    assert.equal(mgr.pendingClipboardHash, null);
    mgr.flushPendingClipboardClear();
  } finally {
    if (origNav) Object.defineProperty(globalThis, 'navigator', origNav);
    else delete globalThis.navigator;
  }
});

test('ui/bridge.js updates quick pill and settings badge, and auto-denies forged approvals', async () => {
  globalThis.VaultUtils = VaultUtils;
  const fetchCalls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    fetchCalls.push({ url, method: opts.method || 'GET', body: opts.body });
    if (url === '/api/bridge/approvals') {
      return {
        ok: true,
        json: async () => ({
          approvals: [{ id: 'forged-1', recordId: 'missing-id', recordTitle: 'Fake', keys: ['A'] }]
        })
      };
    }
    return { ok: true, json: async () => ({}) };
  };

  try {
    const { BridgeController } = await import(moduleUrl('ui/bridge.js'));
    const app = {
      vaultKey: {},
      vaultItems: [],
      isServerConnected: true,
      autoLockSelect: { value: '15' },
      mcpBridgeBadge: makeFakeElement('span'),
      txtBtnMcpBridge: makeFakeElement('span'),
      btnQuickBridge: makeFakeElement('button'),
      txtQuickBridge: makeFakeElement('span'),
      apiHeaders: extra => ({ 'X-Vault-Token': 'tok', ...extra }),
      t: k => k,
      renderHeroInspector() {}
    };

    const ctrl = new BridgeController(app);
    assert.equal(ctrl.bridgeTtlMs(), 15 * 60 * 1000);

    ctrl.isMcpBridgeEnabled = true;
    ctrl.updateMcpBridgeUi();
    assert.equal(app.btnQuickBridge.classList.contains('is-active'), true);
    assert.equal(app.txtQuickBridge.textContent, 'bridgeQuickOn');

    await ctrl.pollBridgeApprovals();
    assert.ok(
      fetchCalls.some(c => c.url === '/api/bridge/approvals/forged-1/deny' && c.method === 'POST'),
      'forged approval must be auto-denied'
    );

    ctrl.disableMcpBridgeQuietly();
    assert.equal(ctrl.isMcpBridgeEnabled, false);
    assert.equal(app.btnQuickBridge.classList.contains('is-active'), false);
    assert.ok(fetchCalls.some(c => c.url === '/api/bridge/lock' && c.method === 'POST'));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('ui/list.js filters categories, formats subtitles, and wraps keyboard selection', async () => {
  globalThis.VaultUtils = VaultUtils;
  const { VaultList } = await import(moduleUrl('ui/list.js'));
  const app = {
    currentCategory: 'all',
    selectedTag: '',
    searchQuery: '',
    totp: { hasValidTotp: item => Boolean(item.totp) }
  };
  const list = new VaultList(app);

  const envItem = {
    id: 'e1', type: 'env', title: 'Kadran Prod', kadranApp: 'nabiz', kadranServer: 'prod',
    envVars: [{ key: 'PING_TOKEN', value: 'x' }], tags: ['infra']
  };
  const sshItem = {
    id: 's1', type: 'ssh', title: 'Deploy Key', sshHost: 'ops@10.0.0.5', sshRole: 'deploy', sshDeployApps: 'web,api'
  };
  const trashedItem = { id: 't1', type: 'note', title: 'Old', deletedAt: new Date().toISOString() };

  assert.equal(list.matchesCategoryOnly(envItem), true);
  assert.equal(list.matchesCategoryOnly(trashedItem), false);
  app.currentCategory = 'trash';
  assert.equal(list.matchesCategoryOnly(trashedItem), true);
  app.currentCategory = 'env';
  assert.equal(list.matchesCategoryOnly(envItem), true);
  assert.equal(list.matchesCategoryOnly(sshItem), false);

  app.currentCategory = 'all';
  app.searchQuery = 'ping_token';
  assert.equal(list.matchesFilters(envItem), true);
  assert.equal(list.matchesFilters(sshItem), false);

  assert.equal(list.itemSubtitle(envItem), 'nabiz @ prod');
  assert.equal(list.itemSubtitle(sshItem), 'ops@10.0.0.5 • -deploy=web,api');
  assert.equal(list.trashDaysRemaining(trashedItem), VaultUtils.TRASH_RETENTION_DAYS);

  // moveSelection wraps around cleanly
  list.renderItems = () => {};
  list.lastFilteredIds = ['a', 'b', 'c'];
  list.selectedItemId = 'a';
  list.moveSelection(1);
  assert.equal(list.selectedItemId, 'b');
  list.moveSelection(-2);
  assert.equal(list.selectedItemId, 'c');
});
