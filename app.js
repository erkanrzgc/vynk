/**
 * Vynk - Main Application Logic & UI Controller
 * Full Alignment with plan.md Architecture:
 * - Two-Tier KEK + Vault Key support
 * - Local Server Sync (SQLite backend, session-token protected) + localStorage fallback (newest wins)
 * - User data is rendered with textContent only (no HTML injection)
 * - Locking wipes decrypted items, rendered cards, form fields and pending clipboard data
 * - Keyboard shortcuts: Ctrl+N (New), Ctrl+F/Ctrl+K (Search), Ctrl+L (Lock)
 * - 10-minute auto-lock default, 30-second clipboard clear default
 * - Clean, non-technical error messages
 * - Light / Dark Theme toggle
 */

// ==========================================================================
// Localizations (TR & EN)
// ==========================================================================
const I18N = {
  tr: {
    appTitle: 'vynk — Sıfır Bilgi Yerel Parola ve Sır Yöneticisi',
    setupKicker: 'Hiçbir Sır',
    setupTitle: 'Dışarı Çıkmaz.',
    setupDesc: 'Bulut yok, hesap yok, izleme yok. Yerel kasanı mühürlemek için bir ana parola belirle.',
    setupPassPlaceholder: 'Ana parola belirle (12+ karakter)',
    setupConfirmPlaceholder: 'Ana parolayı tekrar gir',
    btnSetupNext: 'İleri',
    btnCreateVault: 'Mühürle',
    setupWarning: 'Sıfır bilgi mimarisi — ana parolanı unutursan kasa kurtarılamaz.',
    unlockKicker: 'Tüm Sırların',
    unlockTitle: 'Kendi Elinde.',
    unlockDesc: 'Bulut yok, hesap yok, izleme yok. Devam etmek için ana parolanı gir.',
    unlockPassPlaceholder: 'Ana parolanı gir...',
    btnUnlockVault: 'Aç',
    btnResetVault: 'Kasayı Sıfırla',
    btnRevertVault: 'Yedek Öncesi Kasaya Geri Dön',
    heroDockVault: 'Kasa',
    heroDockTotp: 'Doğrulayıcı',
    heroDockSsh: 'SSH & Anahtar',
    heroDockSecrets: 'Sırlar',
    heroDockTm: 'Zaman Makinesi',
    heroProtoMcp: 'MCP Köprüsü',
    heroOpensOnUnlock: '✓ Açılışta buraya geçilir',
    topic_vault_title: 'Sıfır Bilgi Yerel Kasa',
    topic_vault_desc: 'Parolalar, kartlar, API anahtarları ve güvenli notlar tek bir şifreli yerel kasada tutulur.',
    topic_totp_title: 'Canlı 2FA Doğrulayıcı',
    topic_totp_desc: '30 saniyelik RFC 6238 TOTP kodları, QR okuyucu ve tek kullanımlık kurtarma kodu takibi.',
    topic_ssh_title: 'OpenSSH & age Anahtar Kasası',
    topic_ssh_desc: 'RFC 4253 SHA256 parmak izi doğrulama, kısıtlı authorized_keys üretimi ve Bech32 age anahtarları.',
    topic_secrets_title: 'Uygulama & Sunucu Sırları',
    topic_secrets_desc: 'Proje ortam değişkenlerini şifreli saklayın; vynk run ile diske yazmadan doğrudan RAM\'e enjekte edin.',
    topic_timemachine_title: 'Şifreli Zaman Makinesi',
    topic_timemachine_desc: 'Her değişiklik öncesi önceki şifreli sürüm yedeklenir; farkları inceleyip tek tıkla geri dönebilirsiniz.',
    topic_aes_title: 'İki Katmanlı AES-256-GCM Zarfı',
    topic_aes_desc: 'Veri şifreleme anahtarı (DEK) rastgele üretilir ve KEK ile sarılır; her kayıtta taze 96-bit IV kullanılır.',
    topic_pbkdf2_title: '600.000 İterasyonlu Anahtar Türetme',
    topic_pbkdf2_desc: 'OWASP önerisi doğrultusunda WebCrypto PBKDF2-HMAC-SHA256 ile kaba kuvvet saldırılarına karşı koruma.',
    topic_rfc6238_title: 'Donanım Bağımsız TOTP Motoru',
    topic_rfc6238_desc: 'SHA-1, SHA-256 ve SHA-512 algoritmalarını destekleyen yerleşik çevrimdışı HMAC zamanlayıcı.',
    topic_openssh_title: 'Kriptografik Tel Formatı Doğrulama',
    topic_openssh_desc: 'Ed25519, RSA ve ECDSA açık anahtarlarının ikili tel başlıklarını ve age Bech32 sağlama toplamlarını denetler.',
    topic_sqlite_title: 'Yerleşik SQLite & Anlık Görüntüler',
    topic_sqlite_desc: 'Harici bağımlılık olmadan node:sqlite üzerinde yalnızca şifreli ciphertext blokları saklanır.',
    topic_mcp_title: 'Sıfır-Sızıntılı AI & CLI Köprüsü',
    topic_mcp_desc: 'Yapay zeka ajanları gizli değerleri asla görmeden projelere sırları kör (blind) olarak enjekte eder; kilitlenince RAM\'den silinir.',
    vaultCategories: 'KASA KATEGORİLERİ',
    securityTools: 'GÜVENLİK & ARAÇLAR',
    all: 'Tüm Öğeler',
    logins: 'Giriş Bilgileri',
    totpNav: '2FA Kodları',
    totpDesc: 'Canlı iki aşamalı doğrulama (TOTP) kodlarınız ve sayaçları',
    sshNav: 'SSH & age Anahtarları',
    sshDesc: 'Sunucu ve dağıtım SSH anahtarları, SHA256 parmak izleri ve age şifreleme anahtarları',
    envNav: 'Ortam (.env)',
    envDesc: 'Uygulama ortam değişkenleri (.env), yapılandırma dosyaları ve servis sırları',
    cards: 'Kredi Kartları',
    notes: 'Güvenli Notlar',
    apis: 'API & Gizli Anahtarlar',
    favorites: 'Favoriler',
    audit: 'Güvenlik Denetimi',
    generator: 'Parola Üretici',
    settings: 'Ayarlar & Yedek',
    searchPlaceholder: 'Kasa içinde ara... (Ctrl + F)',
    newItem: 'Yeni Ekle',
    emptyVault: 'Henüz bu kategoride kayıtlı bir öğe yok.',
    emptyVaultSub: 'Yeni bir parola veya bilgi eklemek için yukarıdaki "+ Yeni Ekle" (Ctrl + N) butonuna tıklayın.',
    copied: 'Kopyalandı!',
    copiedWithClear: 'Panoya kopyalandı! (30 sn sonra temizlenecek)',
    totpCopied: '2FA kodu panoya kopyalandı! (30 sn sonra temizlenecek)',
    invalidTotp: 'Geçersiz 2FA anahtarı! Base32 kodu veya otpauth://totp/... bağlantısı girin.',
    totpPreviewInvalid: 'Geçersiz 2FA anahtarı (Base32 veya otpauth://totp/... bekleniyor)',
    totpQrLoaded: 'QR kodundan 2FA anahtarı başarıyla okundu!',
    totpQrFailed: 'Görselde geçerli bir 2FA QR kodu bulunamadı.',
    lblItemTotp: '2FA / Authenticator Anahtarı (TOTP)',
    lblItemTags: 'Etiketler',
    allTags: 'Tümü',
    scanQrBtn: '📷 QR Görseli Oku',
    copyBtn: 'Kopyala',
    showBtn: 'Göster',
    hideBtn: 'Gizle',
    wrongPassword: 'Kasayı açamadık. Ana şifrenizi kontrol edin.',
    vaultUnlocked: 'Kasa başarıyla açıldı.',
    vaultLocked: 'Kasa kilitlendi.',
    vaultSaved: 'Kasa güncellendi.',
    itemSaved: 'Öğe başarıyla kaydedildi.',
    itemDeleted: 'Öğe silindi.',
    confirmDelete: 'Bu öğeyi silmek istediğinizden emin misiniz?',
    confirmWipe: 'DİKKAT! Tüm kasa verileriniz kalıcı olarak silinecek. Emin misiniz?',
    wipeDone: 'Tüm veriler temizlendi ve kasa sıfırlandı.',
    passwordChanged: 'Ana parola başarıyla güncellendi!',
    passwordMismatch: 'Parolalar eşleşmiyor!',
    passwordTooShort: 'Ana parola en az 12 karakter olmalıdır! Akılda kalıcı birkaç kelime iyi bir seçimdir.',
    auditScoreLabel: 'PUAN',
    excellentSecurity: 'Mükemmel Kasa Güvenliği',
    goodSecurity: 'İyi Kasa Güvenliği',
    fairSecurity: 'Orta Düzey Güvenlik',
    poorSecurity: 'Riskli / Zayıf Güvenlik',
    totalItems: 'Toplam Öğe',
    weakPasswords: 'Zayıf Parola',
    reusedPasswords: 'Tekrarlanan Parola',
    strongPasswords: 'Güçlü Parola',
    totpProtected: '2FA Korumalı',
    issuesTitle: 'Düzeltilmesi Önerilenler',
    noIssues: 'Tebrikler! Hiçbir güvenlik açığı veya zayıf parola tespit edilmedi.',
    weakAlert: 'Zayıf parola tespit edildi.',
    reusedAlert: 'Bu parola birden fazla hesapta kullanılıyor.',
    missingTotpAlert: 'İki aşamalı doğrulama (2FA) eklenmemiş.',
    lowRecoveryAlert: 'Yalnızca {rem}/{tot} tek kullanımlık kurtarma kodu kaldı (yeniden TOTP tanımlayın).',
    badAgeKeyAlert: 'Kayıtlı age anahtarının Bech32 sağlama toplamı geçersiz!',
    fixNow: 'Düzelt',
    addTotpNow: '+ 2FA Ekle',
    sshFpCopied: 'SSH SHA256 parmak izi kopyalandı!',
    kadranAuthKeyCopied: 'Zorlanmış komutlu authorized_keys satırı kopyalandı!',
    sshInvalidPub: 'Geçersiz OpenSSH açık anahtarı (RFC 4253 tel formatı doğrulanamadı).',
    sshInvalidDeployScope: 'Geçersiz dağıtım kapsamı! Küçük harf uygulama adlarını virgülle ayırın (ör. site, api).',
    ageValidBoth: '✓ age açık ve gizli anahtarları (Bech32) doğrulandı.',
    ageValidSec: '✓ AGE-SECRET-KEY Bech32 sağlama toplamı doğrulandı.',
    ageValidPub: '✓ age1 açık anahtar Bech32 sağlama toplamı doğrulandı.',
    ageInvalid: 'Geçersiz age anahtarı! Bech32 sağlama toplamı veya büyük/küçük harf hatalı.',
    copyFpBtn: 'SHA256 Kopyala',
    copyKadranAuthBtn: 'authorized_keys Kopyala',
    envCopied: '.env içeriği panoya kopyalandı! (30 sn sonra temizlenecek)',
    envNamesCopied: 'Değişken adları kopyalandı!',
    vynkRunCopied: 'vynk run komutu panoya kopyalandı!',
    envParsedToast: '{n} ortam değişkeni ayrıştırıldı.',
    envEmptyToast: 'Geçerli KEY=VALUE satırı bulunamadı.',
    hexGenerated: '32-byte (64 hex) kriptografik token üretildi!',
    recoverySummary: 'Tek Kullanımlık Kurtarma Kodları ({rem}/{tot} kalan)',
    recoverySummaryEmpty: 'Tek Kullanımlık Kurtarma Kodları (2FA)',
    recoveryBadge: 'Kurtarma: {rem}/{tot}',
    useCodeBtn: 'Kullan',
    unmarkCodeBtn: 'Geri Al',
    recoveryUsedToast: 'Kurtarma kodu kopyalandı ve kullanıldı işaretlendi! (30 sn sonra temizlenecek)',
    mcpBridgeTitle: '🔌 MCP & CLI Köprüsü',
    mcpBridgeDesc: 'Açıkken yerel vynk CLI ve MCP sunucusu yalnızca köprüye açtığınız .env kayıtlarının değerlerini isteyebilir; her istekte kısa ömürlü, tek kullanımlık onay sorulur. Kasa kilitlendiğinde RAM\'den silinir.',
    mcpBridgeOffBadge: 'KAPALI',
    mcpBridgeOnBadge: 'AKTİF (RAM)',
    mcpBridgeEnableBtn: 'Köprüyü Etkinleştir (Kilitlenene Kadar)',
    mcpBridgeDisableBtn: 'Köprüyü Kapat',
    mcpBridgeEnabledToast: 'MCP & CLI Köprüsü aktif! Değer isteklerinde onay ekranı açılır.',
    mcpBridgeDisabledToast: 'MCP & CLI Köprüsü kapatıldı.',
    mcpBridgeOfflineToast: 'Köprü için yerel Vynk sunucusu çalışıyor olmalı.',
    envBridgeExposedLabel: 'Köprüye aç (MCP/CLI yalnızca bu .env kaydının değerlerini isteyebilir; her istekte tek kullanımlık onay sorulur)',
    bridgeApprovalTitle: 'Köprü Değer İsteği Onayı',
    bridgeApprovalDesc: 'Yerel bir araç (MCP/CLI) aşağıdaki .env kaydının değerlerini istiyor. Değerler yalnızca bu tek istek için verilir ve yapay zekâ çıktısına yazılmaz.',
    bridgeApprovalNote: 'Bu onay tek kullanımlıktır ve kısa süre içinde kendiliğinden sona erer. Tanımadığınız bir istekse reddedin.',
    bridgeApprovalApproveBtn: 'Onayla (Tek Kullanımlık)',
    bridgeApprovalDenyBtn: 'Reddet',
    bridgeApprovalRecordLabel: 'Kayıt: {title}',
    bridgeApprovalRecordMeta: 'Kayıt: {title} • Uygulama: {app}',
    bridgeApprovalRecordServerOnly: 'Kayıt: {title} • Sunucu: {server}',
    bridgeApprovalRecordMetaFull: 'Kayıt: {title} • Uygulama: {app} • Sunucu: {server}',
    bridgeApprovalKeysLabel: 'İstenen değişkenler:',
    bridgeApprovalApprovedToast: 'Köprü isteği onaylandı; değerler tek kullanımlık olarak iletildi.',
    bridgeApprovalDeniedToast: 'Köprü isteği reddedildi.',
    bridgeApprovalExpiredToast: 'Köprü onay isteği artık geçerli değil.',
    cmdHexCopy: '32-byte Hex Token üret ve kopyala (openssl rand -hex 32)',
    cmdSshView: 'SSH & age anahtarlarını göster',
    cmdEnvView: 'Uygulama ortamlarını (.env) göster',
    hintCopyFp: 'SHA256 kopyala',
    hintCopyAge: 'age gizli anahtar',
    hintCopyEnv: '.env kopyala',
    hintCopyAuthKey: 'authorized_keys',
    exportEncSuccess: 'Şifreli yedek dosyası indirildi.',
    importSuccess: 'Öğeler kasaya başarıyla aktarıldı!',
    importError: 'Dosya okunamadı veya format geçersiz.',
    restoreConfirm: 'Bu yedek mevcut kasanızın yerine geçecek. Devam edilsin mi?',
    restoreDone: 'Yedek yüklendi. Yedeğin ana parolasıyla kasayı açın.',
    setupFailed: 'Kasa oluşturulamadı. Lütfen tekrar deneyin.',
    serverSaveFailed: 'Yerel sunucuya kaydedilemedi; değişiklikler bu tarayıcıda saklandı. Sayfayı yenileyin.',
    copyFailed: 'Panoya kopyalama başarısız!',
    titleRequired: 'Lütfen bir başlık girin!',
    saveFailed: 'Kayıt sırasında bir hata oluştu.',
    wipeFailed: 'Yerel sunucuya ulaşılamadı; kasa silinmedi. Uygulamayı yeniden başlatıp tekrar deneyin.',
    upgradeRequired: 'Kasa formatı güncellenemedi. Kasayı kilitleyip tekrar açın, sonra yeniden deneyin.',
    revertConfirm: 'Yedek yüklenmeden önceki kasa geri getirilsin mi? Şu anki kasa bunun yerine geçecek.',
    revertDone: 'Önceki kasa geri yüklendi. Onun ana parolasıyla açın.',
    trash: 'Çöp Kutusu',
    trashDesc: 'Silinen öğeler 30 gün burada bekler, sonra kalıcı olarak silinir',
    movedToTrash: 'Öğe çöp kutusuna taşındı.',
    undo: 'Geri Al',
    restored: 'Öğe geri yüklendi.',
    restoreBtn: 'Geri Yükle',
    deleteForever: 'Kalıcı Sil',
    confirmDeleteForever: 'Bu öğe kalıcı olarak silinecek ve geri getirilemeyecek. Emin misiniz?',
    emptyTrash: 'Çöpü Boşalt',
    confirmEmptyTrash: 'Çöp kutusundaki tüm öğeler kalıcı olarak silinecek. Emin misiniz?',
    trashEmptied: 'Çöp kutusu boşaltıldı.',
    trashEmpty: 'Çöp kutusu boş.',
    trashEmptySub: 'Silinen öğeler 30 gün boyunca burada saklanır.',
    daysLeft: '{n} gün kaldı',
    passwordHistory: 'Parola Geçmişi ({n})',
    reusedOldPassword: 'Bilgi: Bu parolayı bu hesapta daha önce de kullanmıştınız.',
    palettePlaceholder: 'Kayıt ara veya komut yaz...',
    paletteItems: 'Kayıtlar',
    paletteRecent: 'Favoriler & Son Kullanılanlar',
    paletteCommands: 'Hızlı Komutlar',
    paletteNoResults: 'Eşleşen kayıt veya komut bulunamadı.',
    hintNavigate: 'gezin',
    hintClose: 'kapat',
    hintRun: 'Çalıştır',
    hintCopyPass: 'Parola kopyala',
    hintCopyUser: 'Kullanıcı adı',
    hintCopyTotp: '2FA kodu',
    hintCopyCard: 'Kart no kopyala',
    hintCopySecret: 'Gizli anahtar kopyala',
    hintCopyKey: 'API anahtarı kopyala',
    hintEdit: 'Düzenle',
    hintOpen: 'Aç',
    cmdNewItem: 'Yeni kayıt ekle',
    cmdLock: 'Kasayı kilitle',
    cmdGenCopy: 'Güçlü parola üret ve panoya kopyala',
    cmdGenerator: 'Parola üreticiyi aç',
    cmdAudit: 'Güvenlik denetimini aç',
    cmdAll: 'Tüm öğeleri göster',
    cmdTotp: '2FA kodlarını göster',
    cmdFavorites: 'Favorileri göster',
    cmdTrash: 'Çöp kutusunu aç',
    cmdSettings: 'Ayarlar & yedekleme',
    cmdTimeMachine: 'Zaman makinesini aç',
    cmdTheme: 'Temayı değiştir (Açık / Koyu)',
    cmdLang: 'Dili değiştir (TR / EN)',
    cmdBackup: 'Şifreli yedek indir',
    tmTitle: '🕰️ Zaman Makinesi',
    tmDesc: 'Kasanın önceki sürümleri bu bilgisayarda şifreli olarak saklanır. Bir sürümü inceleyin, nelerin değişeceğini görün ve tek tıkla geri dönün.',
    tmRefresh: 'Yenile',
    tmClear: 'Geçmişi Temizle',
    tmEmpty: 'Henüz kayıtlı bir önceki sürüm yok. Kasada değişiklik yaptıkça burada görünecek.',
    tmOffline: 'Zaman makinesi için yerel sunucu bağlantısı gereklidir.',
    tmInspect: 'İncele',
    tmHide: 'Gizle',
    tmRestore: 'Bu sürüme geri dön',
    tmAdded: '+{n} geri gelecek',
    tmRemoved: '-{n} kaldırılacak',
    tmChanged: '~{n} değişecek',
    tmItems: '{n} kayıt',
    tmMore: '… ve {n} değişiklik daha',
    tmIdentical: 'Bu sürüm mevcut kasanızla birebir aynı.',
    tmForeign: 'Bu sürüm farklı bir kasa anahtarıyla şifrelenmiş (ör. yedek yükleme öncesi).',
    tmConfirmRestore: 'Kasa seçilen sürüme döndürülecek (mevcut durum da zaman makinesine yedeklenir). Devam edilsin mi?',
    tmRestored: 'Kasa seçilen sürüme başarıyla döndürüldü!',
    tmConfirmClear: 'Tüm önceki sürümler kalıcı olarak silinecek (mevcut kasanız etkilenmez). Emin misiniz?',
    tmCleared: 'Zaman makinesi geçmişi temizlendi.',
    tmLoadFailed: 'Sürüm geçmişi yüklenemedi.',
    passLength: 'Parola Uzunluğu',
    chars: 'Karakter'
  },
  en: {
    appTitle: 'vynk — Zero-Knowledge Local Password & Secrets Manager',
    setupKicker: 'Nothing Leaves',
    setupTitle: 'This Machine.',
    setupDesc: 'No cloud, no accounts, no telemetry. Choose a master password to seal your local vault.',
    setupPassPlaceholder: 'Choose master password (12+ chars)',
    setupConfirmPlaceholder: 'Confirm master password',
    btnSetupNext: 'Next',
    btnCreateVault: 'Seal',
    setupWarning: 'Zero-knowledge vault — if lost, your master password cannot be recovered.',
    unlockKicker: 'Every Secret',
    unlockTitle: 'In Your Hands.',
    unlockDesc: 'No cloud, no accounts, no telemetry. Enter your master password to unlock.',
    unlockPassPlaceholder: 'Enter master password...',
    btnUnlockVault: 'Unlock',
    btnResetVault: 'Reset Vault',
    btnRevertVault: 'Revert to Pre-Restore Vault',
    heroDockVault: 'Vault',
    heroDockTotp: 'Authenticator',
    heroDockSsh: 'SSH & Keys',
    heroDockSecrets: 'Secrets',
    heroDockTm: 'Time Machine',
    heroProtoMcp: 'MCP Bridge',
    heroOpensOnUnlock: '✓ Opens directly on unlock',
    topic_vault_title: 'Zero-Knowledge Local Vault',
    topic_vault_desc: 'Logins, cards, API tokens, and secure notes sealed locally inside a two-tier encrypted vault.',
    topic_totp_title: 'Live 2FA Authenticator',
    topic_totp_desc: 'Real-time 30s RFC 6238 codes, offline QR image scanner, and single-use recovery code tracking.',
    topic_ssh_title: 'OpenSSH & age Keyring',
    topic_ssh_desc: 'Exact RFC 4253 SHA256 fingerprint verification, scoped authorized_keys builder, and Bech32 age keys.',
    topic_secrets_title: 'Runtime & Project Secrets',
    topic_secrets_desc: 'Store project configuration secrets encrypted and inject them straight into child-process RAM via vynk run.',
    topic_timemachine_title: 'Encrypted Time Machine',
    topic_timemachine_desc: 'Rolling encrypted snapshots let you diff item-level changes and roll back to any point in one click.',
    topic_aes_title: 'Two-Tier AES-256-GCM Envelope',
    topic_aes_desc: 'A non-extractable random Vault Key encrypts records with a fresh 96-bit IV on every save.',
    topic_pbkdf2_title: '600,000-Iteration Key Derivation',
    topic_pbkdf2_desc: 'OWASP-grade WebCrypto PBKDF2-HMAC-SHA256 hardens your master password against offline brute force.',
    topic_rfc6238_title: 'Native WebCrypto TOTP Engine',
    topic_rfc6238_desc: 'Offline HMAC-SHA1, SHA-256, and SHA-512 time-step generator verified against RFC 6238 vectors.',
    topic_openssh_title: 'Wire-Format Key Verification',
    topic_openssh_desc: 'Validates Ed25519, RSA, and ECDSA binary wire headers alongside BIP-173 Bech32 age checksums.',
    topic_sqlite_title: 'Native SQLite Ciphertext Store',
    topic_sqlite_desc: 'Powered by built-in node:sqlite with zero npm dependencies — only authenticated ciphertext touches disk.',
    topic_mcp_title: 'Zero-Leak AI & CLI Bridge',
    topic_mcp_desc: 'Lets coding agents verify parity and inject secrets without ever exposing plaintext values to model context.',
    vaultCategories: 'VAULT CATEGORIES',
    securityTools: 'SECURITY & TOOLS',
    all: 'All Items',
    logins: 'Logins & Passwords',
    totpNav: '2FA Codes',
    totpDesc: 'Live two-factor authentication (TOTP) codes and countdown timers',
    sshNav: 'SSH & age Keys',
    sshDesc: 'Server and deploy SSH keys, SHA256 fingerprints and age encryption keys',
    envNav: 'Environments (.env)',
    envDesc: 'Application environment variables (.env), config files and service secrets',
    cards: 'Payment Cards',
    notes: 'Secure Notes',
    apis: 'API & Secret Keys',
    favorites: 'Favorites',
    audit: 'Security Audit',
    generator: 'Password Generator',
    settings: 'Settings & Backup',
    searchPlaceholder: 'Search vault... (Ctrl + F)',
    newItem: 'New Item',
    emptyVault: 'No items in this category yet.',
    emptyVaultSub: 'Click "+ New Item" (Ctrl + N) above to store your first password or secret.',
    copied: 'Copied!',
    copiedWithClear: 'Copied to clipboard! (Auto-clearing in 30s)',
    totpCopied: '2FA code copied! (Auto-clearing in 30s)',
    invalidTotp: 'Invalid 2FA secret! Enter a Base32 key or otpauth://totp/... URI.',
    totpPreviewInvalid: 'Invalid 2FA secret (expected Base32 or otpauth://totp/...)',
    totpQrLoaded: '2FA secret loaded from QR image!',
    totpQrFailed: 'No valid 2FA QR code found in image.',
    lblItemTotp: '2FA / Authenticator Key (TOTP)',
    lblItemTags: 'Tags',
    allTags: 'All',
    scanQrBtn: '📷 Scan QR Image',
    copyBtn: 'Copy',
    showBtn: 'Show',
    hideBtn: 'Hide',
    wrongPassword: 'Could not unlock vault. Check your master password.',
    vaultUnlocked: 'Vault unlocked successfully.',
    vaultLocked: 'Vault locked.',
    vaultSaved: 'Vault updated.',
    itemSaved: 'Item saved successfully.',
    itemDeleted: 'Item deleted.',
    confirmDelete: 'Are you sure you want to delete this item?',
    confirmWipe: 'WARNING! All vault data will be permanently deleted. Are you sure?',
    wipeDone: 'All data wiped and vault reset.',
    passwordChanged: 'Master password updated successfully!',
    passwordMismatch: 'Passwords do not match!',
    passwordTooShort: 'Master password must be at least 12 characters long! A few memorable words work well.',
    auditScoreLabel: 'SCORE',
    excellentSecurity: 'Excellent Vault Security',
    goodSecurity: 'Good Vault Security',
    fairSecurity: 'Fair Security',
    poorSecurity: 'Critical / Weak Security',
    totalItems: 'Total Items',
    weakPasswords: 'Weak Passwords',
    reusedPasswords: 'Reused Passwords',
    strongPasswords: 'Strong Passwords',
    totpProtected: '2FA Protected',
    issuesTitle: 'Recommended Actions',
    noIssues: 'Awesome! No security vulnerabilities or weak passwords found.',
    weakAlert: 'Weak password detected.',
    reusedAlert: 'This password is reused across multiple accounts.',
    missingTotpAlert: 'Two-factor authentication (2FA) is not enabled.',
    lowRecoveryAlert: 'Only {rem}/{tot} single-use recovery codes left (re-enroll TOTP soon).',
    badAgeKeyAlert: 'Stored age key failed BIP-173 Bech32 checksum verification!',
    fixNow: 'Fix',
    addTotpNow: '+ Add 2FA',
    sshFpCopied: 'SSH SHA256 fingerprint copied!',
    kadranAuthKeyCopied: 'Forced-command authorized_keys line copied!',
    sshInvalidPub: 'Invalid OpenSSH public key (RFC 4253 wire header check failed).',
    sshInvalidDeployScope: 'Invalid deploy scope! Use comma-separated lowercase app names (e.g. site, api).',
    ageValidBoth: '✓ Both age public and secret keys (Bech32) verified.',
    ageValidSec: '✓ AGE-SECRET-KEY Bech32 checksum verified.',
    ageValidPub: '✓ age1 public key Bech32 checksum verified.',
    ageInvalid: 'Invalid age key! Bech32 checksum or case rule failed.',
    copyFpBtn: 'Copy SHA256',
    copyKadranAuthBtn: 'Copy authorized_keys',
    envCopied: '.env copied to clipboard! (Auto-clearing in 30s)',
    envNamesCopied: 'Variable names copied!',
    vynkRunCopied: 'vynk run command copied to clipboard!',
    envParsedToast: 'Parsed {n} environment variables.',
    envEmptyToast: 'No valid KEY=VALUE lines found.',
    hexGenerated: 'Generated 32-byte (64 hex) cryptographic token!',
    recoverySummary: 'Single-Use Recovery Codes ({rem}/{tot} left)',
    recoverySummaryEmpty: 'Single-Use Recovery Codes (2FA)',
    recoveryBadge: 'Recovery: {rem}/{tot}',
    useCodeBtn: 'Use',
    unmarkCodeBtn: 'Undo',
    recoveryUsedToast: 'Recovery code copied and marked as used! (Auto-clearing in 30s)',
    mcpBridgeTitle: '🔌 MCP & CLI Bridge',
    mcpBridgeDesc: 'When active, local vynk CLI and the MCP server can request values only for .env records you expose to the bridge; every request requires a short-lived, single-use approval. Wiped from RAM on lock.',
    mcpBridgeOffBadge: 'OFF',
    mcpBridgeOnBadge: 'ACTIVE (RAM)',
    mcpBridgeEnableBtn: 'Enable Bridge (Until Lock)',
    mcpBridgeDisableBtn: 'Disable Bridge',
    mcpBridgeEnabledToast: 'MCP & CLI Bridge enabled! Value requests open an approval prompt.',
    mcpBridgeDisabledToast: 'MCP & CLI Bridge disabled.',
    mcpBridgeOfflineToast: 'Local Vynk server must be running to enable the bridge.',
    envBridgeExposedLabel: 'Expose to bridge (MCP/CLI may request values only for this .env record; each request asks for single-use approval)',
    bridgeApprovalTitle: 'Bridge Value Request Approval',
    bridgeApprovalDesc: 'A local tool (MCP/CLI) is requesting values for the following .env record. Values are delivered only for this single request and are not written into AI output.',
    bridgeApprovalNote: 'This approval is single-use and expires shortly on its own. Deny it if you do not recognize the request.',
    bridgeApprovalApproveBtn: 'Approve (Single-Use)',
    bridgeApprovalDenyBtn: 'Deny',
    bridgeApprovalRecordLabel: 'Record: {title}',
    bridgeApprovalRecordMeta: 'Record: {title} • App: {app}',
    bridgeApprovalRecordServerOnly: 'Record: {title} • Server: {server}',
    bridgeApprovalRecordMetaFull: 'Record: {title} • App: {app} • Server: {server}',
    bridgeApprovalKeysLabel: 'Requested variables:',
    bridgeApprovalApprovedToast: 'Bridge request approved; values were delivered once.',
    bridgeApprovalDeniedToast: 'Bridge request denied.',
    bridgeApprovalExpiredToast: 'This bridge approval request is no longer valid.',
    cmdHexCopy: 'Generate & copy 32-byte Hex Token (openssl rand -hex 32)',
    cmdSshView: 'Show SSH & age keys',
    cmdEnvView: 'Show app environments (.env)',
    hintCopyFp: 'Copy SHA256',
    hintCopyAge: 'Copy age secret',
    hintCopyEnv: 'Copy .env',
    hintCopyAuthKey: 'authorized_keys',
    exportEncSuccess: 'Encrypted backup downloaded.',
    importSuccess: 'Items imported successfully!',
    importError: 'Failed to read file or invalid format.',
    restoreConfirm: 'This backup will replace your current vault. Continue?',
    restoreDone: 'Backup restored. Unlock it with the backup master password.',
    setupFailed: 'Could not create the vault. Please try again.',
    serverSaveFailed: 'Could not save to the local server; changes were kept in this browser. Reload the page.',
    copyFailed: 'Copy to clipboard failed!',
    titleRequired: 'Please enter a title!',
    saveFailed: 'Something went wrong while saving.',
    wipeFailed: 'Could not reach the local server; nothing was deleted. Restart the app and try again.',
    upgradeRequired: 'The vault format could not be upgraded. Lock and unlock the vault, then try again.',
    revertConfirm: 'Bring back the vault from before the backup restore? It will replace the current vault.',
    revertDone: 'Previous vault restored. Unlock it with its master password.',
    trash: 'Trash',
    trashDesc: 'Deleted items stay here for 30 days before permanent removal',
    movedToTrash: 'Item moved to trash.',
    undo: 'Undo',
    restored: 'Item restored.',
    restoreBtn: 'Restore',
    deleteForever: 'Delete Forever',
    confirmDeleteForever: 'This item will be permanently deleted and cannot be recovered. Continue?',
    emptyTrash: 'Empty Trash',
    confirmEmptyTrash: 'All items in Trash will be permanently deleted. Continue?',
    trashEmptied: 'Trash emptied.',
    trashEmpty: 'Trash is empty.',
    trashEmptySub: 'Deleted items stay here for 30 days before permanent removal.',
    daysLeft: '{n}d left',
    passwordHistory: 'Password History ({n})',
    reusedOldPassword: 'Note: You previously used this password on this account.',
    palettePlaceholder: 'Search items or type a command...',
    paletteItems: 'Vault Items',
    paletteRecent: 'Favorites & Recent',
    paletteCommands: 'Quick Commands',
    paletteNoResults: 'No matching items or commands.',
    hintNavigate: 'navigate',
    hintClose: 'close',
    hintRun: 'Run',
    hintCopyPass: 'Copy password',
    hintCopyUser: 'Username',
    hintCopyTotp: '2FA code',
    hintCopyCard: 'Copy card number',
    hintCopySecret: 'Copy secret',
    hintCopyKey: 'Copy API key',
    hintEdit: 'Edit',
    hintOpen: 'Open',
    cmdNewItem: 'Add new item',
    cmdLock: 'Lock vault',
    cmdGenCopy: 'Generate & copy a strong password',
    cmdGenerator: 'Open password generator',
    cmdAudit: 'Open security audit',
    cmdAll: 'Show all items',
    cmdTotp: 'Show 2FA codes',
    cmdFavorites: 'Show favorites',
    cmdTrash: 'Open trash',
    cmdSettings: 'Settings & backup',
    cmdTimeMachine: 'Open time machine',
    cmdTheme: 'Toggle theme (Light / Dark)',
    cmdLang: 'Switch language (TR / EN)',
    cmdBackup: 'Download encrypted backup',
    tmTitle: '🕰️ Time Machine',
    tmDesc: 'Previous versions of your vault are kept encrypted on this computer. Inspect differences and roll back in one click.',
    tmRefresh: 'Refresh',
    tmClear: 'Clear History',
    tmEmpty: 'No snapshots yet. Encrypted snapshots appear automatically as you edit your vault.',
    tmOffline: 'Local server connection is required for Time Machine.',
    tmInspect: 'Inspect',
    tmHide: 'Hide',
    tmRestore: 'Roll back to this version',
    tmAdded: '+{n} restored',
    tmRemoved: '-{n} removed',
    tmChanged: '~{n} modified',
    tmItems: '{n} items',
    tmMore: '… and {n} more changes',
    tmIdentical: 'This snapshot is identical to your current vault.',
    tmForeign: 'Encrypted with a different vault key (e.g. before a backup restore).',
    tmConfirmRestore: 'Roll back vault to this version? Your current state will also be snapshotted first.',
    tmRestored: 'Vault rolled back to selected version!',
    tmConfirmClear: 'Delete all previous snapshots permanently? Your active vault is not affected.',
    tmCleared: 'Time machine history cleared.',
    tmLoadFailed: 'Could not load version history.',
    passLength: 'Password Length',
    chars: 'Characters'
  }
};

// ==========================================================================
// Safe DOM Helpers (user data only ever goes through textContent/setAttribute)
// ==========================================================================
const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;
const UNKNOWN_CLIPBOARD_HASH = '';
const MIN_MASTER_PASSWORD_LENGTH = 12; // only enforced for new vaults and password changes
const PASSWORD_MASK = '••••••••••••';
const GENERATOR_PLACEHOLDER = '••••••••••••••••';
const TOTP_PLACEHOLDER = '••• •••';
const TOTP_RING_CIRCUMFERENCE = 2 * Math.PI * 9.5;
const DAY_MS = 24 * 60 * 60 * 1000;
const PALETTE_ITEM_LIMIT = 7;
const PALETTE_RECENT_LIMIT = 5;
const TM_CHANGE_PREVIEW_LIMIT = 6;

function createEl(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    if (key === 'text') node.textContent = value;
    else if (key === 'className') node.className = value;
    else node.setAttribute(key, value);
  });
  children.filter(Boolean).forEach(child => node.append(child));
  return node;
}

// Only for trusted, static SVG markup defined in this file
function createIcon(markup) {
  const template = document.createElement('template');
  template.innerHTML = markup.trim();
  return template.content.firstElementChild;
}

const ICONS = {
  key: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5"/></svg>',
  card: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>',
  note: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/></svg>',
  api: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
  ssh: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 9l3 3-3 3"/><line x1="12" y1="15" x2="17" y2="15"/></svg>',
  env: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>',
  star: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  edit: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
  trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  success: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>',
  error: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f43f5e" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
  info: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6366f1" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
  restore: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  dice: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 8h.01"/><path d="M8 8h.01"/><path d="M8 16h.01"/><path d="M16 16h.01"/><path d="M12 12h.01"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 1v3M12 20v3M4.22 4.22l2.12 2.12M17.66 17.66l2.12 2.12M1 12h3M20 12h3M4.22 19.78l2.12-2.12M17.66 6.34l2.12-2.12"/></svg>',
  history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/><polyline points="12 7 12 12 15 14"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>'
};

// ==========================================================================
// Application State & Controller
// ==========================================================================
class VynkApp {
  constructor() {
    this.STORAGE_KEY = 'vynk_vault_payload_v2';
    this.COMPAT_STORAGE_KEY = 'aegis_vault_payload_v2';
    this.LEGACY_STORAGE_KEY = 'aegis_vault_payload_v1';
    this.PREV_STORAGE_KEY = 'vynk_vault_payload_prev';
    this.LANG_KEY = 'vynk_vault_lang';
    this.AUTOLOCK_KEY = 'vynk_autolock_min';
    this.THEME_KEY = 'vynk_vault_theme';
    this.CLIPBOARD_CLEAR_MS = 30000; // 30 seconds default (plan.md section 18)

    this.lang = localStorage.getItem(this.LANG_KEY) || localStorage.getItem('aegis_vault_lang') || 'tr';
    this.theme = localStorage.getItem(this.THEME_KEY) || 'light';
    this.vaultKey = null; // Stored purely in memory during active session
    this.vaultItems = []; // Decrypted items in memory
    this.currentCategory = 'all';
    this.currentView = 'vault';
    this.searchQuery = '';
    this.selectedTag = '';
    
    this.inactivityTimer = null;
    this.clipboardClearTimeout = null;
    this.pendingClipboardHash = null; // SHA-256 of the secret we put on the clipboard
    this.totpInterval = null;
    this.cardTotpWidgets = [];
    this.modalTotpWidget = null;
    this.qrDetector = null;
    this.paletteEntries = [];
    this.paletteIndex = 0;
    this.paletteReturnFocus = null;
    this.tmOpenId = null;
    this.modalRecoveryState = [];
    this.isMcpBridgeEnabled = false;
    this.currentBridgeApproval = null;
    this.bridgeApprovalBusy = false;
    this.bridgeApprovalTimer = null;
    this.writeQueue = Promise.resolve();
    this.isAuthBusy = false; // blocks double submits while PBKDF2 runs
    this.isServerConnected = false;
    const tokenMeta = document.querySelector('meta[name="session-token"]');
    this.sessionToken = tokenMeta ? tokenMeta.getAttribute('content') : '';

    // Snapshot static markup strings before any vault data is rendered (never touches user data)
    if (window.VynkStaticI18n) window.VynkStaticI18n.capture(document.body);
    this.initElements();
    this.applyTheme(this.theme);
    this.bindEvents();
    this.initQrScannerSupport();
    this.checkInitialVaultState();
    this.updateLanguageUI();
    this.bridgeApprovalTimer = setInterval(() => this.pollBridgeApprovals(), 1500);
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
    this.btnOpenAddModal = document.getElementById('btnOpenAddModal');
    this.btnLockVault = document.getElementById('btnLockVault');
    this.navItems = document.querySelectorAll('.nav-item');

    // Views
    this.viewVault = document.getElementById('viewVault');
    this.viewAudit = document.getElementById('viewAudit');
    this.viewGenerator = document.getElementById('viewGenerator');
    this.viewSettings = document.getElementById('viewSettings');
    this.itemsGrid = document.getElementById('itemsGrid');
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
    this.setupPassword.addEventListener('input', () => this.updatePasswordStrength(this.setupPassword.value, this.setupStrengthFill));
    this.btnResetVaultPrompt.addEventListener('click', () => this.handleWipeVault());
    this.btnRevertRestore.addEventListener('click', () => this.revertToPreviousVault());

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
          this.renderItems();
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
      this.renderItems();
    });

    // Language Toggle
    this.btnToggleLang.addEventListener('click', () => {
      this.lang = this.lang === 'tr' ? 'en' : 'tr';
      localStorage.setItem(this.LANG_KEY, this.lang);
      this.updateLanguageUI();
      this.renderItems();
      if (this.currentView === 'audit') this.runSecurityAudit();
      if (this.currentView === 'settings') this.loadTimeMachine();
      if (this.isPaletteOpen()) this.renderPalette();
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

    // Browsers refuse clipboard writes while the window is unfocused; retry a pending clear on focus
    window.addEventListener('focus', () => {
      if (this.pendingClipboardHash !== null && this.clipboardClearTimeout === null) {
        this.clearClipboardIfOurs();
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
          this.closePalette();
          this.openAddModal();
        }
      }
      // Ctrl + K -> Spotlight Command Palette
      if (isCmdOrCtrl && key === 'k') {
        e.preventDefault();
        if (this.vaultKey) this.togglePalette();
      }
      // Ctrl + F -> Focus Search (plan.md section 32)
      if (isCmdOrCtrl && key === 'f') {
        e.preventDefault();
        this.closePalette();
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
        } else if (this.isPaletteOpen()) {
          e.preventDefault();
          this.closePalette();
        } else {
          this.closeModal();
        }
      }
    });

    if (this.btnOpenPalette) {
      this.btnOpenPalette.addEventListener('click', () => {
        if (this.vaultKey) this.openPalette();
      });
    }
    if (this.paletteInput) {
      this.paletteInput.addEventListener('input', () => {
        this.paletteIndex = 0;
        this.renderPalette();
      });
      this.paletteInput.addEventListener('keydown', (e) => this.handlePaletteKeydown(e));
    }
    if (this.commandPalette) {
      this.commandPalette.addEventListener('mousedown', (e) => {
        if (e.target === this.commandPalette) this.closePalette();
      });
    }

    if (this.btnEmptyTrash) {
      this.btnEmptyTrash.addEventListener('click', () => this.handleEmptyTrash());
    }
    if (this.btnRefreshHistory) {
      this.btnRefreshHistory.addEventListener('click', () => this.loadTimeMachine());
    }
    if (this.btnClearHistory) {
      this.btnClearHistory.addEventListener('click', () => this.handleClearHistory());
    }

    // Lock Vault button
    this.btnLockVault.addEventListener('click', () => this.lockVault());

    // Open Add Modal
    this.btnOpenAddModal.addEventListener('click', () => this.openAddModal());

    // Close Modal buttons
    document.querySelectorAll('.close-modal-btn').forEach(btn => {
      btn.addEventListener('click', () => this.closeModal());
    });

    // Item Type change in Modal
    this.itemTypeSelect.addEventListener('change', () => this.updateModalFieldsByType());

    // Quick Gen in Item Modal
    this.btnModalQuickGen.addEventListener('click', () => {
      const generated = VaultUtils.generatePassword();
      this.itemPassword.value = generated;
      this.itemPassword.type = 'text';
      this.updatePasswordStrength(generated, this.itemStrengthFill);
      this.copyToClipboard(generated, true);
    });

    this.itemPassword.addEventListener('input', () => {
      this.updatePasswordStrength(this.itemPassword.value, this.itemStrengthFill);
    });

    if (this.itemTotp) {
      this.itemTotp.addEventListener('input', () => this.handleModalTotpInput(true));
    }
    if (this.btnScanTotpQr && this.totpQrFileInput) {
      this.btnScanTotpQr.addEventListener('click', () => this.totpQrFileInput.click());
      this.totpQrFileInput.addEventListener('change', (e) => this.handleTotpQrFile(e));
    }
    if (this.itemRecoveryInput) {
      this.itemRecoveryInput.addEventListener('input', () => this.syncModalRecoveryPreview());
    }
    if (this.sshRole) {
      this.sshRole.addEventListener('change', () => {
        this.updateSshRoleVisibility();
        this.updateSshLiveMeta();
      });
    }
    if (this.sshPublicKey) {
      this.sshPublicKey.addEventListener('input', () => this.updateSshLiveMeta());
    }
    if (this.sshDeployApps) {
      this.sshDeployApps.addEventListener('input', () => this.updateSshLiveMeta());
    }
    if (this.agePublicKey) {
      this.agePublicKey.addEventListener('input', () => this.updateAgeLiveMeta(false));
    }
    if (this.ageSecretKey) {
      this.ageSecretKey.addEventListener('input', () => this.updateAgeLiveMeta(true));
    }
    if (this.btnAddEnvRow) {
      this.btnAddEnvRow.addEventListener('click', () => this.appendEnvEditorRow('', '', true));
    }
    if (this.btnToggleEnvPaste && this.envPasteBox) {
      this.btnToggleEnvPaste.addEventListener('click', () => {
        this.envPasteBox.hidden = !this.envPasteBox.hidden;
        if (!this.envPasteBox.hidden && this.envPasteTextarea) this.envPasteTextarea.focus();
      });
    }
    if (this.btnApplyEnvPaste) {
      this.btnApplyEnvPaste.addEventListener('click', () => this.applyPastedDotEnv());
    }

    // Save Item in Modal
    this.itemForm.addEventListener('submit', (e) => { e.preventDefault(); this.handleSaveItem(); });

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
    this.btnRegenerate.addEventListener('click', () => this.handleGeneratePassword());
    this.btnCopyGenerated.addEventListener('click', () => {
      const pass = this.genPasswordDisplay.textContent;
      if (pass && pass !== GENERATOR_PLACEHOLDER) {
        this.copyToClipboard(pass, true);
      }
    });
    this.genLengthSlider.addEventListener('input', () => {
      this.genLengthVal.textContent = `${this.genLengthSlider.value} ${this.t('chars')}`;
      this.handleGeneratePassword();
    });
    [this.genOptUpper, this.genOptLower, this.genOptNumbers, this.genOptSymbols, this.genOptNoAmbiguous, this.genOptPassphrase].forEach(el => {
      el.addEventListener('change', () => this.handleGeneratePassword());
    });

    // Audit Tab
    this.btnReaudit.addEventListener('click', () => this.runSecurityAudit());

    // Settings Form & Actions
    this.changePasswordForm.addEventListener('submit', (e) => { e.preventDefault(); this.handleChangeMasterPassword(); });
    this.btnExportEncrypted.addEventListener('click', () => this.exportEncryptedBackup());
    this.btnTriggerImport.addEventListener('click', () => this.importFileInput.click());
    this.importFileInput.addEventListener('change', (e) => this.handleImportFile(e));
    this.btnWipeVault.addEventListener('click', () => this.handleWipeVault());
    if (this.btnToggleMcpBridge) {
      this.btnToggleMcpBridge.addEventListener('click', () => this.handleToggleMcpBridge());
    }
    if (this.btnBridgeApprovalApprove) {
      this.btnBridgeApprovalApprove.addEventListener('click', () => this.decideBridgeApproval('approve'));
    }
    if (this.btnBridgeApprovalDeny) {
      this.btnBridgeApprovalDeny.addEventListener('click', () => this.decideBridgeApproval('deny'));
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
      vault: { badge: 'ZERO-KNOWLEDGE · V2', route: { category: 'all' } },
      totp: { badge: 'RFC 6238 · 30s HMAC', route: { category: 'totp' } },
      ssh: { badge: 'ED25519 · AGE BECH32', route: { category: 'ssh' } },
      secrets: { badge: 'RAM INJECT · VYNK RUN', route: { category: 'env' } },
      timemachine: { badge: '50 SNAPSHOTS · DIFF', route: { view: 'settings' } },
      aes: { badge: 'WEBCRYPTO · 96-BIT IV', route: { view: 'audit' } },
      pbkdf2: { badge: 'HMAC-SHA256 · 600K', route: { view: 'audit' } },
      rfc6238: { badge: 'SHA-1 / 256 / 512', route: { category: 'totp' } },
      openssh: { badge: 'RFC 4253 · BIP-173', route: { category: 'ssh' } },
      sqlite: { badge: 'NODE:SQLITE · LOCAL', route: { view: 'settings' } },
      mcp: { badge: 'STDIO · ZERO-LEAK', route: { view: 'settings' } }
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
    this.updateRevertButton();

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
    this.disableMcpBridgeQuietly();
    if (this.inactivityTimer) {
      clearTimeout(this.inactivityTimer);
      this.inactivityTimer = null;
    }
    this.clearSensitiveUi();
    this.flushPendingClipboardClear();
    this.updateRevertButton();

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
    this.stopTotpTicker();
    this.disposeTotpWidgets();
    this.closePalette();
    this.closeModal();
    this.itemsGrid.replaceChildren();
    this.auditIssuesList.replaceChildren();
    if (this.timeMachineList) this.timeMachineList.replaceChildren();
    if (this.tagPillsContainer) this.tagPillsContainer.replaceChildren();
    this.tmOpenId = null;
    this.selectedTag = '';
    this.hideBridgeApproval();
    this.currentBridgeApproval = null;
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
    this.updateCounts();
  }

  // ==========================================================================
  // 2FA / TOTP Live Countdown & QR Helpers
  // ==========================================================================
  hasValidTotp(item) {
    return Boolean(item && typeof item.totp === 'string' && item.totp.trim() && window.TotpEngine && window.TotpEngine.isValidTotpInput(item.totp));
  }

  async initQrScannerSupport() {
    if (typeof window.BarcodeDetector !== 'function' || !this.btnScanTotpQr) return;
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (Array.isArray(formats) && formats.includes('qr_code')) {
        this.qrDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
        this.btnScanTotpQr.hidden = false;
      }
    } catch {
      // Optional native capability unavailable
    }
  }

  async handleTotpQrFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file || !this.qrDetector) return;

    let bitmap = null;
    try {
      bitmap = await createImageBitmap(file);
      const codes = await this.qrDetector.detect(bitmap);
      const match = codes.find(c => c && window.TotpEngine.isValidTotpInput(c.rawValue));
      if (!match) throw new Error('QR_NOT_FOUND');

      this.itemTotp.value = match.rawValue.trim();
      this.handleModalTotpInput(true);
      this.showToast(this.t('totpQrLoaded'), 'success');
    } catch {
      this.showToast(this.t('totpQrFailed'), 'error');
    } finally {
      if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    }
  }

  createTotpRing() {
    const svg = createIcon(
      '<svg class="totp-ring-svg" viewBox="0 0 24 24" aria-hidden="true">' +
        '<circle class="totp-ring-track" cx="12" cy="12" r="9.5"></circle>' +
        '<circle class="totp-ring-progress" cx="12" cy="12" r="9.5"></circle>' +
      '</svg>'
    );
    const progressCircle = svg.querySelector('.totp-ring-progress');
    progressCircle.style.strokeDasharray = String(TOTP_RING_CIRCUMFERENCE);
    progressCircle.style.strokeDashoffset = '0';
    const secEl = createEl('span', { className: 'totp-ring-sec', text: '30' });
    const wrap = createEl('div', { className: 'totp-ring-wrap' }, [svg, secEl]);
    return { wrap, progressCircle, secEl };
  }

  registerTotpWidget({ rawInput, period, container, codeEl, progressCircle, secEl, isModal = false }) {
    const widget = {
      rawInput,
      period,
      container,
      codeEl,
      progressCircle,
      secEl,
      lastCounter: null,
      currentCode: '',
      isAlive: true
    };
    if (isModal) {
      if (this.modalTotpWidget) this.modalTotpWidget.isAlive = false;
      this.modalTotpWidget = widget;
    } else {
      this.cardTotpWidgets.push(widget);
    }
    this.tickSingleTotpWidget(widget, Date.now());
    this.syncTotpTicker();
    return widget;
  }

  tickSingleTotpWidget(widget, nowMs) {
    if (!widget || !widget.isAlive || !window.TotpEngine) return;
    const timing = window.TotpEngine.getWindowTiming(nowMs, widget.period);
    const dashOffset = TOTP_RING_CIRCUMFERENCE * (1 - timing.progress);
    widget.progressCircle.style.strokeDashoffset = dashOffset.toFixed(2);
    widget.secEl.textContent = String(timing.remainingSeconds);

    widget.container.classList.toggle('totp-urgent', timing.remainingSeconds <= 5);
    widget.container.classList.toggle('totp-warn', timing.remainingSeconds > 5 && timing.remainingSeconds <= 10);

    if (widget.lastCounter !== timing.counter) {
      const targetCounter = timing.counter;
      widget.lastCounter = targetCounter;
      window.TotpEngine.generateTotp(widget.rawInput, nowMs)
        .then(res => {
          if (!this.vaultKey || !widget.isAlive || widget.lastCounter !== targetCounter) return;
          widget.currentCode = res.code;
          widget.codeEl.textContent = res.formatted;
        })
        .catch(() => {
          if (widget.isAlive) widget.codeEl.textContent = TOTP_PLACEHOLDER;
        });
    }
  }

  tickAllTotpWidgets() {
    if (!this.vaultKey) {
      this.stopTotpTicker();
      return;
    }
    const nowMs = Date.now();
    this.cardTotpWidgets.forEach(w => this.tickSingleTotpWidget(w, nowMs));
    if (this.modalTotpWidget) this.tickSingleTotpWidget(this.modalTotpWidget, nowMs);
  }

  syncTotpTicker() {
    const hasActive = Boolean(this.vaultKey) && (this.cardTotpWidgets.length > 0 || Boolean(this.modalTotpWidget));
    if (hasActive && !this.totpInterval) {
      this.totpInterval = setInterval(() => this.tickAllTotpWidgets(), 1000);
    } else if (!hasActive && this.totpInterval) {
      this.stopTotpTicker();
    }
  }

  stopTotpTicker() {
    if (this.totpInterval) {
      clearInterval(this.totpInterval);
      this.totpInterval = null;
    }
  }

  disposeCardTotpWidgets() {
    this.cardTotpWidgets.forEach(w => {
      w.isAlive = false;
      w.currentCode = '';
    });
    this.cardTotpWidgets = [];
  }

  disposeTotpWidgets() {
    this.disposeCardTotpWidgets();
    if (this.modalTotpWidget) {
      this.modalTotpWidget.isAlive = false;
      this.modalTotpWidget.currentCode = '';
      this.modalTotpWidget = null;
    }
  }

  async copyTotpFromWidget(widget, copyBtn = null) {
    try {
      const code = widget.currentCode || (await window.TotpEngine.generateTotp(widget.rawInput)).code;
      await this.copyToClipboard(code, true, this.t('totpCopied'));
      widget.container.classList.add('copied-flash');
      const prevText = copyBtn ? copyBtn.textContent : '';
      if (copyBtn) copyBtn.textContent = '✓';
      setTimeout(() => {
        widget.container.classList.remove('copied-flash');
        if (copyBtn) copyBtn.textContent = this.t('copyBtn') || prevText;
      }, 1100);
    } catch {
      this.showToast(this.t('copyFailed'), 'error');
    }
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
    if (saved && this.isMcpBridgeEnabled && this.vaultKey) {
      this.pushMcpBridgeItems();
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
    this.renderItems();
    if (this.currentView === 'audit') this.runSecurityAudit();
    if (this.currentView === 'settings') this.loadTimeMachine();
    if (this.currentView === 'generator' && this.genPasswordDisplay.textContent === GENERATOR_PLACEHOLDER) {
      this.handleGeneratePassword();
    }
  }

  activeItems() {
    return this.vaultItems.filter(i => !VaultUtils.isTrashed(i));
  }

  trashedItems() {
    return this.vaultItems.filter(i => VaultUtils.isTrashed(i));
  }

  updateCounts() {
    const active = this.activeItems();
    const trashed = this.trashedItems();
    const logins = active.filter(i => i.type === 'login').length;
    const totps = active.filter(i => this.hasValidTotp(i)).length;
    const sshs = active.filter(i => i.type === 'ssh').length;
    const envs = active.filter(i => i.type === 'env').length;
    const cards = active.filter(i => i.type === 'card').length;
    const notes = active.filter(i => i.type === 'note').length;
    const apis = active.filter(i => i.type === 'api').length;
    const favorites = active.filter(i => i.isFavorite).length;

    this.countAll.textContent = active.length;
    this.countLogins.textContent = logins;
    if (this.countTotp) this.countTotp.textContent = totps;
    if (this.countSsh) this.countSsh.textContent = sshs;
    if (this.countEnv) this.countEnv.textContent = envs;
    this.countCards.textContent = cards;
    this.countNotes.textContent = notes;
    this.countApis.textContent = apis;
    this.countFavorites.textContent = favorites;
    if (this.countTrash) this.countTrash.textContent = trashed.length;
  }

  matchesCategoryOnly(item) {
    if (this.currentCategory === 'trash') return VaultUtils.isTrashed(item);
    if (VaultUtils.isTrashed(item)) return false;
    if (this.currentCategory === 'favorite') return Boolean(item.isFavorite);
    if (this.currentCategory === 'totp') return this.hasValidTotp(item);
    if (this.currentCategory !== 'all') return item.type === this.currentCategory;
    return true;
  }

  matchesFilters(item) {
    if (!this.matchesCategoryOnly(item)) return false;

    if (this.currentCategory !== 'trash' && this.selectedTag) {
      if (!Array.isArray(item.tags) || !item.tags.includes(this.selectedTag)) return false;
    }

    if (!this.searchQuery) return true;
    const query = VaultUtils.foldText(this.searchQuery);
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
    const isTrash = this.currentCategory === 'trash';
    if (this.btnEmptyTrash) {
      this.btnEmptyTrash.hidden = !(isTrash && this.trashedItems().length > 0);
    }
    if (!this.tagPillsContainer) return;
    this.tagPillsContainer.replaceChildren();
    if (isTrash) return;

    const tagCounts = new Map();
    this.vaultItems
      .filter(item => this.matchesCategoryOnly(item))
      .forEach(item => {
        if (!Array.isArray(item.tags)) return;
        item.tags.forEach(tag => tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1));
      });

    if (this.selectedTag && !tagCounts.has(this.selectedTag)) {
      this.selectedTag = '';
    }
    if (tagCounts.size === 0) return;

    const allPill = createEl('button', {
      type: 'button',
      className: `tag-pill${!this.selectedTag ? ' active' : ''}`,
      text: this.t('allTags')
    });
    allPill.addEventListener('click', () => {
      this.selectedTag = '';
      this.renderItems();
    });
    this.tagPillsContainer.appendChild(allPill);

    [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'))
      .forEach(([tag, count]) => {
        const pill = createEl('button', {
          type: 'button',
          className: `tag-pill${this.selectedTag === tag ? ' active' : ''}`,
          text: `#${tag} (${count})`
        });
        pill.addEventListener('click', () => {
          this.selectedTag = this.selectedTag === tag ? '' : tag;
          this.renderItems();
        });
        this.tagPillsContainer.appendChild(pill);
      });
  }

  renderItems() {
    this.updateCounts();
    this.disposeCardTotpWidgets();
    this.renderTagFilterBar();
    this.itemsGrid.replaceChildren();

    const filtered = this.vaultItems.filter(item => this.matchesFilters(item));

    const isTr = this.lang === 'tr';
    const titlesMap = {
      all: { t: this.t('all'), d: isTr ? 'Kasada kayıtlı tüm hesaplarınız ve gizli verileriniz' : 'All accounts and encrypted secrets stored in your vault' },
      login: { t: this.t('logins'), d: isTr ? 'Web sitesi, e-posta ve uygulama giriş bilgileriniz' : 'Website, email and application login credentials' },
      totp: { t: this.t('totpNav'), d: this.t('totpDesc') },
      ssh: { t: this.t('sshNav'), d: this.t('sshDesc') },
      env: { t: this.t('envNav'), d: this.t('envDesc') },
      card: { t: this.t('cards'), d: isTr ? 'Kredi kartları ve banka kartı bilgileriniz' : 'Credit and debit card details' },
      note: { t: this.t('notes'), d: isTr ? 'Önemli şifreli metinler ve kurtarma anahtarlarınız' : 'Encrypted notes and recovery phrases' },
      api: { t: this.t('apis'), d: isTr ? 'Geliştirici API tokenları, sunucu anahtarları ve sırları' : 'Developer API tokens, server keys and secrets' },
      favorite: { t: this.t('favorites'), d: isTr ? 'Hızlı erişim için yıldızladığınız önemli öğeler' : 'Starred items for quick access' },
      trash: { t: this.t('trash'), d: this.t('trashDesc') }
    };
    const info = titlesMap[this.currentCategory] || titlesMap.all;
    this.viewCategoryTitle.textContent = info.t;
    this.viewCategoryDesc.textContent = info.d;

    if (filtered.length === 0) {
      this.syncTotpTicker();
      this.itemsGrid.append(this.createEmptyState());
      return;
    }

    filtered.forEach(item => {
      this.itemsGrid.appendChild(this.createItemCard(item));
    });
    this.syncTotpTicker();
  }

  createEmptyState() {
    const isTrash = this.currentCategory === 'trash';
    const icon = createIcon(isTrash
      ? '<svg class="empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>'
      : '<svg class="empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>'
    );
    return createEl('div', { className: 'empty-state' }, [
      icon,
      createEl('h3', { text: isTrash ? this.t('trashEmpty') : this.t('emptyVault'), style: 'font-size: 1.15rem; font-weight: 600; margin-bottom: 6px;' }),
      createEl('p', { text: isTrash ? this.t('trashEmptySub') : this.t('emptyVaultSub'), style: 'font-size: 0.88rem; color: var(--text-dim);' })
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
      const labelTxt = this.t('copyBtn');
      const btn = createEl('button', { type: 'button', className: 'copy-mini-btn', title: labelTxt, text: labelTxt });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.copyToClipboard(copyValue, isSensitive);
      });
      row.append(btn);
    }
    return row;
  }

  createTotpPreviewRow(item) {
    const parsed = window.TotpEngine.parseTotpInput(item.totp);
    const codeEl = createEl('span', { className: 'totp-code-val', text: TOTP_PLACEHOLDER });
    const { wrap: ringWrap, progressCircle, secEl } = this.createTotpRing();
    const copyBtn = createEl('button', {
      type: 'button',
      className: 'copy-mini-btn',
      title: this.t('copyBtn'),
      text: this.t('copyBtn')
    });

    const row = createEl('div', { className: 'totp-live-row', title: this.t('copyBtn') }, [
      createEl('div', { className: 'totp-live-left' }, [
        createEl('span', { className: 'totp-tag', text: '2FA' }),
        codeEl
      ]),
      createEl('div', { className: 'totp-live-right' }, [
        ringWrap,
        copyBtn
      ])
    ]);

    const widget = this.registerTotpWidget({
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
      this.copyTotpFromWidget(widget, copyBtn);
    };
    row.addEventListener('click', handleCopy);
    copyBtn.addEventListener('click', handleCopy);

    return row;
  }

  createFieldsPreview(item) {
    const isTr = this.lang === 'tr';
    const trashed = VaultUtils.isTrashed(item);
    if (item.type === 'login') {
      const rows = [
        this.createPreviewRow(isTr ? 'Kullanıcı:' : 'User:', item.username || '-', trashed ? '' : item.username, false),
        this.createPreviewRow(isTr ? 'Parola:' : 'Pass:', PASSWORD_MASK, trashed ? '' : item.password, true)
      ];
      if (!trashed && this.hasValidTotp(item)) {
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
          text: `⚡ ${this.t('copyKadranAuthBtn')}`
        });
        authBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          try {
            const authLine = await window.InfraUtils.buildKadranAuthorizedKey(item.sshPublicKey, {
              role: item.sshRole,
              deployApps: item.sshDeployApps || ''
            });
            await this.copyToClipboard(authLine, false, this.t('kadranAuthKeyCopied'));
          } catch {
            this.showToast(this.t('sshInvalidDeployScope'), 'error');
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
          this.copyToClipboard(window.InfraUtils.serializeDotEnv(vars), true, this.t('envCopied'));
        });

        const copyNamesBtn = createEl('button', {
          type: 'button',
          className: 'copy-mini-btn',
          text: isTr ? 'Adlar' : 'Names'
        });
        copyNamesBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.copyToClipboard(vars.map(v => v.key).join(', '), false, this.t('envNamesCopied'));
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
            this.copyToClipboard(`node vynk.js run ${safeTarget} -- `, false, this.t('vynkRunCopied'));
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
    const nextItems = this.vaultItems.map(i => (i.id === item.id ? { ...i, deletedAt } : i));
    const saved = await this.commitItems(nextItems);
    if (!saved) return;
    this.showToast(this.t('movedToTrash'), 'info', {
      label: this.t('undo'),
      onClick: () => this.restoreItemFromTrash(item.id)
    });
  }

  async restoreItemFromTrash(itemId) {
    const nextItems = this.vaultItems.map(i => {
      if (i.id !== itemId) return i;
      const copy = { ...i };
      delete copy.deletedAt;
      return copy;
    });
    const saved = await this.commitItems(nextItems);
    if (saved) this.showToast(this.t('restored'), 'success');
  }

  async deleteItemForever(itemId) {
    if (!confirm(this.t('confirmDeleteForever'))) return;
    const saved = await this.commitItems(this.vaultItems.filter(i => i.id !== itemId), { forceSnapshot: true });
    if (saved) this.showToast(this.t('itemDeleted'), 'info');
  }

  async handleEmptyTrash() {
    if (this.trashedItems().length === 0) return;
    if (!confirm(this.t('confirmEmptyTrash'))) return;
    const saved = await this.commitItems(this.activeItems(), { forceSnapshot: true });
    if (saved) this.showToast(this.t('trashEmptied'), 'info');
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
      login: { className: 'badge badge-cyan', text: this.t('logins') },
      ssh: { className: 'badge badge-emerald', text: 'SSH / age' },
      env: { className: 'badge badge-purple', text: '.env' },
      card: { className: 'badge badge-emerald', text: this.t('cards') },
      note: { className: 'badge badge-amber', text: this.t('notes') },
      api: { className: 'badge badge-rose', text: this.t('apis') }
    };

    const trashed = VaultUtils.isTrashed(item);
    const badge = typeBadges[item.type];
    const has2fa = this.hasValidTotp(item);
    const recStats = window.InfraUtils ? window.InfraUtils.countRecoveryCodes(item.recoveryCodes) : { total: 0 };
    const recoveryBadge = !trashed && recStats.total > 0
      ? createEl('span', {
        className: `badge ${recStats.isLow ? 'badge-rose' : 'badge-emerald'}`,
        text: this.tf('recoveryBadge', { rem: recStats.remaining, tot: recStats.total })
      })
      : null;

    const tagChips = !trashed && Array.isArray(item.tags)
      ? item.tags.slice(0, 3).map(tag => {
        const chip = createEl('span', { className: 'card-tag-chip', text: `#${tag}` });
        chip.addEventListener('click', (e) => {
          e.stopPropagation();
          this.selectedTag = this.selectedTag === tag ? '' : tag;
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
      const restoreBtn = this.createActionButton('restore-btn', this.t('restoreBtn'), ICONS.restore);
      restoreBtn.style.color = 'var(--accent-emerald)';
      const purgeBtn = this.createActionButton('delete-btn', this.t('deleteForever'), ICONS.trash);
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
          createEl('span', { className: 'trash-countdown', text: this.tf('daysLeft', { n: days }) })
        ])
      ]);
    }

    const isTrUi = this.lang === 'tr';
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
      this.commitItems(this.vaultItems.map(i => (i.id === item.id ? { ...i, isFavorite: !i.isFavorite } : i)));
    });

    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openEditModal(item);
    });

    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.moveItemToTrash(item);
    });

    card.addEventListener('click', () => {
      this.openEditModal(item);
    });

    return card;
  }

  // ==========================================================================
  // Modal Handling
  // ==========================================================================
  openAddModal() {
    this.resetItemForm();
    this.itemModalTitle.textContent = this.t('newItem');
    const directTypes = ['login', 'ssh', 'env', 'card', 'note', 'api'];
    this.itemTypeSelect.value = directTypes.includes(this.currentCategory) ? this.currentCategory : 'login';
    this.updateModalFieldsByType();
    if (this.itemTypeSelect.value === 'env') {
      this.appendEnvEditorRow('', '', false);
    }
    this.itemModal.classList.add('active');
    setTimeout(() => this.itemTitle.focus(), 150);
  }

  openEditModal(itemRef, options = {}) {
    // Callers may hold an older snapshot (e.g. the audit list); always edit the current version
    const item = this.vaultItems.find(i => i.id === itemRef.id);
    if (!item || VaultUtils.isTrashed(item)) return;

    this.resetItemForm();
    this.itemId.value = item.id;
    this.itemModalTitle.textContent = item.title;
    this.itemTypeSelect.value = item.type;
    this.itemTitle.value = item.title || '';
    this.itemUrl.value = item.url || '';
    this.itemUsername.value = item.username || '';
    this.itemPassword.value = item.password || '';
    if (this.itemTotp) this.itemTotp.value = item.totp || '';

    // Recovery codes
    this.modalRecoveryState = Array.isArray(item.recoveryCodes)
      ? item.recoveryCodes.map(c => ({ code: c.code, usedAt: c.usedAt || null }))
      : [];
    if (this.itemRecoveryInput) {
      this.itemRecoveryInput.value = this.modalRecoveryState.map(c => c.code).join('\n');
    }
    this.renderModalRecoveryChips();

    // SSH & age fields
    if (this.sshRole) this.sshRole.value = item.sshRole || 'root';
    if (this.sshHost) this.sshHost.value = item.sshHost || '';
    if (this.sshDeployApps) this.sshDeployApps.value = item.sshDeployApps || '';
    if (this.sshPublicKey) this.sshPublicKey.value = item.sshPublicKey || '';
    if (this.sshPrivateKey) this.sshPrivateKey.value = item.sshPrivateKey || '';
    if (this.sshPassphrase) this.sshPassphrase.value = item.sshPassphrase || '';
    if (this.agePublicKey) this.agePublicKey.value = item.agePublicKey || '';
    if (this.ageSecretKey) this.ageSecretKey.value = item.ageSecretKey || '';

    // Env (.env) fields
    if (this.kadranApp) this.kadranApp.value = item.kadranApp || '';
    if (this.kadranServer) this.kadranServer.value = item.kadranServer || '';
    if (this.envBridgeExposed) this.envBridgeExposed.checked = item.bridgeExposed === true;
    if (this.envRowsContainer) {
      const vars = Array.isArray(item.envVars) ? item.envVars : [];
      if (vars.length > 0) {
        vars.forEach(v => this.appendEnvEditorRow(v.key, v.value, false));
      } else if (item.type === 'env') {
        this.appendEnvEditorRow('', '', false);
      }
    }

    this.cardHolder.value = item.cardHolder || '';
    this.cardNumber.value = item.cardNumber || '';
    this.cardExpiry.value = item.cardExpiry || '';
    this.cardCvv.value = item.cardCvv || '';
    this.apiKeyVal.value = item.apiKey || '';
    this.apiSecretVal.value = item.apiSecret || '';
    if (this.itemTags) this.itemTags.value = Array.isArray(item.tags) ? item.tags.join(', ') : '';
    this.itemNotes.value = item.notes || '';
    this.itemIsFavorite.checked = !!item.isFavorite;

    this.updateModalFieldsByType();
    if (item.password) {
      this.updatePasswordStrength(item.password, this.itemStrengthFill);
    }
    this.renderPasswordHistory(item.passwordHistory);
    this.handleModalTotpInput(false);
    this.updateSshLiveMeta();
    this.updateAgeLiveMeta(false);
    this.itemModal.classList.add('active');
    if (options.focusTotp && this.itemTotp) {
      setTimeout(() => this.itemTotp.focus(), 150);
    } else if (options.openRecovery && this.recoveryCodesBox) {
      this.recoveryCodesBox.open = true;
      setTimeout(() => this.itemRecoveryInput && this.itemRecoveryInput.focus(), 150);
    }
  }

  // ==========================================================================
  // Modal Helpers: Recovery Codes, SSH/age Verification & .env Editor
  // ==========================================================================
  syncModalRecoveryPreview() {
    if (!this.itemRecoveryInput || !window.InfraUtils) return;
    this.modalRecoveryState = window.InfraUtils.parseRecoveryCodes(
      this.itemRecoveryInput.value,
      this.modalRecoveryState
    );
    this.renderModalRecoveryChips();
  }

  renderModalRecoveryChips() {
    if (!this.recoveryCodesList || !this.lblRecoveryCodes || !window.InfraUtils) return;
    this.recoveryCodesList.replaceChildren();
    const stats = window.InfraUtils.countRecoveryCodes(this.modalRecoveryState);

    if (stats.total === 0) {
      this.lblRecoveryCodes.textContent = this.t('recoverySummaryEmpty');
      this.recoveryCodesList.hidden = true;
      return;
    }

    this.lblRecoveryCodes.textContent = this.tf('recoverySummary', { rem: stats.remaining, tot: stats.total });
    this.recoveryCodesList.hidden = false;

    this.modalRecoveryState.forEach((entry, idx) => {
      const isUsed = Boolean(entry.usedAt);
      const actionBtn = createEl('button', {
        type: 'button',
        className: 'copy-mini-btn',
        style: isUsed ? '' : 'color: var(--accent-emerald); font-weight: 600;',
        text: isUsed ? this.t('unmarkCodeBtn') : this.t('useCodeBtn')
      });

      actionBtn.addEventListener('click', async () => {
        if (isUsed) {
          this.modalRecoveryState[idx] = { ...entry, usedAt: null };
        } else {
          this.modalRecoveryState[idx] = { ...entry, usedAt: new Date().toISOString() };
          await this.copyToClipboard(entry.code, true, this.t('recoveryUsedToast'));
        }
        this.renderModalRecoveryChips();
      });

      const chip = createEl('div', { className: `recovery-chip${isUsed ? ' is-used' : ''}` }, [
        createEl('span', { className: 'recovery-code-text', text: entry.code }),
        actionBtn
      ]);
      this.recoveryCodesList.appendChild(chip);
    });
  }

  updateSshRoleVisibility() {
    if (!this.sshRole) return;
    const role = this.sshRole.value;
    if (this.sshDeployAppsGroup) {
      this.sshDeployAppsGroup.style.display = role === 'deploy' ? 'flex' : 'none';
    }
    const isAgeOnly = role === 'age-vault' || role === 'age-offsite';
    if (this.sshKeyGroup) this.sshKeyGroup.style.display = isAgeOnly ? 'none' : 'block';
  }

  async updateSshLiveMeta() {
    if (!this.sshPublicKey || !this.sshLiveMeta || !window.InfraUtils) return;
    const raw = this.sshPublicKey.value.trim();
    this.sshLiveMeta.replaceChildren();
    if (!raw || this.itemTypeSelect.value !== 'ssh') {
      this.sshLiveMeta.hidden = true;
      this.sshLiveMeta.classList.remove('is-invalid');
      return;
    }

    try {
      const parsed = await window.InfraUtils.parseSshPublicKey(raw);
      if (this.sshPublicKey.value.trim() !== raw) return; // stale async check

      const copyFp = createEl('button', {
        type: 'button',
        className: 'copy-mini-btn',
        text: this.t('copyFpBtn')
      });
      copyFp.addEventListener('click', () => this.copyToClipboard(parsed.fingerprint, false, this.t('sshFpCopied')));

      const actions = [copyFp];
      const role = this.sshRole ? this.sshRole.value : 'admin';
      if (role === 'admin' || role === 'deploy') {
        const copyAuth = createEl('button', {
          type: 'button',
          className: 'copy-mini-btn',
          style: 'color: var(--accent-secondary);',
          text: this.t('copyKadranAuthBtn')
        });
        copyAuth.addEventListener('click', async () => {
          try {
            const line = await window.InfraUtils.buildKadranAuthorizedKey(raw, {
              role,
              deployApps: this.sshDeployApps ? this.sshDeployApps.value : ''
            });
            await this.copyToClipboard(line, false, this.t('kadranAuthKeyCopied'));
          } catch {
            this.showToast(this.t('sshInvalidDeployScope'), 'error');
          }
        });
        actions.push(copyAuth);
      }

      this.sshLiveMeta.classList.remove('is-invalid');
      this.sshLiveMeta.hidden = false;
      this.sshLiveMeta.append(
        createEl('span', { className: 'infra-fp-text', text: parsed.fingerprint }),
        createEl('div', { className: 'infra-live-actions' }, actions)
      );
    } catch {
      this.sshLiveMeta.classList.add('is-invalid');
      this.sshLiveMeta.hidden = false;
      this.sshLiveMeta.append(createEl('span', { text: this.t('sshInvalidPub') }));
    }
  }

  updateAgeLiveMeta(allowExtractFromSecret = false) {
    if (!this.ageLiveMeta || !window.InfraUtils) return;
    this.ageLiveMeta.replaceChildren();

    if (allowExtractFromSecret && this.ageSecretKey && this.ageSecretKey.value.includes('age1')) {
      const extracted = window.InfraUtils.parseAgeKeyText(this.ageSecretKey.value);
      if (extracted.secretKey) this.ageSecretKey.value = extracted.secretKey;
      if (extracted.publicKey && this.agePublicKey && !this.agePublicKey.value.trim()) {
        this.agePublicKey.value = extracted.publicKey;
      }
    }

    const pub = this.agePublicKey ? this.agePublicKey.value.trim() : '';
    const sec = this.ageSecretKey ? this.ageSecretKey.value.trim() : '';
    if ((!pub && !sec) || this.itemTypeSelect.value !== 'ssh') {
      this.ageLiveMeta.hidden = true;
      this.ageLiveMeta.classList.remove('is-invalid');
      return;
    }

    const pubOk = !pub || window.InfraUtils.validateAgePublicKey(pub);
    const secOk = !sec || window.InfraUtils.validateAgeSecretKey(sec);

    this.ageLiveMeta.hidden = false;
    if (!pubOk || !secOk) {
      this.ageLiveMeta.classList.add('is-invalid');
      this.ageLiveMeta.append(createEl('span', { text: this.t('ageInvalid') }));
      return;
    }

    this.ageLiveMeta.classList.remove('is-invalid');
    const msgKey = pub && sec ? 'ageValidBoth' : (sec ? 'ageValidSec' : 'ageValidPub');
    this.ageLiveMeta.append(createEl('span', { className: 'infra-fp-text', text: this.t(msgKey) }));
  }

  appendEnvEditorRow(key = '', value = '', focusKey = false) {
    if (!this.envRowsContainer) return;
    const keyInput = createEl('input', {
      type: 'text',
      placeholder: this.lang === 'tr' ? 'KEY (ör. PING_TOKEN)' : 'KEY (e.g. PING_TOKEN)',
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
      this.showToast(this.t('hexGenerated'), 'info');
    });

    const toggleBtn = createEl('button', {
      type: 'button',
      className: 'copy-mini-btn',
      text: this.t('showBtn')
    });
    toggleBtn.addEventListener('click', () => {
      const hidden = valInput.type === 'password';
      valInput.type = hidden ? 'text' : 'password';
      toggleBtn.textContent = hidden ? this.t('hideBtn') : this.t('showBtn');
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

    this.envRowsContainer.appendChild(row);
    if (focusKey) keyInput.focus();
  }

  readEnvEditorRows() {
    if (!this.envRowsContainer || !window.InfraUtils) return [];
    const byKey = new Map();
    this.envRowsContainer.querySelectorAll('.env-row').forEach(row => {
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
    if (!this.envPasteTextarea || !window.InfraUtils) return;
    const parsed = window.InfraUtils.parseDotEnv(this.envPasteTextarea.value);
    if (parsed.length === 0) {
      this.showToast(this.t('envEmptyToast'), 'error');
      return;
    }

    // Merge with any non-empty rows already in the editor
    const existing = new Map(this.readEnvEditorRows().map(e => [e.key, e.value]));
    parsed.forEach(({ key, value }) => existing.set(key, value));

    this.envRowsContainer.replaceChildren();
    existing.forEach((value, key) => this.appendEnvEditorRow(key, value, false));

    this.envPasteTextarea.value = '';
    if (this.envPasteBox) this.envPasteBox.hidden = true;
    this.showToast(this.tf('envParsedToast', { n: parsed.length }), 'success');
  }

  renderPasswordHistory(history) {
    if (!this.passwordHistoryBox || !this.passwordHistoryList || !this.passwordHistorySummary) return;
    this.passwordHistoryList.replaceChildren();
    this.passwordHistoryBox.open = false;

    const entries = Array.isArray(history) ? history.filter(h => h && typeof h.password === 'string' && h.password) : [];
    if (entries.length === 0) {
      this.passwordHistoryBox.hidden = true;
      return;
    }

    this.passwordHistorySummary.textContent = this.tf('passwordHistory', { n: entries.length });
    this.passwordHistoryBox.hidden = false;

    entries.forEach(entry => {
      let revealed = false;
      const valSpan = createEl('span', { className: 'ph-mask', text: PASSWORD_MASK });
      const dateStr = entry.changedAt ? new Date(entry.changedAt).toLocaleString() : '';
      const dateSpan = createEl('span', { className: 'ph-date', text: dateStr });
      const toggleBtn = createEl('button', { type: 'button', className: 'copy-mini-btn', text: this.t('showBtn') });
      const copyBtn = createEl('button', { type: 'button', className: 'copy-mini-btn', text: this.t('copyBtn') });

      toggleBtn.addEventListener('click', () => {
        revealed = !revealed;
        valSpan.textContent = revealed ? entry.password : PASSWORD_MASK;
        toggleBtn.textContent = revealed ? this.t('hideBtn') : this.t('showBtn');
      });
      copyBtn.addEventListener('click', () => {
        this.copyToClipboard(entry.password, true);
      });

      this.passwordHistoryList.appendChild(
        createEl('div', { className: 'password-history-row' }, [valSpan, dateSpan, toggleBtn, copyBtn])
      );
    });
  }

  handleModalTotpInput(allowAutofill = false) {
    if (!this.itemTotp || !this.modalTotpPreview) return;
    if (this.modalTotpWidget) {
      this.modalTotpWidget.isAlive = false;
      this.modalTotpWidget = null;
    }
    this.modalTotpPreview.replaceChildren();

    const raw = this.itemTotp.value.trim();
    if (!raw || this.itemTypeSelect.value !== 'login') {
      this.modalTotpPreview.hidden = true;
      this.modalTotpPreview.classList.remove('is-invalid');
      this.syncTotpTicker();
      return;
    }

    try {
      const parsed = window.TotpEngine.parseTotpInput(raw);
      if (allowAutofill && /^otpauth:\/\//i.test(raw)) {
        if (!this.itemTitle.value.trim() && parsed.issuer) {
          this.itemTitle.value = parsed.issuer;
        }
        if (!this.itemUsername.value.trim() && parsed.account) {
          this.itemUsername.value = parsed.account;
        }
      }

      const codeEl = createEl('span', { className: 'totp-code-val', text: TOTP_PLACEHOLDER });
      const metaText = `${parsed.algorithm} • ${parsed.digits}d • ${parsed.period}s`;
      const { wrap: ringWrap, progressCircle, secEl } = this.createTotpRing();
      const copyBtn = createEl('button', {
        type: 'button',
        className: 'copy-mini-btn',
        text: this.t('copyBtn')
      });

      this.modalTotpPreview.classList.remove('is-invalid');
      this.modalTotpPreview.hidden = false;
      this.modalTotpPreview.append(
        createEl('div', { className: 'totp-live-left' }, [
          createEl('span', { className: 'totp-tag', text: '2FA' }),
          codeEl,
          createEl('span', { className: 'totp-preview-meta', text: metaText })
        ]),
        createEl('div', { className: 'totp-live-right' }, [ringWrap, copyBtn])
      );

      const widget = this.registerTotpWidget({
        rawInput: raw,
        period: parsed.period,
        container: this.modalTotpPreview,
        codeEl,
        progressCircle,
        secEl,
        isModal: true
      });
      copyBtn.addEventListener('click', () => this.copyTotpFromWidget(widget, copyBtn));
    } catch {
      this.modalTotpPreview.classList.add('is-invalid');
      this.modalTotpPreview.hidden = false;
      this.modalTotpPreview.append(createEl('span', { text: this.t('totpPreviewInvalid') }));
      this.syncTotpTicker();
    }
  }

  // Clears every field (including secrets) and hides revealed password inputs again
  resetItemForm() {
    this.itemForm.reset();
    this.itemId.value = '';
    this.itemStrengthFill.style.width = '0%';
    if (this.modalTotpWidget) {
      this.modalTotpWidget.isAlive = false;
      this.modalTotpWidget.currentCode = '';
      this.modalTotpWidget = null;
    }
    if (this.modalTotpPreview) {
      this.modalTotpPreview.replaceChildren();
      this.modalTotpPreview.hidden = true;
      this.modalTotpPreview.classList.remove('is-invalid');
    }
    if (this.passwordHistoryList) this.passwordHistoryList.replaceChildren();
    if (this.passwordHistoryBox) {
      this.passwordHistoryBox.open = false;
      this.passwordHistoryBox.hidden = true;
    }
    this.modalRecoveryState = [];
    if (this.recoveryCodesList) {
      this.recoveryCodesList.replaceChildren();
      this.recoveryCodesList.hidden = true;
    }
    if (this.recoveryCodesBox) this.recoveryCodesBox.open = false;
    if (this.lblRecoveryCodes) this.lblRecoveryCodes.textContent = this.t('recoverySummaryEmpty');
    if (this.sshLiveMeta) {
      this.sshLiveMeta.replaceChildren();
      this.sshLiveMeta.hidden = true;
      this.sshLiveMeta.classList.remove('is-invalid');
    }
    if (this.ageLiveMeta) {
      this.ageLiveMeta.replaceChildren();
      this.ageLiveMeta.hidden = true;
      this.ageLiveMeta.classList.remove('is-invalid');
    }
    if (this.envRowsContainer) this.envRowsContainer.replaceChildren();
    if (this.envBridgeExposed) this.envBridgeExposed.checked = false;
    if (this.envPasteTextarea) this.envPasteTextarea.value = '';
    if (this.envPasteBox) this.envPasteBox.hidden = true;
    this.syncTotpTicker();
    document.querySelectorAll('.toggle-password-visibility').forEach(btn => {
      const input = document.getElementById(btn.getAttribute('data-target'));
      if (input) input.type = 'password';
      btn.style.color = '';
    });
  }

  closeModal() {
    this.itemModal.classList.remove('active');
    this.resetItemForm();
  }

  updateModalFieldsByType() {
    const type = this.itemTypeSelect.value;
    this.fieldsLogin.style.display = type === 'login' ? 'block' : 'none';
    if (this.fieldsSsh) this.fieldsSsh.style.display = type === 'ssh' ? 'block' : 'none';
    if (this.fieldsEnv) this.fieldsEnv.style.display = type === 'env' ? 'block' : 'none';
    this.fieldsCard.style.display = type === 'card' ? 'block' : 'none';
    this.fieldsApi.style.display = type === 'api' ? 'block' : 'none';
    if (type === 'ssh') {
      this.updateSshRoleVisibility();
      this.updateSshLiveMeta();
      this.updateAgeLiveMeta(false);
    }
    if (type === 'env' && this.envRowsContainer && this.envRowsContainer.children.length === 0) {
      this.appendEnvEditorRow('', '', false);
    }
    this.handleModalTotpInput(false);
  }

  async handleSaveItem() {
    const id = this.itemId.value;
    const type = this.itemTypeSelect.value;
    const title = this.itemTitle.value.trim();

    if (!title) {
      this.showToast(this.t('titleRequired'), 'error');
      return;
    }

    const rawTotp = type === 'login' && this.itemTotp ? this.itemTotp.value.trim() : '';
    if (rawTotp && (!window.TotpEngine || !window.TotpEngine.isValidTotpInput(rawTotp))) {
      this.showToast(this.t('invalidTotp'), 'error');
      if (this.itemTotp) this.itemTotp.focus();
      return;
    }

    // Validate SSH & age inputs when saving an infra record
    let sshFingerprint = '';
    const sshRole = type === 'ssh' && this.sshRole ? this.sshRole.value : '';
    const sshDeployApps = type === 'ssh' && sshRole === 'deploy' && this.sshDeployApps ? this.sshDeployApps.value.trim() : '';
    const sshPublicKey = type === 'ssh' && this.sshPublicKey ? this.sshPublicKey.value.trim() : '';
    const agePublicKey = type === 'ssh' && this.agePublicKey ? this.agePublicKey.value.trim() : '';
    const ageSecretKey = type === 'ssh' && this.ageSecretKey ? this.ageSecretKey.value.trim() : '';

    if (type === 'ssh' && window.InfraUtils) {
      if (sshRole === 'deploy') {
        try {
          window.InfraUtils.parseDeployApps(sshDeployApps);
        } catch {
          this.showToast(this.t('sshInvalidDeployScope'), 'error');
          if (this.sshDeployApps) this.sshDeployApps.focus();
          return;
        }
      }
      if (sshPublicKey && sshRole !== 'age-vault' && sshRole !== 'age-offsite') {
        try {
          const parsedSsh = await window.InfraUtils.parseSshPublicKey(sshPublicKey);
          sshFingerprint = parsedSsh.fingerprint;
        } catch {
          this.showToast(this.t('sshInvalidPub'), 'error');
          if (this.sshPublicKey) this.sshPublicKey.focus();
          return;
        }
      }
      if ((agePublicKey && !window.InfraUtils.validateAgePublicKey(agePublicKey))
        || (ageSecretKey && !window.InfraUtils.validateAgeSecretKey(ageSecretKey))) {
        this.showToast(this.t('ageInvalid'), 'error');
        return;
      }
    }

    // If user left unapplied text inside the .env paste textarea, parse & include it automatically
    if (type === 'env' && this.envPasteTextarea && this.envPasteTextarea.value.trim()) {
      this.applyPastedDotEnv();
    }

    const recoveryCodes = type === 'login' && window.InfraUtils
      ? window.InfraUtils.parseRecoveryCodes(
        this.itemRecoveryInput ? this.itemRecoveryInput.value : '',
        this.modalRecoveryState
      )
      : [];

    const now = new Date().toISOString();
    const existing = id ? this.vaultItems.find(i => i.id === id) : null;
    const nextPassword = this.itemPassword.value;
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
      url: this.itemUrl.value.trim(),
      username: this.itemUsername.value.trim(),
      password: nextPassword,
      passwordHistory,
      totp: rawTotp,
      recoveryCodes,
      sshRole,
      sshHost: type === 'ssh' && this.sshHost ? this.sshHost.value.trim() : '',
      sshDeployApps,
      sshPublicKey: sshRole === 'age-vault' || sshRole === 'age-offsite' ? '' : sshPublicKey,
      sshPrivateKey: type === 'ssh' && this.sshPrivateKey ? this.sshPrivateKey.value.trim() : '',
      sshPassphrase: type === 'ssh' && this.sshPassphrase ? this.sshPassphrase.value : '',
      sshFingerprint,
      agePublicKey,
      ageSecretKey,
      kadranApp: type === 'env' && this.kadranApp ? this.kadranApp.value.trim() : '',
      kadranServer: type === 'env' && this.kadranServer ? this.kadranServer.value.trim() : '',
      envVars: type === 'env' ? this.readEnvEditorRows() : [],
      bridgeExposed: type === 'env' && Boolean(this.envBridgeExposed && this.envBridgeExposed.checked),
      cardHolder: this.cardHolder.value.trim(),
      cardNumber: this.cardNumber.value.trim(),
      cardExpiry: this.cardExpiry.value.trim(),
      cardCvv: this.cardCvv.value.trim(),
      apiKey: this.apiKeyVal.value.trim(),
      apiSecret: this.apiSecretVal.value.trim(),
      tags: VaultUtils.parseTags(this.itemTags ? this.itemTags.value : ''),
      notes: this.itemNotes.value.trim(),
      isFavorite: this.itemIsFavorite.checked,
      createdAt: existing ? (existing.createdAt || now) : now,
      updatedAt: now
    };

    const nextItems = existing
      ? this.vaultItems.map(i => (i.id === existing.id ? itemObj : i))
      : [itemObj, ...this.vaultItems];

    this.closeModal();
    const saved = await this.commitItems(nextItems);
    if (saved) {
      this.showToast(this.t('itemSaved'), 'success');
      if (reusedHistorical) this.showToast(this.t('reusedOldPassword'), 'info');
    }
  }

  // ==========================================================================
  // Password Generator Logic (Defaults to 20 chars, plan.md section 9)
  // ==========================================================================
  handleGeneratePassword() {
    const generated = this.genOptPassphrase.checked
      ? VaultUtils.generatePassphrase(window.PASSPHRASE_WORDS)
      : VaultUtils.generatePassword({
        length: parseInt(this.genLengthSlider.value, 10),
        upper: this.genOptUpper.checked,
        lower: this.genOptLower.checked,
        numbers: this.genOptNumbers.checked,
        symbols: this.genOptSymbols.checked,
        noAmbiguous: this.genOptNoAmbiguous.checked
      });

    this.genPasswordDisplay.textContent = generated;
    this.updatePasswordStrength(generated, this.genStrengthFill);
  }

  // ==========================================================================
  // Password Strength & Audit Engine
  // ==========================================================================
  calculatePasswordStrength(password) {
    if (!password) return { score: 0, percent: 0, color: 'transparent', label: '' };

    let score = 0;
    const len = password.length;

    if (len >= 8) score += 20;
    if (len >= 14) score += 25;
    if (len >= 18) score += 15;

    if (/[A-Z]/.test(password)) score += 10;
    if (/[a-z]/.test(password)) score += 10;
    if (/[0-9]/.test(password)) score += 10;
    if (/[^A-Za-z0-9]/.test(password)) score += 15;

    if (/(.)\1{2,}/.test(password)) score -= 15;
    if (/12345|password|qwerty|admin|111111/i.test(password)) score -= 30;

    score = Math.max(5, Math.min(100, score));

    let color = 'var(--accent-rose)';
    const isTrStr = this.lang === 'tr';
    let label = isTrStr ? 'Çok Zayıf' : 'Very Weak';
    if (score >= 80) {
      color = 'var(--accent-emerald)';
      label = isTrStr ? 'Çok Güçlü' : 'Very Strong';
    } else if (score >= 60) {
      color = 'var(--accent-secondary)';
      label = isTrStr ? 'Güçlü' : 'Strong';
    } else if (score >= 40) {
      color = 'var(--accent-amber)';
      label = isTrStr ? 'Orta' : 'Fair';
    }

    return { score, percent: score, color, label };
  }

  updatePasswordStrength(password, fillElement) {
    const res = this.calculatePasswordStrength(password);
    fillElement.style.width = res.percent + '%';
    fillElement.style.backgroundColor = res.color;
  }

  collectAuditIssues() {
    const active = this.activeItems();
    const withPassword = active.filter(item => item.password);
    const totpCount = active.filter(item => this.hasValidTotp(item)).length;
    const usage = new Map();
    withPassword.forEach(item => usage.set(item.password, [...(usage.get(item.password) || []), item]));

    const weakIssues = withPassword
      .map(item => ({ item, strength: this.calculatePasswordStrength(item.password) }))
      .filter(({ strength }) => strength.score < 60)
      .map(({ item, strength }) => ({
        type: 'weak',
        item,
        desc: `${item.title}: ${this.t('weakAlert')} (${strength.label})`
      }));

    const reusedGroups = [...usage.values()].filter(items => items.length > 1);
    const reusedIssues = reusedGroups.map(items => ({
      type: 'reused',
      item: items[0],
      desc: `${items.map(i => i.title).join(', ')}: ${this.t('reusedAlert')}`
    }));

    const missingTotpIssues = active
      .filter(item => item.type === 'login' && item.password && !this.hasValidTotp(item))
      .map(item => ({
        type: 'missing-totp',
        item,
        desc: `${item.title}: ${this.t('missingTotpAlert')}`
      }));

    const lowRecoveryIssues = window.InfraUtils
      ? active
        .map(item => ({ item, stats: window.InfraUtils.countRecoveryCodes(item.recoveryCodes) }))
        .filter(({ stats }) => stats.isLow)
        .map(({ item, stats }) => ({
          type: 'low-recovery',
          item,
          desc: `${item.title}: ${this.tf('lowRecoveryAlert', { rem: stats.remaining, tot: stats.total })}`
        }))
      : [];

    const badAgeIssues = window.InfraUtils
      ? active
        .filter(item => item.type === 'ssh' && (
          (item.agePublicKey && !window.InfraUtils.validateAgePublicKey(item.agePublicKey))
          || (item.ageSecretKey && !window.InfraUtils.validateAgeSecretKey(item.ageSecretKey))
        ))
        .map(item => ({
          type: 'bad-age',
          item,
          desc: `${item.title}: ${this.t('badAgeKeyAlert')}`
        }))
      : [];

    return {
      totalItemsCount: active.length,
      totalLogins: withPassword.length,
      weakCount: weakIssues.length,
      strongCount: withPassword.length - weakIssues.length,
      reusedCount: reusedGroups.reduce((sum, items) => sum + items.length, 0),
      totpCount,
      missingTotpCount: missingTotpIssues.length,
      issues: [...badAgeIssues, ...weakIssues, ...reusedIssues, ...lowRecoveryIssues, ...missingTotpIssues]
    };
  }

  runSecurityAudit() {
    const { totalItemsCount, totalLogins, weakCount, strongCount, reusedCount, totpCount, missingTotpCount, issues } = this.collectAuditIssues();

    let healthScore = 100;
    if (totalLogins > 0) {
      const totpPenalty = Math.min(10, missingTotpCount * 3);
      const penalty = (weakCount * 25) + (reusedCount * 15) + totpPenalty;
      healthScore = Math.max(10, 100 - penalty);
    }

    this.statTotalItems.textContent = totalItemsCount;
    this.statWeakCount.textContent = weakCount;
    this.statReusedCount.textContent = reusedCount;
    this.statStrongCount.textContent = strongCount;
    if (this.statTotpCount) this.statTotpCount.textContent = totpCount;

    this.auditScoreVal.textContent = healthScore;
    let circleColor = 'var(--accent-emerald)';
    let ratingText = this.t('excellentSecurity');
    let summaryText = this.lang === 'tr'
      ? 'Parolalarınız yüksek entropiye sahip ve risk tespit edilmedi.'
      : 'Your passwords have high entropy and no risks were detected.';

    if (healthScore < 50) {
      circleColor = 'var(--accent-rose)';
      ratingText = this.t('poorSecurity');
      summaryText = this.lang === 'tr'
        ? 'Kritik güvenlik açıkları var. Lütfen zayıf ve tekrarlanan parolaları güncelleyin.'
        : 'Critical security issues detected. Please update weak and reused passwords.';
    } else if (healthScore < 80) {
      circleColor = 'var(--accent-amber)';
      ratingText = this.t('fairSecurity');
      summaryText = this.lang === 'tr'
        ? 'Bazı parolalarınız zayıf veya birden fazla hesapta tekrar kullanılmış.'
        : 'Some passwords are weak or reused across multiple accounts.';
    }

    this.auditScoreCircle.style.borderColor = circleColor;
    this.auditScoreCircle.style.boxShadow = `0 0 25px ${circleColor}40`;
    this.auditHealthRating.textContent = ratingText;
    this.auditHealthRating.style.color = circleColor;
    this.auditHealthSummary.textContent = summaryText;

    this.auditIssuesList.replaceChildren();
    if (issues.length === 0) {
      this.auditIssuesList.append(createEl('div', {
        text: `✓ ${this.t('noIssues')}`,
        style: 'text-align: center; padding: 24px; color: var(--accent-emerald); font-size: 0.95rem;'
      }));
      return;
    }

    const borderColors = {
      'bad-age': 'var(--accent-rose)',
      weak: 'var(--accent-rose)',
      reused: 'var(--accent-amber)',
      'low-recovery': 'var(--accent-amber)',
      'missing-totp': 'var(--accent-purple)'
    };

    issues.forEach(iss => {
      const isTotpIssue = iss.type === 'missing-totp';
      const isRecoveryIssue = iss.type === 'low-recovery';
      const fixBtn = createEl('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm fix-btn',
        style: isTotpIssue ? 'color: var(--accent-purple);' : 'color: var(--text-main);',
        text: isTotpIssue ? this.t('addTotpNow') : this.t('fixNow')
      });
      fixBtn.addEventListener('click', () => this.openEditModal(iss.item, {
        focusTotp: isTotpIssue,
        openRecovery: isRecoveryIssue
      }));

      const div = createEl('div', { className: 'audit-alert-card' }, [
        createEl('div', {}, [
          createEl('h4', { text: iss.desc, style: 'font-size: 0.92rem; font-weight: 600;' })
        ]),
        fixBtn
      ]);
      div.style.borderLeftColor = borderColors[iss.type] || 'var(--accent-amber)';
      this.auditIssuesList.appendChild(div);
    });
  }

  // ==========================================================================
  // Settings: Master Password (plan.md section 27), Backup & Wipe
  // ==========================================================================
  async handleChangeMasterPassword() {
    const curr = this.currentMasterPass.value;
    const next = this.newMasterPass.value;

    if (!this.vaultKey) return;
    if (next.length < MIN_MASTER_PASSWORD_LENGTH) {
      this.showToast(this.t('passwordTooShort'), 'error');
      return;
    }

    try {
      await this.enqueueVaultWrite(async () => {
        const vaultPayload = this.readLocalPayload();
        if (!vaultPayload) throw new Error('VAULT_PAYLOAD_MISSING');

        // Verifies the current password and re-wraps only the vault key (plan.md Section 27)
        const newPayload = await window.cryptoEngine.changeMasterPassword(curr, next, vaultPayload);
        const savedLocally = this.writeLocalPayload(newPayload);
        const savedOnServer = await this.saveToServer(newPayload, { forceSnapshot: true });
        if (!savedLocally && !savedOnServer) throw new Error('VAULT_NOT_STORED');
        // The pre-restore safety copy still opens with an old password; drop it
        localStorage.removeItem(this.PREV_STORAGE_KEY);
      });

      this.currentMasterPass.value = '';
      this.newMasterPass.value = '';
      this.showToast(this.t('passwordChanged'), 'success');
    } catch (err) {
      const messageKey = {
        UPGRADE_REQUIRED: 'upgradeRequired',
        VAULT_NOT_STORED: 'saveFailed'
      }[err.message] || 'wrongPassword';
      this.showToast(this.t(messageKey), 'error');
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
    const vaultPayload = this.readLocalPayload();
    if (!vaultPayload) return;

    this.downloadFile(JSON.stringify(vaultPayload), 'my-vault.vynk', 'application/json'); // plan.md Section 23
    this.showToast(this.t('exportEncSuccess'), 'success');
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
      if (!this.vaultKey || file.size > MAX_IMPORT_FILE_BYTES) throw new Error('IMPORT_REJECTED');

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
      this.showToast(this.t('importError'), 'error');
    } finally {
      this.importFileInput.value = '';
    }
  }

  async importItems(items) {
    if (items.length === 0) throw new Error('NOTHING_TO_IMPORT');
    // On a storage failure (e.g. quota) commitItems rolls back and has already shown an error
    const saved = await this.commitItems([...items, ...this.vaultItems], { forceSnapshot: true });
    if (saved) this.showToast(`${this.t('importSuccess')} (${items.length})`, 'success');
  }

  // Replaces the vault with an encrypted backup; the current vault is kept as a safety copy
  async restoreBackup(backupPayload) {
    if (!confirm(this.t('restoreConfirm'))) return;

    const restoredOk = await this.enqueueVaultWrite(async () => {
      const currentPayload = this.readLocalPayload();
      if (currentPayload) {
        // Throws on a full storage, which aborts the restore before anything is replaced
        localStorage.setItem(this.PREV_STORAGE_KEY, JSON.stringify(currentPayload));
      }

      // Bump updatedAt so the restored vault wins the newest-copy sync
      const restored = { ...VaultUtils.pickVaultFields(backupPayload), updatedAt: new Date().toISOString() };
      const savedLocally = this.writeLocalPayload(restored);
      const savedOnServer = await this.saveToServer(restored, { forceSnapshot: true });
      return savedLocally || savedOnServer;
    });

    if (!restoredOk) {
      this.showToast(this.t('saveFailed'), 'error');
      return;
    }
    this.lockVault();
    this.showToast(this.t('restoreDone'), 'success');
  }

  readPreviousPayload() {
    try {
      const raw = localStorage.getItem(this.PREV_STORAGE_KEY);
      const payload = raw ? JSON.parse(raw) : null;
      return payload && VaultUtils.isValidVaultPayload(payload) ? payload : null;
    } catch {
      return null;
    }
  }

  updateRevertButton() {
    this.btnRevertRestore.hidden = this.readPreviousPayload() === null;
  }

  // Undo for a backup restore that turned out to be the wrong file or has an unknown password
  async revertToPreviousVault() {
    const previous = this.readPreviousPayload();
    if (!previous || !confirm(this.t('revertConfirm'))) return;

    const reverted = await this.enqueueVaultWrite(async () => {
      // Bump updatedAt so the reverted vault wins the newest-copy sync
      const payload = { ...previous, updatedAt: new Date().toISOString() };
      const savedLocally = this.writeLocalPayload(payload);
      const savedOnServer = await this.saveToServer(payload, { forceSnapshot: true });
      if (!savedLocally && !savedOnServer) return false;
      localStorage.removeItem(this.PREV_STORAGE_KEY);
      return true;
    });

    if (!reverted) {
      this.showToast(this.t('saveFailed'), 'error');
      return;
    }
    this.updateRevertButton();
    this.showToast(this.t('revertDone'), 'success');
    this.unlockPassword.focus();
  }

  async handleWipeVault() {
    if (!confirm(this.t('confirmWipe'))) return;

    // Queued so a save still in flight cannot recreate the vault after the wipe.
    // The server copy goes first: if it cannot be deleted, nothing is deleted, otherwise
    // the server vault would silently come back on the next start.
    const wiped = await this.enqueueVaultWrite(async () => {
      await this.fetchServerVault(); // refresh connection state
      if (!(await this.wipeFromServer())) return false;
      [this.STORAGE_KEY, this.COMPAT_STORAGE_KEY, this.LEGACY_STORAGE_KEY, this.PREV_STORAGE_KEY, 'aegis_vault_payload_prev']
        .forEach(key => localStorage.removeItem(key));
      return true;
    });

    if (!wiped) {
      this.showToast(this.t('wipeFailed'), 'error');
      return;
    }

    this.vaultKey = null;
    this.vaultItems = [];
    this.clearSensitiveUi();
    this.flushPendingClipboardClear();
    this.checkInitialVaultState();
    this.showToast(this.t('wipeDone'), 'info');
  }

  // ==========================================================================
  // Views & UI Utilities
  // ==========================================================================
  switchView(viewName) {
    this.currentView = viewName;
    document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));

    if (viewName === 'vault') {
      this.viewVault.classList.add('active');
    } else if (viewName === 'audit') {
      this.viewAudit.classList.add('active');
      this.runSecurityAudit();
    } else if (viewName === 'generator') {
      this.viewGenerator.classList.add('active');
      this.handleGeneratePassword();
    } else if (viewName === 'settings') {
      this.viewSettings.classList.add('active');
      this.refreshMcpBridgeStatus();
      this.loadTimeMachine();
    }
  }

  activateSidebarTarget({ category = null, view = null }) {
    this.navItems.forEach(n => {
      const matchCat = category && n.getAttribute('data-category') === category;
      const matchView = view && n.getAttribute('data-view') === view;
      n.classList.toggle('active', Boolean(matchCat || matchView));
    });
    if (category) {
      this.currentCategory = category;
      this.selectedTag = '';
      this.switchView('vault');
      this.renderItems();
    } else if (view) {
      this.switchView(view);
    }
  }

  // ==========================================================================
  // Spotlight Command Palette (Ctrl + K)
  // ==========================================================================
  isPaletteOpen() {
    return Boolean(this.commandPalette && !this.commandPalette.hidden);
  }

  togglePalette() {
    if (this.isPaletteOpen()) this.closePalette();
    else this.openPalette();
  }

  openPalette() {
    if (!this.vaultKey || !this.commandPalette) return;
    this.paletteReturnFocus = document.activeElement;
    this.commandPalette.hidden = false;
    this.paletteInput.value = '';
    this.paletteIndex = 0;
    this.renderPalette();
    setTimeout(() => this.paletteInput.focus(), 20);
  }

  closePalette() {
    if (!this.commandPalette || this.commandPalette.hidden) return;
    this.commandPalette.hidden = true;
    this.paletteInput.value = '';
    this.paletteResults.replaceChildren();
    this.paletteFooter.replaceChildren();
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
        title: this.t('cmdNewItem'),
        kbd: 'Ctrl N',
        icon: ICONS.plus,
        keywords: 'new add yeni ekle kayit parola',
        run: () => this.openAddModal()
      },
      {
        id: 'gen-copy',
        title: this.t('cmdGenCopy'),
        icon: ICONS.dice,
        keywords: 'generate random password uret rastgele kopyala',
        run: () => this.copyToClipboard(VaultUtils.generatePassword(), true)
      },
      {
        id: 'hex-copy',
        title: this.t('cmdHexCopy'),
        icon: ICONS.api,
        keywords: 'hex token openssl rand 32 ping_token secret kadran nabiz',
        run: () => this.copyToClipboard(window.InfraUtils.generateHexToken(32), true)
      },
      {
        id: 'ssh-view',
        title: this.t('cmdSshView'),
        icon: ICONS.ssh,
        keywords: 'ssh age ed25519 vault.key kadran-connect authorized_keys fingerprint sha256',
        run: () => this.activateSidebarTarget({ category: 'ssh' })
      },
      {
        id: 'env-view',
        title: this.t('cmdEnvView'),
        icon: ICONS.env,
        keywords: 'env dotenv ortam kadran app notify.conf',
        run: () => this.activateSidebarTarget({ category: 'env' })
      },
      {
        id: 'totp-view',
        title: this.t('cmdTotp'),
        icon: ICONS.clock,
        keywords: '2fa totp otp authenticator kod',
        run: () => this.activateSidebarTarget({ category: 'totp' })
      },
      {
        id: 'favorites-view',
        title: this.t('cmdFavorites'),
        icon: ICONS.star,
        keywords: 'favorites starred favoriler yildiz',
        run: () => this.activateSidebarTarget({ category: 'favorite' })
      },
      {
        id: 'all-view',
        title: this.t('cmdAll'),
        icon: ICONS.folder,
        keywords: 'all items tum ogeler kasa',
        run: () => this.activateSidebarTarget({ category: 'all' })
      },
      {
        id: 'audit-view',
        title: this.t('cmdAudit'),
        icon: ICONS.shield,
        keywords: 'audit security watchtower denetim guvenlik zayif',
        run: () => this.activateSidebarTarget({ view: 'audit' })
      },
      {
        id: 'generator-view',
        title: this.t('cmdGenerator'),
        icon: ICONS.dice,
        keywords: 'generator passphrase parola uretici kelime',
        run: () => this.activateSidebarTarget({ view: 'generator' })
      },
      {
        id: 'time-machine',
        title: this.t('cmdTimeMachine'),
        icon: ICONS.history,
        keywords: 'time machine snapshot rollback zaman makinesi gecmis surum',
        run: () => {
          this.activateSidebarTarget({ view: 'settings' });
          setTimeout(() => {
            if (this.timeMachineList) this.timeMachineList.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 80);
        }
      },
      {
        id: 'trash-view',
        title: this.t('cmdTrash'),
        icon: ICONS.trash,
        keywords: 'trash deleted cop kutusu silinen',
        run: () => this.activateSidebarTarget({ category: 'trash' })
      },
      {
        id: 'export-backup',
        title: this.t('cmdBackup'),
        icon: ICONS.download,
        keywords: 'backup export download yedek indir disa aktar',
        run: () => this.exportEncryptedBackup()
      },
      {
        id: 'settings-view',
        title: this.t('cmdSettings'),
        icon: ICONS.gear,
        keywords: 'settings preferences ayarlar',
        run: () => this.activateSidebarTarget({ view: 'settings' })
      },
      {
        id: 'toggle-theme',
        title: this.t('cmdTheme'),
        icon: ICONS.moon,
        keywords: 'theme dark light tema koyu acik',
        run: () => this.applyTheme(this.theme === 'dark' ? 'light' : 'dark')
      },
      {
        id: 'toggle-lang',
        title: this.t('cmdLang'),
        icon: ICONS.globe,
        keywords: 'language tr en dil turkce english',
        run: () => this.btnToggleLang.click()
      },
      {
        id: 'lock-vault',
        title: this.t('cmdLock'),
        kbd: 'Ctrl L',
        icon: ICONS.lock,
        keywords: 'lock kilitle cikis',
        run: () => this.lockVault()
      }
    ];
  }

  buildPaletteEntries(rawQuery) {
    const query = (rawQuery || '').trim();
    const active = this.activeItems();
    const commands = this.getPaletteCommands();

    if (!query) {
      const recentItems = [...active]
        .sort((a, b) => Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite))
          || Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || ''))
        .slice(0, PALETTE_RECENT_LIMIT)
        .map(item => ({ kind: 'item', section: this.t('paletteRecent'), item }));

      const cmdEntries = commands.map(cmd => ({ kind: 'command', section: this.t('paletteCommands'), command: cmd }));
      return [...recentItems, ...cmdEntries];
    }

    const matchedItems = VaultUtils.rankItems(active, query, PALETTE_ITEM_LIMIT)
      .map(item => ({ kind: 'item', section: this.t('paletteItems'), item }));

    const matchedCommands = commands
      .map(cmd => ({
        cmd,
        score: Math.max(VaultUtils.fuzzyScore(query, cmd.title), VaultUtils.fuzzyScore(query, cmd.keywords) * 0.75)
      }))
      .filter(entry => entry.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map(({ cmd }) => ({ kind: 'command', section: this.t('paletteCommands'), command: cmd }));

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
    this.paletteEntries = this.buildPaletteEntries(this.paletteInput.value);
    if (this.paletteIndex >= this.paletteEntries.length) {
      this.paletteIndex = Math.max(0, this.paletteEntries.length - 1);
    }

    this.paletteResults.replaceChildren();
    if (this.paletteEntries.length === 0) {
      this.paletteResults.appendChild(createEl('div', { className: 'palette-empty', text: this.t('paletteNoResults') }));
      this.renderPaletteFooter();
      return;
    }

    let lastSection = '';
    this.paletteEntries.forEach((entry, idx) => {
      if (entry.section !== lastSection) {
        lastSection = entry.section;
        this.paletteResults.appendChild(createEl('div', { className: 'palette-section', text: lastSection }));
      }

      const metaNodes = [];
      if (entry.kind === 'command' && entry.command.kbd) {
        metaNodes.push(createEl('kbd', { className: 'palette-kbd', text: entry.command.kbd }));
      } else if (entry.kind === 'item') {
        if (this.hasValidTotp(entry.item)) {
          metaNodes.push(createEl('span', { className: 'badge badge-purple', text: '2FA' }));
        }
        if (Array.isArray(entry.item.tags) && entry.item.tags[0]) {
          metaNodes.push(createEl('span', { className: 'card-tag-chip', text: `#${entry.item.tags[0]}` }));
        }
      }

      const subtitle = entry.kind === 'item' ? this.itemSubtitle(entry.item) : '';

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
      this.paletteResults.appendChild(row);
    });

    this.renderPaletteFooter();
  }

  updatePaletteSelection(scrollIntoView = true) {
    const rows = this.paletteResults.querySelectorAll('.palette-row');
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
    if (item.type === 'login' && item.password) return this.t('hintCopyPass');
    if (item.type === 'login' && this.hasValidTotp(item)) return this.t('hintCopyTotp');
    if (item.type === 'ssh' && item.sshFingerprint) return this.t('hintCopyFp');
    if (item.type === 'ssh' && item.ageSecretKey) return this.t('hintCopyAge');
    if (item.type === 'env' && Array.isArray(item.envVars) && item.envVars.length > 0) return this.t('hintCopyEnv');
    if (item.type === 'card' && item.cardNumber) return this.t('hintCopyCard');
    if (item.type === 'api' && item.apiSecret) return this.t('hintCopySecret');
    if (item.type === 'api' && item.apiKey) return this.t('hintCopyKey');
    return this.t('hintOpen');
  }

  renderPaletteFooter() {
    if (!this.paletteFooter) return;
    this.paletteFooter.replaceChildren();

    const hints = [this.createPaletteHint('↑↓', this.t('hintNavigate'))];
    const current = this.paletteEntries[this.paletteIndex];
    if (current) {
      if (current.kind === 'command') {
        hints.push(this.createPaletteHint('↵', this.t('hintRun')));
      } else {
        const item = current.item;
        hints.push(this.createPaletteHint('↵', this.primaryHintForItem(item)));
        if (item.username) hints.push(this.createPaletteHint('Alt+U', this.t('hintCopyUser')));
        if (this.hasValidTotp(item)) hints.push(this.createPaletteHint('Alt+T', this.t('hintCopyTotp')));
        if (item.type === 'ssh' && item.sshPublicKey && (item.sshRole === 'admin' || item.sshRole === 'deploy')) {
          hints.push(this.createPaletteHint('Alt+A', this.t('hintCopyAuthKey')));
        }
        hints.push(this.createPaletteHint('Alt+E', this.t('hintEdit')));
      }
    }
    hints.push(this.createPaletteHint('Esc', this.t('hintClose')));
    hints.forEach(h => this.paletteFooter.appendChild(h));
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
        await this.copyToClipboard(item.username, false);
      } else if (k === 't' && this.hasValidTotp(item)) {
        e.preventDefault();
        this.closePalette();
        const res = await window.TotpEngine.generateTotp(item.totp);
        await this.copyToClipboard(res.code, true, this.t('totpCopied'));
      } else if (k === 'a' && item.type === 'ssh' && item.sshPublicKey && (item.sshRole === 'admin' || item.sshRole === 'deploy')) {
        e.preventDefault();
        this.closePalette();
        try {
          const authLine = await window.InfraUtils.buildKadranAuthorizedKey(item.sshPublicKey, {
            role: item.sshRole,
            deployApps: item.sshDeployApps || ''
          });
          await this.copyToClipboard(authLine, false, this.t('kadranAuthKeyCopied'));
        } catch {
          this.showToast(this.t('sshInvalidDeployScope'), 'error');
        }
      } else if (k === 'e') {
        e.preventDefault();
        this.closePalette();
        this.openEditModal(item);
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
        await this.copyToClipboard(item.password, true);
        return;
      }
      if (this.hasValidTotp(item)) {
        const res = await window.TotpEngine.generateTotp(item.totp);
        await this.copyToClipboard(res.code, true, this.t('totpCopied'));
        return;
      }
    } else if (item.type === 'ssh') {
      if (item.sshFingerprint) {
        await this.copyToClipboard(item.sshFingerprint, false, this.t('sshFpCopied'));
        return;
      }
      if (item.ageSecretKey) {
        await this.copyToClipboard(item.ageSecretKey, true);
        return;
      }
    } else if (item.type === 'env') {
      if (Array.isArray(item.envVars) && item.envVars.length > 0) {
        await this.copyToClipboard(window.InfraUtils.serializeDotEnv(item.envVars), true, this.t('envCopied'));
        return;
      }
    } else if (item.type === 'card' && item.cardNumber) {
      const digits = item.cardNumber.replace(/\D/g, '');
      if (digits) {
        await this.copyToClipboard(digits, true);
        return;
      }
    } else if (item.type === 'api') {
      if (item.apiSecret) {
        await this.copyToClipboard(item.apiSecret, true);
        return;
      }
      if (item.apiKey) {
        await this.copyToClipboard(item.apiKey, true);
        return;
      }
    }
    this.openEditModal(item);
  }

  // ==========================================================================
  // SQLite Time Machine (Zero-Knowledge Encrypted Rolling Snapshots)
  // ==========================================================================
  async loadTimeMachine() {
    if (!this.timeMachineList || !this.vaultKey) return;
    this.tmOpenId = null;

    try {
      const res = await fetch('/api/vault/history', { headers: this.apiHeaders(), cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.isServerConnected = true;
      const json = await res.json();
      const entries = Array.isArray(json.entries) ? json.entries : [];
      this.renderTimeMachineEntries(entries);
    } catch {
      this.timeMachineList.replaceChildren(
        createEl('div', { className: 'tm-empty', text: this.isServerConnected ? this.t('tmLoadFailed') : this.t('tmOffline') })
      );
      if (this.btnClearHistory) this.btnClearHistory.disabled = true;
    }
  }

  renderTimeMachineEntries(entries) {
    this.timeMachineList.replaceChildren();
    if (this.btnClearHistory) this.btnClearHistory.disabled = entries.length === 0;

    if (entries.length === 0) {
      this.timeMachineList.appendChild(createEl('div', { className: 'tm-empty', text: this.t('tmEmpty') }));
      return;
    }

    entries.forEach(entry => {
      const inspectBtn = createEl('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        text: this.t('tmInspect')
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
      this.timeMachineList.appendChild(card);
    });
  }

  async toggleInspectSnapshot(entry, card, detailBox, inspectBtn) {
    if (!detailBox.hidden) {
      detailBox.hidden = true;
      detailBox.replaceChildren();
      card.classList.remove('is-open');
      inspectBtn.textContent = this.t('tmInspect');
      return;
    }

    inspectBtn.disabled = true;
    try {
      const res = await fetch(`/api/vault/history/${entry.id}`, { headers: this.apiHeaders(), cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const snapshotPayload = await res.json();

      let snapshotItems = null;
      try {
        const authCheck = await window.cryptoEngine.decrypt(snapshotPayload.auth, this.vaultKey);
        if (!window.cryptoEngine.isValidAuthToken(authCheck)) throw new Error('FOREIGN_KEY');
        snapshotItems = JSON.parse(await window.cryptoEngine.decrypt(snapshotPayload.data, this.vaultKey));
      } catch {
        snapshotItems = null;
      }

      if (!this.vaultKey) return;
      this.renderSnapshotDetail(detailBox, snapshotItems);
      detailBox.hidden = false;
      card.classList.add('is-open');
      inspectBtn.textContent = this.t('tmHide');
    } catch {
      this.showToast(this.t('tmLoadFailed'), 'error');
    } finally {
      inspectBtn.disabled = false;
    }
  }

  renderSnapshotDetail(detailBox, snapshotItems) {
    detailBox.replaceChildren();
    if (!Array.isArray(snapshotItems)) {
      detailBox.appendChild(createEl('div', { className: 'tm-note', text: this.t('tmForeign') }));
      return;
    }

    const diff = VaultUtils.diffItems(this.vaultItems, snapshotItems);
    const totalDiff = diff.added.length + diff.removed.length + diff.changed.length;

    const stats = createEl('div', { className: 'tm-stats' }, [
      createEl('span', { className: 'badge badge-cyan', text: this.tf('tmItems', { n: snapshotItems.length }) }),
      diff.added.length > 0 ? createEl('span', { className: 'badge badge-emerald', text: this.tf('tmAdded', { n: diff.added.length }) }) : null,
      diff.removed.length > 0 ? createEl('span', { className: 'badge badge-rose', text: this.tf('tmRemoved', { n: diff.removed.length }) }) : null,
      diff.changed.length > 0 ? createEl('span', { className: 'badge badge-amber', text: this.tf('tmChanged', { n: diff.changed.length }) }) : null
    ]);
    detailBox.appendChild(stats);

    if (totalDiff === 0) {
      detailBox.appendChild(createEl('div', { className: 'tm-note', text: this.t('tmIdentical') }));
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
        text: this.tf('tmMore', { n: changes.length - TM_CHANGE_PREVIEW_LIMIT })
      }));
    }
    detailBox.appendChild(listEl);

    const restoreBtn = createEl('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      style: 'align-self: flex-start;',
      text: this.t('tmRestore')
    });
    restoreBtn.addEventListener('click', () => this.rollbackToSnapshot(snapshotItems));
    detailBox.appendChild(restoreBtn);
  }

  async rollbackToSnapshot(snapshotItems) {
    if (!confirm(this.t('tmConfirmRestore'))) return;
    const saved = await this.commitItems(snapshotItems, { forceSnapshot: true });
    if (saved) {
      this.showToast(this.t('tmRestored'), 'success');
      await this.loadTimeMachine();
    }
  }

  async handleClearHistory() {
    if (!confirm(this.t('tmConfirmClear'))) return;
    try {
      const res = await fetch('/api/vault/history/clear', {
        method: 'POST',
        headers: this.apiHeaders()
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.showToast(this.t('tmCleared'), 'info');
      await this.loadTimeMachine();
    } catch {
      this.showToast(this.t('tmLoadFailed'), 'error');
    }
  }

  async copyToClipboard(text, isSensitive = false, customToastMessage = '') {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      this.showToast(this.t('copyFailed'), 'error');
      return;
    }

    if (!isSensitive) {
      this.showToast(customToastMessage || this.t('copied'), 'success');
      return;
    }

    // Default 30s clipboard clear from plan.md section 18
    this.showToast(customToastMessage || this.t('copiedWithClear'), 'success');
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
    this.clipboardClearTimeout = null;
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

  // ==========================================================================
  // Ephemeral Zero-Leak MCP & CLI Bridge
  // ==========================================================================
  bridgeTtlMs() {
    const mins = parseInt(this.autoLockSelect ? this.autoLockSelect.value : '10', 10);
    return mins > 0 ? mins * 60 * 1000 : 30 * 60 * 1000;
  }

  updateMcpBridgeUi() {
    if (this.mcpBridgeBadge) {
      this.mcpBridgeBadge.textContent = this.isMcpBridgeEnabled ? this.t('mcpBridgeOnBadge') : this.t('mcpBridgeOffBadge');
      this.mcpBridgeBadge.className = `badge ${this.isMcpBridgeEnabled ? 'badge-emerald' : 'badge-rose'}`;
    }
    if (this.txtBtnMcpBridge) {
      this.txtBtnMcpBridge.textContent = this.isMcpBridgeEnabled ? this.t('mcpBridgeDisableBtn') : this.t('mcpBridgeEnableBtn');
    }
  }

  async refreshMcpBridgeStatus() {
    try {
      const res = await fetch('/api/bridge/status', { headers: this.apiHeaders(), cache: 'no-store' });
      if (!res.ok) throw new Error('STATUS_FAILED');
      const data = await res.json();
      this.isMcpBridgeEnabled = Boolean(data.enabled);
    } catch {
      this.isMcpBridgeEnabled = false;
    }
    this.renderHeroInspector();
    this.updateMcpBridgeUi();
  }

  async pushMcpBridgeItems() {
    if (!this.vaultKey) return false;
    try {
      // Never send secrets or .env values: bridge sync carries non-secret metadata and
      // .env variable names only (the server re-sanitizes as defense in depth).
      const items = VaultUtils.buildBridgeSyncPayload(this.activeItems());
      const res = await fetch('/api/bridge/sync', {
        method: 'POST',
        headers: this.apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ items, ttlMs: this.bridgeTtlMs() })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.isMcpBridgeEnabled = true;
      this.renderHeroInspector();
    this.updateMcpBridgeUi();
      return true;
    } catch {
      this.isMcpBridgeEnabled = false;
      this.renderHeroInspector();
    this.updateMcpBridgeUi();
      return false;
    }
  }

  disableMcpBridgeQuietly() {
    const wasEnabled = this.isMcpBridgeEnabled;
    this.isMcpBridgeEnabled = false;
    this.hideBridgeApproval();
    this.currentBridgeApproval = null;
    this.renderHeroInspector();
    this.updateMcpBridgeUi();
    if (wasEnabled || this.isServerConnected) {
      fetch('/api/bridge/lock', { method: 'POST', headers: this.apiHeaders() }).catch(() => {});
    }
  }

  // ==========================================================================
  // Bridge Value-Access Approval Prompt (single-use, short-lived)
  // ==========================================================================
  autoDenyBridgeApproval(approvalId) {
    if (typeof approvalId !== 'string' || !approvalId) return;
    fetch(`/api/bridge/approvals/${encodeURIComponent(approvalId)}/deny`, {
      method: 'POST',
      headers: this.apiHeaders()
    }).catch(() => {});
  }

  async pollBridgeApprovals() {
    if (!this.vaultKey || this.bridgeApprovalBusy) return;
    // Clear a locally expired request even if the server is unreachable right now.
    if (this.currentBridgeApproval) {
      const expiresMs = Date.parse(this.currentBridgeApproval.expiresAt);
      if (Number.isFinite(expiresMs) && Date.now() >= expiresMs) {
        this.currentBridgeApproval = null;
        this.hideBridgeApproval();
      }
    }
    try {
      const res = await fetch('/api/bridge/approvals', { headers: this.apiHeaders(), cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (!this.vaultKey) return;
      const rawApprovals = Array.isArray(data.approvals) ? data.approvals : [];

      // Server names are untrusted for display: validate each request against the open
      // vault and silently deny anything missing, trashed, unexposed, or key-mismatched.
      const validViews = [];
      for (const raw of rawApprovals) {
        const view = VaultUtils.buildBridgeApprovalView(raw, this.vaultItems);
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
    if (!this.bridgeApprovalModal) return;
    const title = String(approval.recordTitle || approval.recordId || '');
    const app = String(approval.recordApp || '');
    const server = String(approval.recordServer || '');
    if (this.bridgeApprovalRecord) {
      if (app && server) {
        this.bridgeApprovalRecord.textContent = this.tf('bridgeApprovalRecordMetaFull', { title, app, server });
      } else if (app) {
        this.bridgeApprovalRecord.textContent = this.tf('bridgeApprovalRecordMeta', { title, app });
      } else if (server) {
        this.bridgeApprovalRecord.textContent = this.tf('bridgeApprovalRecordServerOnly', { title, server });
      } else {
        this.bridgeApprovalRecord.textContent = this.tf('bridgeApprovalRecordLabel', { title });
      }
    }
    if (this.bridgeApprovalKeys) {
      const nodes = [createEl('span', { text: this.t('bridgeApprovalKeysLabel') })];
      (Array.isArray(approval.keys) ? approval.keys : []).forEach(key => {
        nodes.push(createEl('code', { className: 'bridge-approval-key', text: String(key) }));
      });
      this.bridgeApprovalKeys.replaceChildren(...nodes);
    }
    if (this.btnBridgeApprovalApprove) this.btnBridgeApprovalApprove.disabled = false;
    if (this.btnBridgeApprovalDeny) this.btnBridgeApprovalDeny.disabled = false;
    this.bridgeApprovalModal.classList.add('active');
  }

  hideBridgeApproval() {
    if (this.bridgeApprovalModal) this.bridgeApprovalModal.classList.remove('active');
  }

  async decideBridgeApproval(action) {
    if (!this.currentBridgeApproval || this.bridgeApprovalBusy) return;
    const approvalId = this.currentBridgeApproval.id;
    const approval = this.currentBridgeApproval;
    this.bridgeApprovalBusy = true;
    if (this.btnBridgeApprovalApprove) this.btnBridgeApprovalApprove.disabled = true;
    if (this.btnBridgeApprovalDeny) this.btnBridgeApprovalDeny.disabled = true;
    try {
      let body;
      if (action === 'approve') {
        // Re-validate against the open vault; then values are read from the local vault in
        // the browser at the moment of approval (the server never held them before this).
        const view = VaultUtils.buildBridgeApprovalView(approval, this.vaultItems);
        const record = view
          ? this.vaultItems.find(i => String(i.id) === String(view.recordId))
          : null;
        const envVars = view ? VaultUtils.buildBridgeApprovalEnvVars(record, view.keys) : null;
        if (!envVars) {
          await fetch(`/api/bridge/approvals/${encodeURIComponent(approvalId)}/deny`, {
            method: 'POST',
            headers: this.apiHeaders()
          }).catch(() => {});
          this.showToast(this.t('bridgeApprovalExpiredToast'), 'info');
          return;
        }
        body = JSON.stringify({ envVars });
      }
      const res = await fetch(
        `/api/bridge/approvals/${encodeURIComponent(approvalId)}/${action === 'approve' ? 'approve' : 'deny'}`,
        {
          method: 'POST',
          headers: this.apiHeaders(body ? { 'Content-Type': 'application/json' } : {}),
          body
        }
      );
      if (res.ok) {
        this.showToast(
          this.t(action === 'approve' ? 'bridgeApprovalApprovedToast' : 'bridgeApprovalDeniedToast'),
          action === 'approve' ? 'success' : 'info'
        );
      } else {
        this.showToast(this.t('bridgeApprovalExpiredToast'), 'info');
      }
    } catch {
      this.showToast(this.t('bridgeApprovalExpiredToast'), 'error');
    } finally {
      this.bridgeApprovalBusy = false;
      this.currentBridgeApproval = null;
      this.hideBridgeApproval();
      if (this.btnBridgeApprovalApprove) this.btnBridgeApprovalApprove.disabled = false;
      if (this.btnBridgeApprovalDeny) this.btnBridgeApprovalDeny.disabled = false;
      this.pollBridgeApprovals();
    }
  }

  async handleToggleMcpBridge() {
    if (!this.vaultKey) return;
    if (this.isMcpBridgeEnabled) {
      this.disableMcpBridgeQuietly();
      this.showToast(this.t('mcpBridgeDisabledToast'), 'info');
      return;
    }
    const ok = await this.pushMcpBridgeItems();
    if (ok) {
      this.showToast(this.t('mcpBridgeEnabledToast'), 'success');
    } else {
      this.showToast(this.t('mcpBridgeOfflineToast'), 'error');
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
      txtPassLength: 'passLength'
    };

    Object.entries(elMap).forEach(([id, key]) => {
      const el = document.getElementById(id);
      if (el) el.textContent = this.t(key);
    });

    this.renderHeroInspector();
    this.updateMcpBridgeUi();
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
