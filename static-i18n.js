/**
 * vynk — Static Markup Translator (TR source -> EN)
 *
 * Captures text nodes and placeholder/title/aria-label attributes from the static
 * index.html markup ONCE at startup (before any vault data is rendered), then swaps
 * them between Turkish (source) and English. Because only captured nodes are ever
 * touched, decrypted user data can never be rewritten by this module.
 * A node is skipped if app.js has changed it since (e.g. live counters).
 */
(function (root) {
  const EN = {
    'KASA KATEGORİLERİ': 'VAULT CATEGORIES',
    'Tüm Öğeler': 'All Items',
    'Giriş Bilgileri': 'Logins & Passwords',
    '2FA Kodları': '2FA Codes',
    'SSH & age Anahtarları': 'SSH & age Keys',
    'Ortam (.env)': 'Environments (.env)',
    'Kredi Kartları': 'Payment Cards',
    'Güvenli Notlar': 'Secure Notes',
    'API & Gizli Anahtarlar': 'API & Secret Keys',
    'Favoriler': 'Favorites',
    'Çöp Kutusu': 'Trash',
    'GÜVENLİK & ARAÇLAR': 'SECURITY & TOOLS',
    'Güvenlik Denetimi': 'Security Audit',
    'Parola Üretici': 'Password Generator',
    'Ayarlar & Yedek': 'Settings & Backup',
    'Yerel ve Şifreli': 'Local & Encrypted',
    '⏱️ 1 dk': '⏱️ 1 min',
    '⏱️ 5 dk': '⏱️ 5 min',
    '⏱️ 10 dk (Varsayılan)': '⏱️ 10 min (Default)',
    '⏱️ 30 dk': '⏱️ 30 min',
    '⏱️ Kapalı': '⏱️ Off',
    'Yeni Ekle': 'New Item',
    'Kasada kayıtlı tüm hesaplarınız ve gizli verileriniz': 'All accounts and encrypted secrets stored in your vault',
    'Çöpü Boşalt': 'Empty Trash',
    'Güvenlik Denetimi & Sağlık Raporu': 'Security Audit & Health Report',
    'Zayıf, tekrarlanan ve risk altındaki parolalarınızı tespit edin': 'Find weak, reused and at-risk passwords',
    'Yeniden Tara': 'Rescan',
    'PUAN': 'SCORE',
    'Mükemmel Kasa Güvenliği': 'Excellent Vault Security',
    'Parolalarınız yüksek entropiye sahip ve sızıntı tespit edilmedi.': 'Your passwords have high entropy and no leaks were detected.',
    'Toplam Öğe': 'Total Items',
    'Zayıf Parola': 'Weak Passwords',
    'Tekrarlanan Parola': 'Reused Passwords',
    'Güçlü Parola': 'Strong Passwords',
    '2FA Korumalı': '2FA Protected',
    'Düzeltilmesi Önerilenler': 'Recommended Fixes',
    'Güvenli Parola Üretici': 'Secure Password Generator',
    'Kriptografik olarak rastgele ve kırılması imkansız parolalar oluşturun': 'Generate cryptographically random, practically unbreakable passwords',
    'Kopyala': 'Copy',
    'Parola Uzunluğu': 'Password Length',
    '20 Karakter': '20 Characters',
    'Büyük Harfler (A-Z)': 'Uppercase (A-Z)',
    'Küçük Harfler (a-z)': 'Lowercase (a-z)',
    'Rakamlar (0-9)': 'Numbers (0-9)',
    'Özel Karakterler (!@#$%^&*)': 'Symbols (!@#$%^&*)',
    'Benzer Karakterleri Çıkar (1, l, I, 0, O)': 'Exclude Look-alikes (1, l, I, 0, O)',
    'Kelime Modu (6 Kelime, Akılda Kalıcı)': 'Passphrase Mode (6 words, memorable)',
    'Ayarlar & Yedekleme': 'Settings & Backup',
    'Güvenlik tercihleri, şifreli yedek alma ve kasanızı yönetme': 'Security preferences, encrypted backups and vault management',
    '🔐 Ana Parolayı Değiştir': '🔐 Change Master Password',
    'Kasanız yeni ana parolayla korunur; kayıtlarınız olduğu gibi kalır.': 'Your vault is re-sealed with the new master password; your records stay untouched.',
    'Mevcut Ana Parola': 'Current Master Password',
    'Yeni Ana Parola': 'New Master Password',
    'Parolayı Güncelle': 'Update Password',
    '💾 Veri Yedekleme (Dışa Aktar)': '💾 Backup (Export)',
    'Kasa yedeğinizi güvenli bir dosyaya kaydedin.': 'Save an encrypted copy of your vault to a file.',
    'Şifreli Yedek İndir': 'Download Encrypted Backup',
    '📥 İçe Aktar (Geri Yükle)': '📥 Import (Restore)',
    'Şifreli yedeğinizi geri yükleyin veya başka bir parola yöneticisinden CSV aktarın.': 'Restore an encrypted backup or import a CSV from another password manager.',
    'Dosya Seç (.vynk / CSV)': 'Choose File (.vynk / CSV)',
    '🔌 MCP & CLI Köprüsü': '🔌 MCP & CLI Bridge',
    'KAPALI': 'OFF',
    'Köprüyü Etkinleştir (Kilitlenene Kadar)': 'Enable Bridge (Until Locked)',
    '🕰️ Zaman Makinesi': '🕰️ Time Machine',
    'Yenile': 'Refresh',
    'Geçmişi Temizle': 'Clear History',
    '⚠️ Tehlikeli Bölge': '⚠️ Danger Zone',
    'Kasadaki tüm verileri kalıcı olarak siler ve fabrika ayarlarına döndürür.': 'Permanently deletes all vault data and restores factory defaults.',
    'Kasayı Tamamen Sıfırla': 'Reset Vault Completely',
    'Yeni Öğe Ekle': 'Add New Item',
    'Öğe Türü': 'Item Type',
    '🔑 Giriş Bilgisi (Hesap & TOTP)': '🔑 Login (Account & TOTP)',
    '🛡️ SSH & age Anahtarı (Sunucu / Dağıtım)': '🛡️ SSH & age Key (Server / Deploy)',
    '📦 Uygulama Ortamı (.env / Servis)': '📦 App Environment (.env / Service)',
    '⚡ API / Gizli Anahtar': '⚡ API / Secret Key',
    '📝 Güvenli Not': '📝 Secure Note',
    '💳 Kredi / Banka Kartı': '💳 Credit / Debit Card',
    'Başlık *': 'Title *',
    'Web Sitesi URL': 'Website URL',
    'Kullanıcı Adı / E-Posta': 'Username / Email',
    'Parola': 'Password',
    '⚡ Güçlü Üret': '⚡ Generate Strong',
    'Parola Geçmişi': 'Password History',
    'Tek Kullanımlık Kurtarma Kodları (2FA)': 'Single-Use Recovery Codes (2FA)',
    'Kart Sahibi': 'Cardholder',
    'Kart Numarası': 'Card Number',
    'Son Kullanma (AA/YY)': 'Expiry (MM/YY)',
    'CVV / Güvenlik Kodu': 'CVV / Security Code',
    'Anahtar Rolü': 'Key Role',
    'Standart SSH / Sunucu Anahtarı': 'Standard SSH / Server Key',
    'Zorlanmış Komut — Yönetici (authorized_keys)': 'Forced Command — Admin (authorized_keys)',
    'Zorlanmış Komut — Dağıtım Kapsamı (-deploy=...)': 'Forced Command — Deploy Scope (-deploy=...)',
    'age Kasa Anahtarı (vault.key)': 'age Vault Key (vault.key)',
    'age Yedekleme Anahtarı (Offsite)': 'age Backup Key (Offsite)',
    'Sunucu / Hedef': 'Server / Target',
    'Dağıtım Kapsamı (-deploy uygulamaları)': 'Deploy Scope (-deploy apps)',
    'OpenSSH Açık Anahtar / Host Key': 'OpenSSH Public Key / Host Key',
    'SSH Özel Anahtarı (İsteğe Bağlı)': 'SSH Private Key (Optional)',
    'Anahtar Parolası (Passphrase)': 'Key Passphrase',
    'age Açık Anahtarı (vault.pub / alıcı)': 'age Public Key (vault.pub / recipient)',
    'age Gizli Anahtarı (vault.key / AGE-SECRET-KEY)': 'age Secret Key (vault.key / AGE-SECRET-KEY)',
    'Proje / Servis Adı': 'Project / Service Name',
    'Ortam / Sunucu Hedefi': 'Environment / Server Target',
    'Ortam Değişkenleri (KEY = VALUE)': 'Environment Variables (KEY = VALUE)',
    '📋 .env Yapıştır': '📋 Paste .env',
    '+ Değişken': '+ Variable',
    'Ayrıştır ve Ekle': 'Parse & Add',
    'API Anahtarı / Client ID': 'API Key / Client ID',
    'API Gizli Anahtarı / Token': 'API Secret / Token',
    'Etiketler': 'Tags',
    '⭐ Favorilere Ekle': '⭐ Add to Favorites',
    'İptal': 'Cancel',
    'Kaydet': 'Save',
    'Kasa içinde ara... (Ctrl + F)': 'Search vault... (Ctrl + F)',
    'Komut Paleti (Ctrl + K)': 'Command Palette (Ctrl + K)',
    'Tema Değiştir (Açık/Koyu)': 'Toggle Theme (Light/Dark)',
    'Otomatik Kilitleme': 'Auto-Lock',
    'Yeni Kayıt Ekle (Ctrl + N)': 'Add New Item (Ctrl + N)',
    'Kasayı Kilitle (Ctrl + L)': 'Lock Vault (Ctrl + L)',
    'Yeniden Üret': 'Regenerate',
    'Panoya Kopyala': 'Copy to Clipboard',
    'Örn: Google Hesabım, Netflix, GitHub...': 'e.g. My Google Account, Netflix, GitHub...',
    'kullanici@posta.com': 'user@mail.com',
    'Parola girin veya üretin...': 'Enter or generate a password...',
    'Base32 gizli anahtar veya otpauth://totp/...': 'Base32 secret or otpauth://totp/...',
    'Göster/Gizle': 'Show/Hide',
    'Tek kullanımlık 2FA kurtarma kodlarını alt alta yapıştırın (örn: ABCDE-FGHIJ)...': 'Paste single-use 2FA recovery codes, one per line (e.g. ABCDE-FGHIJ)...',
    'AD SOYAD': 'FULL NAME',
    'user@203.0.113.10 veya prod-eu': 'user@203.0.113.10 or prod-eu',
    'Boşsa şifresiz anahtar...': 'Leave empty for an unencrypted key...',
    'AGE-SECRET-KEY-1... (veya tüm vault.key dosyasını yapıştırın)': 'AGE-SECRET-KEY-1... (or paste the whole vault.key file)',
    'production, staging veya user@host': 'production, staging or user@host',
    '# .env veya /etc/kadran/notify.conf içeriğini yapıştırın\nPING_TOKEN=...\nTELEGRAM_TOKEN=...': '# Paste a .env or service config file\nPING_TOKEN=...\nTELEGRAM_TOKEN=...',
    'Örn: iş, finans, sosyal, sunucu (virgülle ayırın)': 'e.g. work, finance, social, server (comma separated)',
    'Ekstra bilgiler, kurtarma kodları...': 'Extra info, recovery codes...',
    'Kayıt ara veya komut yaz...': 'Search records or type a command...'
  };

  const ATTRS = ['placeholder', 'title', 'aria-label'];
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'SVG', 'svg', 'TEXTAREA']);
  const entries = []; // { node, attr|null, tr, en, last }

  function norm(s) {
    return s.replace(/\s+/g, ' ').trim();
  }

  function lookup(raw) {
    if (Object.prototype.hasOwnProperty.call(EN, raw)) return EN[raw];
    const n = norm(raw);
    return Object.prototype.hasOwnProperty.call(EN, n) ? EN[n] : null;
  }

  function capture(rootEl) {
    if (!rootEl) return;
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === 1 && SKIP_TAGS.has(node.tagName)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node = walker.currentNode;
    while (node) {
      if (node.nodeType === 3) {
        const raw = node.nodeValue;
        const en = raw && raw.trim() ? lookup(raw) : null;
        if (en) {
          const lead = raw.match(/^\s*/)[0];
          const trail = raw.match(/\s*$/)[0];
          entries.push({ node, attr: null, tr: raw, en: lead + en + trail, last: raw });
        }
      } else if (node.nodeType === 1) {
        ATTRS.forEach(attr => {
          const val = node.getAttribute(attr);
          const en = val ? lookup(val) : null;
          if (en) entries.push({ node, attr, tr: val, en, last: val });
        });
        // TEXTAREA placeholders are attributes (handled above even though children are skipped)
      }
      node = walker.nextNode();
    }
    // Textareas are rejected by the walker; still translate their placeholders
    rootEl.querySelectorAll('textarea[placeholder]').forEach(el => {
      const val = el.getAttribute('placeholder');
      const en = lookup(val);
      if (en) entries.push({ node: el, attr: 'placeholder', tr: val, en, last: val });
    });
  }

  function apply(lang) {
    const toEn = lang === 'en';
    entries.forEach(e => {
      const current = e.attr ? e.node.getAttribute(e.attr) : e.node.nodeValue;
      if (current !== e.last) return; // app.js rewrote it; leave it alone
      const next = toEn ? e.en : e.tr;
      if (next === current) return;
      if (e.attr) e.node.setAttribute(e.attr, next);
      else e.node.nodeValue = next;
      e.last = next;
    });
    document.documentElement.lang = toEn ? 'en' : 'tr';
  }

  root.VynkStaticI18n = { capture, apply, dictionary: EN };
})(typeof window !== 'undefined' ? window : globalThis);
