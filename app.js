// Vault lifecycle, shared session state and UI event wiring.
import { I18N } from './ui/strings.js';
import { TotpWidgets } from './ui/totp.js';
import { VaultList } from './ui/list.js';
import { ItemEditor } from './ui/editor.js';
import { PasswordTools } from './ui/audit.js';
import { VaultSettings } from './ui/settings.js';
import { CommandPalette } from './ui/palette.js';
import { VaultHistory } from './ui/history.js';
import { ClipboardManager } from './ui/clipboard.js';
import { BridgeController } from './ui/bridge.js';
import { MIN_MASTER_PASSWORD_LENGTH, GENERATOR_PLACEHOLDER, createEl, createIcon, ICONS } from './ui/dom.js';

class VynkApp {
  constructor() {
    this.STORAGE_KEY = 'vynk_vault_payload_v2';
    this.COMPAT_STORAGE_KEY = 'aegis_vault_payload_v2';
    this.LEGACY_STORAGE_KEY = 'aegis_vault_payload_v1';
    this.PREV_STORAGE_KEY = 'vynk_vault_payload_prev';
    this.LANG_KEY = 'vynk_vault_lang';
    this.AUTOLOCK_KEY = 'vynk_autolock_min';
    this.THEME_KEY = 'vynk_vault_theme';

    this.lang = localStorage.getItem(this.LANG_KEY) || localStorage.getItem('aegis_vault_lang') || 'tr';
    this.theme = localStorage.getItem(this.THEME_KEY) || 'light';
    this.vaultKey = null; // Stored purely in memory during active session
    this.vaultItems = []; // Decrypted items in memory
    this.currentCategory = 'all';
    this.currentView = 'vault';
    this.searchQuery = '';
    this.selectedTag = '';
    
    this.inactivityTimer = null;
    this.writeQueue = Promise.resolve();
    this.isAuthBusy = false; // blocks double submits while PBKDF2 runs
    this.isServerConnected = false;
    const tokenMeta = document.querySelector('meta[name="session-token"]');
    this.sessionToken = tokenMeta ? tokenMeta.getAttribute('content') : '';

    this.totp = new TotpWidgets(this);
    this.list = new VaultList(this);
    this.editor = new ItemEditor(this);
    this.audit = new PasswordTools(this);
    this.settings = new VaultSettings(this);
    this.palette = new CommandPalette(this);
    this.history = new VaultHistory(this);
    this.clipboard = new ClipboardManager(this);
    this.bridge = new BridgeController(this);

    // Snapshot static markup strings before any vault data is rendered (never touches user data)
    if (window.VynkStaticI18n) window.VynkStaticI18n.capture(document.body);
    this.initElements();
    this.applyTheme(this.theme);
    this.bindEvents();
    this.totp.initQrScannerSupport();
    this.checkInitialVaultState();
    this.updateLanguageUI();
    this.bridge.bridgeApprovalTimer = setInterval(() => this.bridge.pollBridgeApprovals(), 1500);
  }

  t(key) {
    return I18N[this.lang][key] || key;
  }

  tf(key, vars = {}) {
    return Object.entries(vars).reduce(
      (text, [name, value]) => text.split(`{${name}}`).join(String(value)),
      this.t(key)
    );
  }

  // Bind DOM Elements
  initElements() {
    // Auth overlay
    this.authOverlay = document.getElementById('authOverlay');
    this.authCard = document.getElementById('authCard');
    this.setupFormSection = document.getElementById('setupFormSection');
    this.unlockFormSection = document.getElementById('unlockFormSection');
    this.setupForm = document.getElementById('setupForm');
    this.unlockForm = document.getElementById('unlockForm');
    this.setupStep1 = document.getElementById('setupStep1');
    this.setupStep2 = document.getElementById('setupStep2');
    this.btnSetupNext = document.getElementById('btnSetupNext');
    this.btnSetupBack = document.getElementById('btnSetupBack');
    this.setupPassword = document.getElementById('setupPassword');
    this.setupConfirmPassword = document.getElementById('setupConfirmPassword');
    this.setupStrengthFill = document.getElementById('setupStrengthFill');
    this.unlockPassword = document.getElementById('unlockPassword');
    this.btnResetVaultPrompt = document.getElementById('btnResetVaultPrompt');
    this.btnRevertRestore = document.getElementById('btnRevertRestore');
    this.btnHeroToggleTheme = document.getElementById('btnHeroToggleTheme');
    this.btnHeroToggleLang = document.getElementById('btnHeroToggleLang');
    this.txtHeroLang = document.getElementById('txtHeroLang');
    this.heroInspector = document.getElementById('heroInspector');
    this.heroInspectorBadge = document.getElementById('heroInspectorBadge');
    this.heroInspectorRoute = document.getElementById('heroInspectorRoute');
    this.heroInspectorTitle = document.getElementById('heroInspectorTitle');
    this.heroInspectorDesc = document.getElementById('heroInspectorDesc');
    this.btnCloseHeroInspector = document.getElementById('btnCloseHeroInspector');
    this.heroTopicButtons = document.querySelectorAll('[data-hero-topic]');
    this.activeHeroTopic = null;
    this.pendingHeroRoute = null;

    // Header & Sidebar
    this.searchInput = document.getElementById('searchInput');
    this.btnToggleLang = document.getElementById('btnToggleLang');
    this.txtLangBadge = document.getElementById('txtLangBadge');
    this.btnToggleTheme = document.getElementById('btnToggleTheme');
    this.themeIconDark = document.getElementById('themeIconDark');
    this.themeIconLight = document.getElementById('themeIconLight');
    this.autoLockSelect = document.getElementById('autoLockSelect');
    this.btnQuickBridge = document.getElementById('btnQuickBridge');
    this.quickBridgeDot = document.getElementById('quickBridgeDot');
    this.txtQuickBridge = document.getElementById('txtQuickBridge');
    this.btnOpenAddModal = document.getElementById('btnOpenAddModal');
    this.btnLockVault = document.getElementById('btnLockVault');
    this.navItems = document.querySelectorAll('.nav-item');

    // Views
    this.viewVault = document.getElementById('viewVault');
    this.viewAudit = document.getElementById('viewAudit');
    this.viewGenerator = document.getElementById('viewGenerator');
    this.viewSettings = document.getElementById('viewSettings');
    this.itemsGrid = document.getElementById('itemsGrid');
    this.itemDetailPane = document.getElementById('itemDetailPane');
    this.viewCategoryTitle = document.getElementById('viewCategoryTitle');
    this.viewCategoryDesc = document.getElementById('viewCategoryDesc');

    // Counters
    this.countAll = document.getElementById('countAll');
    this.countLogins = document.getElementById('countLogins');
    this.countTotp = document.getElementById('countTotp');
    this.countSsh = document.getElementById('countSsh');
    this.countEnv = document.getElementById('countEnv');
    this.countCards = document.getElementById('countCards');
    this.countNotes = document.getElementById('countNotes');
    this.countApis = document.getElementById('countApis');
    this.countFavorites = document.getElementById('countFavorites');
    this.countTrash = document.getElementById('countTrash');
    this.btnEmptyTrash = document.getElementById('btnEmptyTrash');
    this.tagPillsContainer = document.getElementById('tagPillsContainer');

    // Command Palette
    this.btnOpenPalette = document.getElementById('btnOpenPalette');
    this.commandPalette = document.getElementById('commandPalette');
    this.paletteInput = document.getElementById('paletteInput');
    this.paletteResults = document.getElementById('paletteResults');
    this.paletteFooter = document.getElementById('paletteFooter');

    // Time Machine
    this.timeMachineList = document.getElementById('timeMachineList');
    this.btnRefreshHistory = document.getElementById('btnRefreshHistory');
    this.btnClearHistory = document.getElementById('btnClearHistory');

    // Generator elements
    this.genPasswordDisplay = document.getElementById('genPasswordDisplay');
    this.btnRegenerate = document.getElementById('btnRegenerate');
    this.btnCopyGenerated = document.getElementById('btnCopyGenerated');
    this.genLengthSlider = document.getElementById('genLengthSlider');
    this.genLengthVal = document.getElementById('genLengthVal');
    this.genStrengthFill = document.getElementById('genStrengthFill');
    this.genOptUpper = document.getElementById('genOptUpper');
    this.genOptLower = document.getElementById('genOptLower');
    this.genOptNumbers = document.getElementById('genOptNumbers');
    this.genOptSymbols = document.getElementById('genOptSymbols');
    this.genOptNoAmbiguous = document.getElementById('genOptNoAmbiguous');
    this.genOptPassphrase = document.getElementById('genOptPassphrase');

    // Audit elements
    this.auditScoreVal = document.getElementById('auditScoreVal');
    this.auditScoreCircle = document.getElementById('auditScoreCircle');
    this.auditHealthRating = document.getElementById('auditHealthRating');
    this.auditHealthSummary = document.getElementById('auditHealthSummary');
    this.statTotalItems = document.getElementById('statTotalItems');
    this.statWeakCount = document.getElementById('statWeakCount');
    this.statReusedCount = document.getElementById('statReusedCount');
    this.statStrongCount = document.getElementById('statStrongCount');
    this.statTotpCount = document.getElementById('statTotpCount');
    this.auditIssuesList = document.getElementById('auditIssuesList');
    this.btnReaudit = document.getElementById('btnReaudit');

    // Settings elements
    this.changePasswordForm = document.getElementById('changePasswordForm');
    this.currentMasterPass = document.getElementById('currentMasterPass');
    this.newMasterPass = document.getElementById('newMasterPass');
    this.btnExportEncrypted = document.getElementById('btnExportEncrypted');
    this.btnTriggerImport = document.getElementById('btnTriggerImport');
    this.importFileInput = document.getElementById('importFileInput');
    this.btnWipeVault = document.getElementById('btnWipeVault');
    this.btnToggleMcpBridge = document.getElementById('btnToggleMcpBridge');
    this.mcpBridgeBadge = document.getElementById('mcpBridgeBadge');
    this.txtBtnMcpBridge = document.getElementById('txtBtnMcpBridge');

    // Bridge value-access approval modal
    this.bridgeApprovalModal = document.getElementById('bridgeApprovalModal');
    this.bridgeApprovalRecord = document.getElementById('bridgeApprovalRecord');
    this.bridgeApprovalKeys = document.getElementById('bridgeApprovalKeys');
    this.btnBridgeApprovalApprove = document.getElementById('btnBridgeApprovalApprove');
    this.btnBridgeApprovalDeny = document.getElementById('btnBridgeApprovalDeny');

    // Modal elements
    this.itemModal = document.getElementById('itemModal');
    this.itemForm = document.getElementById('itemForm');
    this.itemId = document.getElementById('itemId');
    this.itemModalTitle = document.getElementById('itemModalTitle');
    this.itemTypeSelect = document.getElementById('itemTypeSelect');
    this.itemTitle = document.getElementById('itemTitle');
    this.itemUrl = document.getElementById('itemUrl');
    this.itemUsername = document.getElementById('itemUsername');
    this.itemPassword = document.getElementById('itemPassword');
    this.itemStrengthFill = document.getElementById('itemStrengthFill');
    this.passwordHistoryBox = document.getElementById('passwordHistoryBox');
    this.passwordHistorySummary = document.getElementById('passwordHistorySummary');
    this.passwordHistoryList = document.getElementById('passwordHistoryList');
    this.itemTotp = document.getElementById('itemTotp');
    this.modalTotpPreview = document.getElementById('modalTotpPreview');
    this.btnScanTotpQr = document.getElementById('btnScanTotpQr');
    this.totpQrFileInput = document.getElementById('totpQrFileInput');
    this.recoveryCodesBox = document.getElementById('recoveryCodesBox');
    this.lblRecoveryCodes = document.getElementById('lblRecoveryCodes');
    this.recoveryCodesList = document.getElementById('recoveryCodesList');
    this.itemRecoveryInput = document.getElementById('itemRecoveryInput');

    // SSH & age modal elements
    this.fieldsSsh = document.getElementById('fieldsSsh');
    this.sshRole = document.getElementById('sshRole');
    this.sshHost = document.getElementById('sshHost');
    this.sshDeployAppsGroup = document.getElementById('sshDeployAppsGroup');
    this.sshDeployApps = document.getElementById('sshDeployApps');
    this.sshKeyGroup = document.getElementById('sshKeyGroup');
    this.sshPublicKey = document.getElementById('sshPublicKey');
    this.sshLiveMeta = document.getElementById('sshLiveMeta');
    this.sshPrivateKey = document.getElementById('sshPrivateKey');
    this.sshPassphrase = document.getElementById('sshPassphrase');
    this.ageKeyGroup = document.getElementById('ageKeyGroup');
    this.agePublicKey = document.getElementById('agePublicKey');
    this.ageSecretKey = document.getElementById('ageSecretKey');
    this.ageLiveMeta = document.getElementById('ageLiveMeta');

    // Env (.env) modal elements
    this.fieldsEnv = document.getElementById('fieldsEnv');
    this.kadranApp = document.getElementById('kadranApp');
    this.kadranServer = document.getElementById('kadranServer');
    this.envBridgeExposed = document.getElementById('envBridgeExposed');
    this.btnToggleEnvPaste = document.getElementById('btnToggleEnvPaste');
    this.btnAddEnvRow = document.getElementById('btnAddEnvRow');
    this.envPasteBox = document.getElementById('envPasteBox');
    this.envPasteTextarea = document.getElementById('envPasteTextarea');
    this.btnApplyEnvPaste = document.getElementById('btnApplyEnvPaste');
    this.envRowsContainer = document.getElementById('envRowsContainer');

    this.cardHolder = document.getElementById('cardHolder');
    this.cardNumber = document.getElementById('cardNumber');
    this.cardExpiry = document.getElementById('cardExpiry');
    this.cardCvv = document.getElementById('cardCvv');
    this.apiKeyVal = document.getElementById('apiKeyVal');
    this.apiSecretVal = document.getElementById('apiSecretVal');
    this.itemTags = document.getElementById('itemTags');
    this.itemNotes = document.getElementById('itemNotes');
    this.itemIsFavorite = document.getElementById('itemIsFavorite');
    this.btnModalQuickGen = document.getElementById('btnModalQuickGen');
    this.fieldsLogin = document.getElementById('fieldsLogin');
    this.fieldsCard = document.getElementById('fieldsCard');
    this.fieldsApi = document.getElementById('fieldsApi');

    // Toast
    this.toastContainer = document.getElementById('toastContainer');
  }

  applyTheme(theme) {
    this.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(this.THEME_KEY, theme);
    if (this.themeIconDark && this.themeIconLight) {
      if (theme === 'light') {
        this.themeIconDark.style.display = 'none';
        this.themeIconLight.style.display = 'block';
      } else {
        this.themeIconDark.style.display = 'block';
        this.themeIconLight.style.display = 'none';
      }
    }
    if (window.vynkDotMatrix && typeof window.vynkDotMatrix.setTheme === 'function') {
      window.vynkDotMatrix.setTheme(theme);
    }
  }

  // Attach event handlers
  bindEvents() {
    // Theme toggle
    const toggleTheme = () => {
      const nextTheme = this.theme === 'dark' ? 'light' : 'dark';
      this.applyTheme(nextTheme);
    };
    if (this.btnToggleTheme) this.btnToggleTheme.addEventListener('click', toggleTheme);
    if (this.btnHeroToggleTheme) this.btnHeroToggleTheme.addEventListener('click', toggleTheme);
    if (this.btnHeroToggleLang) {
      this.btnHeroToggleLang.addEventListener('click', () => this.btnToggleLang && this.btnToggleLang.click());
    }
    document.querySelectorAll('[data-focus-auth]').forEach(btn => {
      btn.addEventListener('click', () => this.focusActiveAuthInput());
    });
    this.heroTopicButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const topic = btn.getAttribute('data-hero-topic');
        this.toggleHeroTopic(topic);
      });
    });
    if (this.btnCloseHeroInspector) {
      this.btnCloseHeroInspector.addEventListener('click', () => this.clearHeroTopic());
    }

    // Auth events (2-step single-pill setup + 1-pill unlock)
    this.setupForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.setupStep2 && this.setupStep2.hidden) {
        this.advanceSetupStep();
      } else {
        this.handleSetupVault();
      }
    });
    if (this.btnSetupNext) {
      this.btnSetupNext.addEventListener('click', () => this.advanceSetupStep());
    }
    if (this.btnSetupBack) {
      this.btnSetupBack.addEventListener('click', () => this.resetSetupStep(true));
    }
    if (this.setupPassword) {
      this.setupPassword.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this.advanceSetupStep();
        }
      });
    }
    if (this.setupConfirmPassword) {
      this.setupConfirmPassword.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          this.resetSetupStep(true);
        }
      });
    }
    this.unlockForm.addEventListener('submit', (e) => { e.preventDefault(); this.handleUnlockVault(); });
    this.setupPassword.addEventListener('input', () => this.audit.updatePasswordStrength(this.setupPassword.value, this.setupStrengthFill));
    this.btnResetVaultPrompt.addEventListener('click', () => this.settings.handleWipeVault());
    this.btnRevertRestore.addEventListener('click', () => this.settings.revertToPreviousVault());

    // Toggle password visibility buttons
    document.querySelectorAll('.toggle-password-visibility').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-target');
        const input = document.getElementById(targetId);
        if (input) {
          const isPass = input.type === 'password';
          input.type = isPass ? 'text' : 'password';
          btn.style.color = isPass ? 'var(--accent-secondary)' : 'var(--text-dim)';
        }
      });
    });

    // Navigation & Views
    this.navItems.forEach(item => {
      item.addEventListener('click', () => {
        this.navItems.forEach(n => n.classList.remove('active'));
        item.classList.add('active');

        const cat = item.getAttribute('data-category');
        const view = item.getAttribute('data-view');

        if (cat) {
          this.currentCategory = cat;
          this.selectedTag = '';
          this.switchView('vault');
          this.list.renderItems();
        } else if (view) {
          this.switchView(view);
        }
      });
    });

    // Search
    this.searchInput.addEventListener('input', (e) => {
      this.searchQuery = e.target.value.toLowerCase().trim();
      if (this.currentView !== 'vault') {
        this.switchView('vault');
      }
      this.list.renderItems();
    });

    // Language Toggle
    this.btnToggleLang.addEventListener('click', () => {
      this.lang = this.lang === 'tr' ? 'en' : 'tr';
      localStorage.setItem(this.LANG_KEY, this.lang);
      this.updateLanguageUI();
      this.list.renderItems();
      if (this.currentView === 'audit') this.audit.runSecurityAudit();
      if (this.currentView === 'settings' && this.settings.section === 'backups') this.history.loadTimeMachine();
      if (this.palette.isPaletteOpen()) this.palette.renderPalette();
    });

    // Auto Lock Setting (Default: 10 minutes from plan.md section 17)
    const savedAutoLock = localStorage.getItem(this.AUTOLOCK_KEY) || '10';
    this.autoLockSelect.value = savedAutoLock;
    this.autoLockSelect.addEventListener('change', () => {
      localStorage.setItem(this.AUTOLOCK_KEY, this.autoLockSelect.value);
      this.resetInactivityTimer();
    });

    // Activity tracking for auto-lock
    ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart'].forEach(evt => {
      window.addEventListener(evt, () => this.resetInactivityTimer(), { passive: true });
    });

    // Another tab changed the stored vault (possibly with a different key): lock instead of
    // continuing to write over it with stale items
    window.addEventListener('storage', (e) => {
      if (e.key === this.STORAGE_KEY && this.vaultKey) this.lockVault();
    });

    // Best-effort bridge lock when the window/tab closes so bridge.token is not left behind
    window.addEventListener('pagehide', () => {
      if (this.bridge && this.bridge.isMcpBridgeEnabled) {
        fetch('/api/bridge/lock', {
          method: 'POST',
          headers: this.apiHeaders(),
          keepalive: true
        }).catch(() => {});
      }
    });

    // Browsers refuse clipboard writes while the window is unfocused; retry a pending clear on focus
    window.addEventListener('focus', () => {
      if (this.clipboard.pendingClipboardHash !== null && this.clipboard.clipboardClearTimeout === null) {
        this.clipboard.clearClipboardIfOurs();
      }
    });

    // Keyboard Shortcuts (plan.md Section 32)
    window.addEventListener('keydown', (e) => {
      const isCmdOrCtrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Ctrl + N -> New Record (plan.md section 32)
      if (isCmdOrCtrl && key === 'n') {
        e.preventDefault();
        // Never wipe an edit that is already open in the modal
        if (this.vaultKey && !this.itemModal.classList.contains('active')) {
          this.palette.closePalette();
          this.editor.openAddModal();
        }
      }
      // Ctrl + K -> Spotlight Command Palette
      if (isCmdOrCtrl && key === 'k') {
        e.preventDefault();
        if (this.vaultKey) this.palette.togglePalette();
      }
      // Ctrl + F -> Focus Search (plan.md section 32)
      if (isCmdOrCtrl && key === 'f') {
        e.preventDefault();
        this.palette.closePalette();
        this.searchInput.focus();
        this.searchInput.select();
      }
      // Ctrl + L -> Lock Vault (plan.md section 32)
      if (isCmdOrCtrl && key === 'l') {
        e.preventDefault();
        if (this.vaultKey) this.lockVault(); // on the setup screen there is nothing to lock
      }
      // Escape -> Close hero inspector, palette, or modal
      if (e.key === 'Escape') {
        if (!this.authOverlay.classList.contains('hidden') && this.activeHeroTopic) {
          e.preventDefault();
          this.clearHeroTopic();
        } else if (this.palette.isPaletteOpen()) {
          e.preventDefault();
          this.palette.closePalette();
        } else {
          this.editor.closeModal();
        }
      }
      // ArrowDown / ArrowUp -> Navigate Master-Detail list when not typing in an input
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && this.vaultKey && this.currentView === 'vault') {
        const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
        const modalOpen = this.itemModal && this.itemModal.classList.contains('active');
        if (!modalOpen && !this.palette.isPaletteOpen() && !['input', 'textarea', 'select'].includes(tag)) {
          e.preventDefault();
          this.list.moveSelection(e.key === 'ArrowDown' ? 1 : -1);
        }
      }
    });

    if (this.btnOpenPalette) {
      this.btnOpenPalette.addEventListener('click', () => {
        if (this.vaultKey) this.palette.openPalette();
      });
    }
    if (this.paletteInput) {
      this.paletteInput.addEventListener('input', () => {
        this.palette.paletteIndex = 0;
        this.palette.renderPalette();
      });
      this.paletteInput.addEventListener('keydown', (e) => this.palette.handlePaletteKeydown(e));
    }
    if (this.commandPalette) {
      this.commandPalette.addEventListener('mousedown', (e) => {
        if (e.target === this.commandPalette) this.palette.closePalette();
      });
    }

    if (this.btnEmptyTrash) {
      this.btnEmptyTrash.addEventListener('click', () => this.list.handleEmptyTrash());
    }
    if (this.btnRefreshHistory) {
      this.btnRefreshHistory.addEventListener('click', () => this.history.loadTimeMachine());
    }
    if (this.btnClearHistory) {
      this.btnClearHistory.addEventListener('click', () => this.history.handleClearHistory());
    }

    // Lock Vault button
    this.btnLockVault.addEventListener('click', () => this.lockVault());

    // Open Add Modal
    this.btnOpenAddModal.addEventListener('click', () => this.editor.openAddModal());

    // Close Modal buttons
    document.querySelectorAll('.close-modal-btn').forEach(btn => {
      btn.addEventListener('click', () => this.editor.closeModal());
    });

    // Item Type change in Modal
    this.itemTypeSelect.addEventListener('change', () => this.editor.updateModalFieldsByType());

    // Quick Gen in Item Modal
    this.btnModalQuickGen.addEventListener('click', () => {
      const generated = VaultUtils.generatePassword();
      this.itemPassword.value = generated;
      this.itemPassword.type = 'text';
      this.audit.updatePasswordStrength(generated, this.itemStrengthFill);
      this.clipboard.copyToClipboard(generated, true);
    });

    this.itemPassword.addEventListener('input', () => {
      this.audit.updatePasswordStrength(this.itemPassword.value, this.itemStrengthFill);
    });

    if (this.itemTotp) {
      this.itemTotp.addEventListener('input', () => this.editor.handleModalTotpInput(true));
    }
    if (this.btnScanTotpQr && this.totpQrFileInput) {
      this.btnScanTotpQr.addEventListener('click', () => this.totpQrFileInput.click());
      this.totpQrFileInput.addEventListener('change', (e) => this.totp.handleTotpQrFile(e));
    }
    if (this.itemRecoveryInput) {
      this.itemRecoveryInput.addEventListener('input', () => this.editor.syncModalRecoveryPreview());
    }
    if (this.sshRole) {
      this.sshRole.addEventListener('change', () => {
        this.editor.updateSshRoleVisibility();
        this.editor.updateSshLiveMeta();
      });
    }
    if (this.sshPublicKey) {
      this.sshPublicKey.addEventListener('input', () => this.editor.updateSshLiveMeta());
    }
    if (this.sshDeployApps) {
      this.sshDeployApps.addEventListener('input', () => this.editor.updateSshLiveMeta());
    }
    if (this.agePublicKey) {
      this.agePublicKey.addEventListener('input', () => this.editor.updateAgeLiveMeta(false));
    }
    if (this.ageSecretKey) {
      this.ageSecretKey.addEventListener('input', () => this.editor.updateAgeLiveMeta(true));
    }
    if (this.btnAddEnvRow) {
      this.btnAddEnvRow.addEventListener('click', () => this.editor.appendEnvEditorRow('', '', true));
    }
    if (this.btnToggleEnvPaste && this.envPasteBox) {
      this.btnToggleEnvPaste.addEventListener('click', () => {
        this.envPasteBox.hidden = !this.envPasteBox.hidden;
        if (!this.envPasteBox.hidden && this.envPasteTextarea) this.envPasteTextarea.focus();
      });
    }
    if (this.btnApplyEnvPaste) {
      this.btnApplyEnvPaste.addEventListener('click', () => this.editor.applyPastedDotEnv());
    }

    // Save Item in Modal
    this.itemForm.addEventListener('submit', (e) => { e.preventDefault(); this.editor.handleSaveItem(); });

    // Card formatting
    this.cardNumber.addEventListener('input', (e) => {
      let val = e.target.value.replace(/\D/g, '').substring(0, 16);
      val = val.replace(/(\d{4})/g, '$1 ').trim();
      e.target.value = val;
    });

    this.cardExpiry.addEventListener('input', (e) => {
      let val = e.target.value.replace(/\D/g, '').substring(0, 4);
      if (val.length >= 3) {
        val = val.substring(0, 2) + '/' + val.substring(2, 4);
      }
      e.target.value = val;
    });

    // Generator Tab Controls (Default 20 chars from plan.md section 9)
    this.btnRegenerate.addEventListener('click', () => this.audit.handleGeneratePassword());
    this.btnCopyGenerated.addEventListener('click', () => {
      const pass = this.genPasswordDisplay.textContent;
      if (pass && pass !== GENERATOR_PLACEHOLDER) {
        this.clipboard.copyToClipboard(pass, true);
      }
    });
    this.genLengthSlider.addEventListener('input', () => {
      this.genLengthVal.textContent = `${this.genLengthSlider.value} ${this.t('chars')}`;
      this.audit.handleGeneratePassword();
    });
    [this.genOptUpper, this.genOptLower, this.genOptNumbers, this.genOptSymbols, this.genOptNoAmbiguous, this.genOptPassphrase].forEach(el => {
      el.addEventListener('change', () => this.audit.handleGeneratePassword());
    });

    // Audit Tab
    this.btnReaudit.addEventListener('click', () => this.audit.runSecurityAudit());

    this.settings.bindNavigation();
    // Settings Form & Actions
    this.changePasswordForm.addEventListener('submit', (e) => { e.preventDefault(); this.settings.handleChangeMasterPassword(); });
    this.btnExportEncrypted.addEventListener('click', () => this.settings.exportEncryptedBackup());
    this.btnTriggerImport.addEventListener('click', () => this.importFileInput.click());
    this.importFileInput.addEventListener('change', (e) => this.settings.handleImportFile(e));
    this.btnWipeVault.addEventListener('click', () => this.settings.handleWipeVault());
    if (this.btnToggleMcpBridge) {
      this.btnToggleMcpBridge.addEventListener('click', () => this.bridge.handleToggleMcpBridge());
    }
    if (this.btnQuickBridge) {
      this.btnQuickBridge.addEventListener('click', () => this.bridge.handleToggleMcpBridge());
    }
    if (this.btnBridgeApprovalApprove) {
      this.btnBridgeApprovalApprove.addEventListener('click', () => this.bridge.decideBridgeApproval('approve'));
    }
    if (this.btnBridgeApprovalDeny) {
      this.btnBridgeApprovalDeny.addEventListener('click', () => this.bridge.decideBridgeApproval('deny'));
    }
  }

  // ==========================================================================
  // Local Server & Storage Sync
  // ==========================================================================
  apiHeaders(extra = {}) {
    return { 'X-Vault-Token': this.sessionToken, ...extra };
  }

  readLocalPayload() {
    const raw = localStorage.getItem(this.STORAGE_KEY)
      || localStorage.getItem(this.COMPAT_STORAGE_KEY)
      || localStorage.getItem(this.LEGACY_STORAGE_KEY);
    if (!raw) return null;
    try {
      const payload = VaultUtils.pickVaultFields(JSON.parse(raw));
      return VaultUtils.isValidVaultPayload(payload) ? payload : null;
    } catch {
      return null;
    }
  }

  // Returns false instead of throwing when storage is full or unavailable (e.g. private mode)
  writeLocalPayload(payload) {
    try {
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch (err) {
      console.error('Writing vault to local storage failed:', err.name);
      return false;
    }
  }

  async fetchServerVault() {
    try {
      const res = await fetch('/api/vault', { headers: this.apiHeaders(), cache: 'no-store' });
      if (!res.ok) {
        this.isServerConnected = false;
        return null;
      }
      const json = await res.json();
      this.isServerConnected = true;
      if (!json.exists) return null;
      const payload = VaultUtils.pickVaultFields(json);
      return VaultUtils.isValidVaultPayload(payload) ? payload : null;
    } catch (e) {
      this.isServerConnected = false;
      return null;
    }
  }

  // Server and localStorage may diverge (e.g. a failed save); the most recently updated copy wins
  async loadLatestPayload() {
    const localPayload = this.readLocalPayload();
    const serverPayload = await this.fetchServerVault();
    const newest = VaultUtils.pickNewestPayload(serverPayload, localPayload);

    if (newest) {
      this.writeLocalPayload(newest);
      if (newest !== serverPayload) {
        await this.saveToServer(newest);
      }
    }
    return newest;
  }

  // Resolves to true when the server stored the payload
  async saveToServer(vaultPayload, { forceSnapshot = false } = {}) {
    if (!this.isServerConnected) return false;
    try {
      const extraHeaders = { 'Content-Type': 'application/json' };
      if (forceSnapshot) extraHeaders['X-Vault-Snapshot'] = 'force';
      const res = await fetch('/api/vault', {
        method: 'POST',
        headers: this.apiHeaders(extraHeaders),
        body: JSON.stringify(vaultPayload)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return true;
    } catch (e) {
      console.warn('Server sync failed, saved locally:', e.message);
      this.showToast(this.t('serverSaveFailed'), 'error');
      return false;
    }
  }

  // Resolves to true only when the server confirmed the wipe
  async wipeFromServer() {
    if (!this.isServerConnected) return false;
    try {
      const res = await fetch('/api/vault/wipe', { method: 'POST', headers: this.apiHeaders() });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return true;
    } catch (e) {
      console.warn('Server wipe failed:', e.message);
      return false;
    }
  }

  focusActiveAuthInput() {
    const isSetup = this.setupFormSection && this.setupFormSection.style.display !== 'none';
    const target = isSetup
      ? (this.setupStep2 && !this.setupStep2.hidden ? this.setupConfirmPassword : this.setupPassword)
      : this.unlockPassword;
    if (target) target.focus();
  }

  getHeroTopicMeta(topic) {
    const specs = {
      vault: { badge: 'AES-GCM · V2', route: { category: 'all' } },
      totp: { badge: 'RFC 6238 · 30s HMAC', route: { category: 'totp' } },
      ssh: { badge: 'ED25519 · AGE BECH32', route: { category: 'ssh' } },
      secrets: { badge: 'RAM INJECT · VYNK RUN', route: { category: 'env' } },
      timemachine: { badge: '50 SNAPSHOTS · DIFF', route: { view: 'settings', section: 'backups' } },
      aes: { badge: 'WEBCRYPTO · 96-BIT IV', route: { view: 'audit' } },
      pbkdf2: { badge: 'HMAC-SHA256 · 600K', route: { view: 'audit' } },
      rfc6238: { badge: 'SHA-1 / 256 / 512', route: { category: 'totp' } },
      openssh: { badge: 'RFC 4253 · BIP-173', route: { category: 'ssh' } },
      sqlite: { badge: 'NODE:SQLITE · LOCAL', route: { view: 'settings', section: 'backups' } },
      mcp: { badge: 'STDIO · MCP', route: { view: 'settings', section: 'developer' } }
    };
    return specs[topic] || null;
  }

  renderHeroInspector() {
    if (!this.heroInspector) return;
    const meta = this.activeHeroTopic ? this.getHeroTopicMeta(this.activeHeroTopic) : null;
    if (!meta) {
      this.heroInspector.hidden = true;
      return;
    }
    this.heroInspectorBadge.textContent = meta.badge;
    this.heroInspectorTitle.textContent = this.t(`topic_${this.activeHeroTopic}_title`);
    this.heroInspectorDesc.textContent = this.t(`topic_${this.activeHeroTopic}_desc`);
    this.heroInspectorRoute.textContent = meta.route ? this.t('heroOpensOnUnlock') : '';
    this.heroInspector.hidden = false;
  }

  toggleHeroTopic(topic) {
    if (this.activeHeroTopic === topic) {
      this.clearHeroTopic();
      return;
    }
    const meta = this.getHeroTopicMeta(topic);
    if (!meta) return;
    this.activeHeroTopic = topic;
    this.pendingHeroRoute = meta.route || null;
    this.heroTopicButtons.forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-hero-topic') === topic);
    });
    this.renderHeroInspector();
    this.focusActiveAuthInput();
  }

  clearHeroTopic() {
    this.activeHeroTopic = null;
    this.pendingHeroRoute = null;
    if (this.heroTopicButtons) {
      this.heroTopicButtons.forEach(btn => btn.classList.remove('active'));
    }
    if (this.heroInspector) {
      this.heroInspector.hidden = true;
    }
  }

  consumePendingHeroRoute() {
    const target = this.pendingHeroRoute;
    this.clearHeroTopic();
    if (target) {
      this.activateSidebarTarget(target);
    }
  }

  shakeAuthCard() {
    if (!this.authCard) return;
    this.authCard.classList.remove('shake');
    void this.authCard.offsetWidth;
    this.authCard.classList.add('shake');
    setTimeout(() => this.authCard.classList.remove('shake'), 500);
  }

  advanceSetupStep() {
    const pass1 = this.setupPassword.value;
    if (pass1.length < MIN_MASTER_PASSWORD_LENGTH) {
      this.shakeAuthCard();
      this.showToast(this.t('passwordTooShort'), 'error');
      this.setupPassword.focus();
      return;
    }
    if (this.setupStep1 && this.setupStep2) {
      this.setupStep1.hidden = true;
      this.setupStep2.hidden = false;
      this.setupConfirmPassword.value = '';
      setTimeout(() => this.setupConfirmPassword.focus(), 20);
    }
  }

  resetSetupStep(focusFirst = false) {
    if (this.setupStep1 && this.setupStep2) {
      this.setupStep1.hidden = false;
      this.setupStep2.hidden = true;
      this.setupConfirmPassword.value = '';
    }
    if (focusFirst && this.setupPassword) {
      setTimeout(() => this.setupPassword.focus(), 20);
    }
  }

  async checkInitialVaultState() {
    const vaultPayload = await this.loadLatestPayload();
    this.settings.updateRevertButton();

    if (!vaultPayload) {
      // First-time setup
      this.setupFormSection.style.display = 'block';
      this.unlockFormSection.style.display = 'none';
      this.resetSetupStep(false);
      this.clearHeroTopic();
    this.authOverlay.classList.remove('hidden');
      if (window.vynkDotMatrix) window.vynkDotMatrix.start();
      setTimeout(() => this.setupPassword.focus(), 160);
    } else {
      // Existing vault requires unlock
      this.setupFormSection.style.display = 'none';
      this.unlockFormSection.style.display = 'block';
      this.clearHeroTopic();
    this.authOverlay.classList.remove('hidden');
      if (window.vynkDotMatrix) window.vynkDotMatrix.start();
      setTimeout(() => this.unlockPassword.focus(), 160);
    }
  }

  async handleSetupVault() {
    if (this.isAuthBusy) return;
    this.isAuthBusy = true;
    try {
      await this.setupVaultOnce();
    } finally {
      this.isAuthBusy = false;
    }
  }

  async setupVaultOnce() {
    const pass1 = this.setupPassword.value;
    const pass2 = this.setupConfirmPassword.value;

    if (pass1.length < MIN_MASTER_PASSWORD_LENGTH) {
      this.showToast(this.t('passwordTooShort'), 'error');
      return;
    }
    if (pass1 !== pass2) {
      this.shakeAuthCard();
      this.showToast(this.t('passwordMismatch'), 'error');
      this.setupConfirmPassword.select();
      return;
    }

    try {
      // Another tab (or the server) may already hold a vault: never overwrite it from setup
      if (await this.loadLatestPayload()) {
        this.checkInitialVaultState();
        return;
      }

      // Two-tier setup (plan.md sections 12-14); the vault starts empty
      const { payload, vaultKey } = await window.cryptoEngine.createVault(pass1, []);

      const savedLocally = this.writeLocalPayload(payload);
      const savedOnServer = await this.saveToServer(payload);
      if (!savedLocally && !savedOnServer) throw new Error('VAULT_NOT_STORED');

      this.vaultKey = vaultKey;
      this.vaultItems = [];

      this.setupPassword.value = '';
      this.setupConfirmPassword.value = '';
      this.resetSetupStep(false);
      this.authOverlay.classList.add('hidden');
      if (window.vynkDotMatrix) window.vynkDotMatrix.stop();

      this.showToast(this.t('vaultUnlocked'), 'success');
      this.refreshViews();
      this.consumePendingHeroRoute();
      this.resetInactivityTimer();
    } catch (err) {
      console.error('Vault setup failed:', err.name);
      this.showToast(this.t('setupFailed'), 'error');
    }
  }

  async handleUnlockVault() {
    if (this.isAuthBusy) return;
    this.isAuthBusy = true;
    try {
      await this.unlockVaultOnce();
    } finally {
      this.isAuthBusy = false;
    }
  }

  async unlockVaultOnce() {
    const masterPass = this.unlockPassword.value;
    if (!masterPass) return;

    const vaultPayload = await this.loadLatestPayload();
    if (!vaultPayload) {
      this.checkInitialVaultState();
      return;
    }

    try {
      const unlockResult = await window.cryptoEngine.unlockVault(vaultPayload, masterPass);
      const vaultKey = unlockResult.needsUpgrade
        ? await this.upgradeVaultFormat(vaultPayload, masterPass, unlockResult)
        : unlockResult.vaultKey;

      this.vaultKey = vaultKey;
      const rawItems = unlockResult.items || [];
      const purgedItems = VaultUtils.purgeExpiredTrash(rawItems);
      this.vaultItems = purgedItems;
      if (purgedItems.length !== rawItems.length) {
        this.saveCurrentItemsToStorage();
      }

      this.unlockPassword.value = '';
      this.authOverlay.classList.add('hidden');
      if (window.vynkDotMatrix) window.vynkDotMatrix.stop();
      this.showToast(this.t('vaultUnlocked'), 'success');

      this.refreshViews();
      this.consumePendingHeroRoute();
      this.resetInactivityTimer();
    } catch (err) {
      this.authCard.classList.add('shake');
      setTimeout(() => this.authCard.classList.remove('shake'), 500);
      this.showToast(this.t('wrongPassword'), 'error');
      this.unlockPassword.select();
    }
  }

  // Older vaults (v1 or weaker KDF) are migrated transparently right after a successful unlock
  async upgradeVaultFormat(vaultPayload, masterPass, unlockResult) {
    try {
      const upgraded = await window.cryptoEngine.upgradeVault(vaultPayload, masterPass, unlockResult.items);
      this.writeLocalPayload(upgraded.payload);
      await this.saveToServer(upgraded.payload);
      return upgraded.vaultKey;
    } catch (err) {
      console.warn('Vault format upgrade failed, continuing with the existing format:', err.name);
      return unlockResult.vaultKey;
    }
  }

  lockVault() {
    this.vaultKey = null;
    this.vaultItems = [];
    this.bridge.disableMcpBridgeQuietly();
    if (this.inactivityTimer) {
      clearTimeout(this.inactivityTimer);
      this.inactivityTimer = null;
    }
    this.clearSensitiveUi();
    this.clipboard.flushPendingClipboardClear();
    this.settings.updateRevertButton();

    this.clearHeroTopic();
    this.authOverlay.classList.remove('hidden');
    if (window.vynkDotMatrix) window.vynkDotMatrix.start();
    this.unlockFormSection.style.display = 'block';
    this.setupFormSection.style.display = 'none';
    this.unlockPassword.value = '';
    this.showToast(this.t('vaultLocked'), 'info');
    setTimeout(() => this.unlockPassword.focus(), 160);
  }

  // Removes every trace of decrypted data from the DOM (plan.md section 19)
  clearSensitiveUi() {
    this.totp.stopTotpTicker();
    this.totp.disposeTotpWidgets();
    this.palette.closePalette();
    this.editor.closeModal();
    this.settings.resetOptions.open = false;
    this.list.selectedItemId = null;
    this.list.lastFilteredIds = [];
    this.itemsGrid.replaceChildren();
    if (this.itemDetailPane) this.itemDetailPane.replaceChildren();
    this.auditIssuesList.replaceChildren();
    if (this.timeMachineList) this.timeMachineList.replaceChildren();
    if (this.tagPillsContainer) this.tagPillsContainer.replaceChildren();
    this.history.tmOpenId = null;
    this.selectedTag = '';
    this.bridge.hideBridgeApproval();
    this.bridge.currentBridgeApproval = null;
    if (this.bridgeApprovalRecord) this.bridgeApprovalRecord.textContent = '';
    if (this.bridgeApprovalKeys) this.bridgeApprovalKeys.replaceChildren();
    this.genPasswordDisplay.textContent = GENERATOR_PLACEHOLDER;
    [this.statTotalItems, this.statWeakCount, this.statReusedCount, this.statStrongCount, this.statTotpCount]
      .filter(Boolean)
      .forEach(el => { el.textContent = '0'; });
    this.currentMasterPass.value = '';
    this.newMasterPass.value = '';
    this.searchInput.value = '';
    this.searchQuery = '';
    this.list.updateCounts();
  }

  resetInactivityTimer() {
    if (this.inactivityTimer) clearTimeout(this.inactivityTimer);
    this.inactivityTimer = null;
    const minutes = parseInt(this.autoLockSelect.value, 10);
    if (minutes > 0 && this.vaultKey) {
      this.inactivityTimer = setTimeout(() => {
        this.lockVault();
      }, minutes * 60 * 1000);
    }
  }

  // ==========================================================================
  // Vault Items Persistence & Rendering
  // ==========================================================================
  // Every read-modify-write of the stored payload runs through this queue, so an older
  // snapshot can never land after a newer one (saves are fired without awaiting)
  enqueueVaultWrite(task) {
    const run = this.writeQueue.then(task);
    this.writeQueue = run.catch(() => {});
    return run;
  }

  // Resolves to true when the encrypted vault was written to this browser's storage
  saveCurrentItemsToStorage({ forceSnapshot = false } = {}) {
    // Snapshot now: a lock right after an edit must not drop the pending save
    const items = this.vaultItems;
    const vaultKey = this.vaultKey;
    if (!vaultKey) return Promise.resolve(false);

    return this.enqueueVaultWrite(async () => {
      try {
        const vaultPayload = this.readLocalPayload();
        if (!vaultPayload) throw new Error('VAULT_PAYLOAD_MISSING');
        const updatedPayload = await window.cryptoEngine.saveVaultItems(items, vaultKey, vaultPayload);

        const savedLocally = this.writeLocalPayload(updatedPayload);
        await this.saveToServer(updatedPayload, { forceSnapshot }); // mirror even if local storage is full
        if (!savedLocally) throw new Error('LOCAL_WRITE_FAILED');
        return true;
      } catch (err) {
        console.error('Saving vault failed:', err.message);
        this.showToast(this.t('saveFailed'), 'error');
        return false;
      }
    });
  }

  // Applies an item list change, persists it and rolls the in-memory list back if saving fails
  async commitItems(nextItems, options = {}) {
    const previousItems = this.vaultItems;
    this.vaultItems = nextItems;
    this.refreshViews();

    const saved = await this.saveCurrentItemsToStorage(options);
    if (saved && this.bridge.isMcpBridgeEnabled && this.vaultKey) {
      this.bridge.pushMcpBridgeItems();
    }
    // Skip the rollback if the list changed meanwhile (newer edit or a lock)
    if (!saved && this.vaultItems === nextItems) {
      this.vaultItems = previousItems;
      this.refreshViews();
    }
    return saved;
  }

  // Re-renders everything that shows vault data for the current view
  refreshViews() {
    this.list.renderItems();
    if (this.currentView === 'audit') this.audit.runSecurityAudit();
    if (this.currentView === 'settings' && this.settings.section === 'backups') this.history.loadTimeMachine();
    if (this.currentView === 'generator' && this.genPasswordDisplay.textContent === GENERATOR_PLACEHOLDER) {
      this.audit.handleGeneratePassword();
    }
  }

  activeItems() {
    return this.vaultItems.filter(i => !VaultUtils.isTrashed(i));
  }

  trashedItems() {
    return this.vaultItems.filter(i => VaultUtils.isTrashed(i));
  }

  // ==========================================================================
  // Views & UI Utilities
  // ==========================================================================
  switchView(viewName, section) {
    this.currentView = viewName;
    document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));

    if (viewName === 'vault') {
      this.viewVault.classList.add('active');
    } else if (viewName === 'audit') {
      this.viewAudit.classList.add('active');
      this.audit.runSecurityAudit();
    } else if (viewName === 'generator') {
      this.viewGenerator.classList.add('active');
      this.audit.handleGeneratePassword();
    } else if (viewName === 'settings') {
      this.viewSettings.classList.add('active');
      this.settings.showSection(section);
    }
  }

  activateSidebarTarget({ category = null, view = null, section }) {
    this.navItems.forEach(n => {
      const matchCat = category && n.getAttribute('data-category') === category;
      const matchView = view && n.getAttribute('data-view') === view;
      n.classList.toggle('active', Boolean(matchCat || matchView));
    });
    if (category) {
      this.currentCategory = category;
      this.selectedTag = '';
      this.switchView('vault');
      this.list.renderItems();
    } else if (view) {
      this.switchView(view, section);
    }
  }

  showToast(message, type = 'info', action = null) {
    let dismissed = false;
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      toast.style.transition = 'all 0.3s ease';
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(100%)';
      setTimeout(() => toast.remove(), 300);
    };

    let actionBtn = null;
    if (action && action.label && typeof action.onClick === 'function') {
      actionBtn = createEl('button', { type: 'button', className: 'toast-action', text: action.label });
      actionBtn.addEventListener('click', () => {
        dismiss();
        action.onClick();
      });
    }

    const toast = createEl('div', { className: 'toast' }, [
      createIcon(ICONS[type] || ICONS.info),
      createEl('span', { text: message, style: 'flex: 1;' }),
      actionBtn,
      createEl('div', { className: 'toast-progress' })
    ]);

    this.toastContainer.appendChild(toast);
    setTimeout(dismiss, actionBtn ? 6000 : 4000);
  }

  updateLanguageUI() {
    if (window.VynkStaticI18n) window.VynkStaticI18n.apply(this.lang);
    document.title = this.t('appTitle');
    this.txtLangBadge.textContent = this.lang.toUpperCase();
    if (this.txtHeroLang) this.txtHeroLang.textContent = this.lang.toUpperCase();

    const elMap = {
      txtSetupKicker: 'setupKicker',
      txtSetupTitle: 'setupTitle',
      txtSetupDesc: 'setupDesc',
      txtBtnSetupNext: 'btnSetupNext',
      txtBtnCreate: 'btnCreateVault',
      txtSetupWarning: 'setupWarning',
      txtUnlockKicker: 'unlockKicker',
      txtUnlockTitle: 'unlockTitle',
      txtUnlockDesc: 'unlockDesc',
      txtBtnUnlock: 'btnUnlockVault',
      btnResetVaultPrompt: 'btnResetVault',
      btnRevertRestore: 'btnRevertVault',
      txtHeroDockVault: 'heroDockVault',
      txtHeroDockTotp: 'heroDockTotp',
      txtHeroDockSsh: 'heroDockSsh',
      txtHeroDockSecrets: 'heroDockSecrets',
      txtHeroDockTm: 'heroDockTm',
      txtHeroProtoMcp: 'heroProtoMcp',
      navSecVault: 'vaultCategories',
      navSecTools: 'securityTools',
      navAll: 'all',
      navLogins: 'logins',
      navTotp: 'totpNav',
      navSsh: 'sshNav',
      navEnv: 'envNav',
      navCards: 'cards',
      navNotes: 'notes',
      navApis: 'apis',
      navFavorites: 'favorites',
      navTrash: 'trash',
      navAudit: 'audit',
      navGen: 'generator',
      navSettings: 'settings',
      tabVault: 'heroDockVault',
      tabBackups: 'backups',
      tabDeveloper: 'developer',
      txtDangerTitle: 'btnResetVault',
      txtBtnNewItem: 'newItem',
      btnEmptyTrash: 'emptyTrash',
      txtStatTotal: 'totalItems',
      txtStatWeak: 'weakPasswords',
      txtStatReused: 'reusedPasswords',
      txtStatStrong: 'strongPasswords',
      txtStatTotp: 'totpProtected',
      lblItemTotp: 'lblItemTotp',
      lblItemTags: 'lblItemTags',
      btnScanTotpQr: 'scanQrBtn',
      txtTimeMachineTitle: 'tmTitle',
      txtTimeMachineDesc: 'tmDesc',
      btnRefreshHistory: 'tmRefresh',
      btnClearHistory: 'tmClear',
      txtMcpBridgeTitle: 'mcpBridgeTitle',
      txtMcpBridgeDesc: 'mcpBridgeDesc',
      lblEnvBridgeExposed: 'envBridgeExposedLabel',
      txtBridgeApprovalTitle: 'bridgeApprovalTitle',
      txtBridgeApprovalDesc: 'bridgeApprovalDesc',
      txtBridgeApprovalNote: 'bridgeApprovalNote',
      btnBridgeApprovalApprove: 'bridgeApprovalApproveBtn',
      btnBridgeApprovalDeny: 'bridgeApprovalDenyBtn',
      txtAutoLockTitle: 'autoLockTitle',
      txtAutoLockDesc: 'autoLockDesc',
      txtPassLength: 'passLength'
    };

    Object.entries(elMap).forEach(([id, key]) => {
      const el = document.getElementById(id);
      if (el) el.textContent = this.t(key);
    });

    this.renderHeroInspector();
    this.bridge.updateMcpBridgeUi();
    if (this.setupPassword) this.setupPassword.placeholder = this.t('setupPassPlaceholder');
    if (this.setupConfirmPassword) this.setupConfirmPassword.placeholder = this.t('setupConfirmPlaceholder');
    if (this.unlockPassword) this.unlockPassword.placeholder = this.t('unlockPassPlaceholder');
    this.searchInput.placeholder = this.t('searchPlaceholder');
    if (this.paletteInput) this.paletteInput.placeholder = this.t('palettePlaceholder');
  }
}

// Instantiate on DOMContentLoaded
window.addEventListener('DOMContentLoaded', () => {
  window.vynkApp = new VynkApp();
});
