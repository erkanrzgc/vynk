# Masaüstü Password Manager — Geliştirme Planı

> Amaç: İlk sürümde sadece masaüstünde çalışan, sade, hızlı ve güvenli bir parola yöneticisi geliştirmek.

## 1. Ana Hedef

İlk sürümün temel mantığı:

```text
Uygulamayı aç
    ↓
Ana şifreyi gir
    ↓
Kasayı aç
    ↓
Parolalarını görüntüle / ekle / düzenle
    ↓
Tek tıkla kullanıcı adı veya parolayı kopyala
    ↓
İşin bitince kasa otomatik kilitlensin
```

Kullanıcıyı teknik ayarlarla uğraştırmamak temel öncelik olacak.

İlk sürümde mümkün olduğunca:

- az ekran
- az ayar
- net butonlar
- hızlı kullanım
- sade arayüz
- güvenli varsayılanlar

kullanılacak.

---

# 2. İlk Sürüm Kapsamı

## Olacak

- Masaüstü uygulaması
- Windows desteği
- Linux desteği
- Ana şifre ile kasa açma
- Parola kayıtları oluşturma
- Parola düzenleme
- Parola silme
- Arama
- Favoriler
- Kullanıcı adı kopyalama
- Parola kopyalama
- Parola oluşturucu
- Güvenli notlar
- Otomatik kilitleme
- Yerel şifreli kasa
- Şifreli yedek alma
- Şifreli yedeği geri yükleme
- Açık/koyu tema
- Basit ayarlar ekranı

---

# 3. İlk Sürümde Olmayacak

V1'i gereksiz yere büyütmemek için aşağıdakiler daha sonra yapılacak:

- Mobil uygulama
- Browser extension
- Tarayıcı autofill
- Cloud sync
- Kullanıcı hesabı
- Sunucu
- Web panel
- Takım / aile paylaşımı
- TOTP authenticator
- Passkey yönetimi
- SSH key yönetimi
- Dosya eki
- Organizasyon sistemi
- Acil durum erişimi

İlk sürüm tamamen:

```text
LOCAL-FIRST
OFFLINE
DESKTOP-ONLY
```

olacak.

---

# 4. Kullanıcı Deneyimi

Uygulama teknik görünmemeli.

Kullanıcıya:

```text
Argon2
AES
XChaCha
nonce
salt
vault key
```

gibi terimler gösterilmemeli.

Bunlar arka planda çalışmalı.

Kullanıcı sadece şunları görmeli:

```text
Ana Şifre
Kasa
Yeni Kayıt
Parola Oluştur
Kopyala
Düzenle
Sil
Kilitle
```

---

# 5. İlk Açılış

İlk açılış ekranı:

```text
Hoş Geldiniz

Yeni bir kasa oluşturun.

Ana Şifre
[________________]

Ana Şifre Tekrar
[________________]

[ Kasayı Oluştur ]
```

Altında küçük bir uyarı:

> Ana şifrenizi unutursanız kasanız kurtarılamayabilir.

Fazladan teknik açıklama gösterilmeyecek.

---

# 6. Ana Ekran

Ana ekran mümkün olduğunca sade olacak.

Örnek:

```text
┌─────────────────────────────────────────────┐
│ Password Manager                    🔒      │
├─────────────────────────────────────────────┤
│ 🔍 Parolalarda ara...                       │
├─────────────────────────────────────────────┤
│                                             │
│ GitHub                                      │
│ erkan@example.com                  ☆        │
│                                             │
│ Google                                      │
│ example@gmail.com                  ★        │
│                                             │
│ Discord                                     │
│ erkan123                           ☆        │
│                                             │
├─────────────────────────────────────────────┤
│                         + Yeni Kayıt        │
└─────────────────────────────────────────────┘
```

---

# 7. Kayıt Detayı

Bir kayıt açıldığında:

```text
GitHub

Kullanıcı Adı
erkan@example.com        [Kopyala]

Parola
••••••••••••••••        [Göster] [Kopyala]

Web Sitesi
github.com

Not
Kişisel GitHub hesabı

[Düzenle]
```

Kullanıcı parolayı görmek zorunda kalmadan kopyalayabilmeli.

---

# 8. Yeni Kayıt Ekranı

Sadece gerekli alanlar:

```text
Başlık
Kullanıcı Adı
Parola
Web Sitesi
Not
Favori
```

Parola alanının yanında:

```text
[ Oluştur ]
```

butonu bulunmalı.

---

# 9. Parola Oluşturucu

Basit mod varsayılan olacak.

```text
Uzunluk: 20

☑ Büyük harf
☑ Küçük harf
☑ Rakam
☑ Sembol

[ Yeni Parola Oluştur ]

xT8@R7!vN2#kP9mQ4sZ1

[ Kopyala ]
```

Kullanıcı ayar yapmasa bile güçlü bir parola üretilmeli.

Varsayılan:

```text
20 karakter
büyük harf
küçük harf
rakam
sembol
```

---

# 10. Teknoloji Seçimi

İlk sürüm için önerilen yapı:

```text
Tauri
React
TypeScript
Rust
SQLite
```

## Neden Tauri?

- Hafif
- Masaüstü uygulaması için uygun
- Windows desteği iyi
- Linux desteği iyi
- Electron'a göre daha düşük kaynak kullanımı
- Rust backend kullanılabilir
- Güvenlik açısından iyi bir temel sağlar

---

# 11. Proje Yapısı

```text
password-manager/
│
├── src/
│   ├── components/
│   ├── pages/
│   ├── hooks/
│   ├── stores/
│   └── utils/
│
├── src-tauri/
│   ├── src/
│   │   ├── crypto/
│   │   ├── vault/
│   │   ├── database/
│   │   └── commands/
│   │
│   └── Cargo.toml
│
├── docs/
│   ├── SECURITY.md
│   ├── ARCHITECTURE.md
│   └── CRYPTOGRAPHY.md
│
└── plan.md
```

---

# 12. Kasa Mantığı

Kullanıcı ana şifreyi girer.

Arka planda:

```text
Ana Şifre
    ↓
Argon2id
    ↓
Anahtar
    ↓
Kasa Anahtarı Açılır
    ↓
Parolalar Çözülür
```

Kullanıcı bunu görmez.

---

# 13. Şifreleme

Ana şifre doğrudan kayıtları şifrelemek için kullanılmamalı.

Doğru yapı:

```text
Ana Şifre
    ↓
Argon2id
    ↓
Key Encryption Key
    ↓
Kasa Anahtarı
    ↓
Kayıtlar
```

Kasa anahtarı uygulama tarafından rastgele oluşturulmalı.

---

# 14. Önerilen Kriptografi

KDF:

```text
Argon2id
```

Şifreleme:

```text
XChaCha20-Poly1305
```

Alternatif:

```text
AES-256-GCM
```

Rastgele veri:

```text
OS Secure Random
```

Kendi kriptografi algoritmamızı yazmayacağız.

---

# 15. Veritabanı

Yerel veritabanı:

```text
SQLite
```

Ama hassas veriler plaintext tutulmayacak.

Örnek tablo:

```text
vault_items
-----------
id
encrypted_data
created_at
updated_at
favorite
```

Şunlar plaintext saklanmamalı:

```text
kullanıcı adı
parola
not
URL
başlık
```

Mümkün olduğunca kayıt tek bir şifreli blob olarak tutulmalı.

---

# 16. Basit Veri Modeli

Uygulama içinde:

```json
{
  "id": "uuid",
  "title": "GitHub",
  "username": "user@example.com",
  "password": "secret",
  "url": "https://github.com",
  "notes": "",
  "favorite": true
}
```

Bu veri veritabanına gitmeden önce şifrelenir.

---

# 17. Otomatik Kilitleme

Varsayılan:

```text
10 dakika
```

Kullanıcı ayarlardan değiştirebilir:

```text
1 dakika
5 dakika
10 dakika
30 dakika
Uygulama kapanınca
```

İlk sürümde mümkün olduğunca güvenli varsayılan kullanılmalı.

---

# 18. Clipboard Güvenliği

Parola kopyalandığında:

```text
30 saniye sonra clipboard temizlensin.
```

Ayarlar:

```text
15 saniye
30 saniye
60 saniye
Kapalı
```

Varsayılan:

```text
30 saniye
```

---

# 19. Kasa Kilitlendiğinde

Kasa kilitlenince:

- decrypted kayıtlar RAM'den bırakılmalı
- anahtarlar bırakılmalı
- açık kayıt ekranı kapanmalı
- kullanıcı tekrar ana şifre girmeli

JavaScript tarafında mümkün olduğunca az hassas veri tutulmalı.

---

# 20. Arama

Arama tamamen cihaz üzerinde yapılacak.

```text
Kasa açılır
↓
Veriler RAM'de çözülür
↓
Arama lokal yapılır
```

Sunucu olmadığı için hiçbir veri cihaz dışına çıkmaz.

---

# 21. Favoriler

Kullanıcının sık kullandığı kayıtlar:

```text
★ GitHub
★ Google
★ Discord
```

ana ekranın üst kısmında gösterilebilir.

Bu özellik kullanımı hızlandırır.

---

# 22. Güvenli Not

Kullanıcı isterse sadece metin saklayabilir.

Örnek:

```text
Başlık:
Sunucu Bilgileri

Not:
...
```

Bütün not içeriği şifreli tutulacak.

---

# 23. Yedekleme

İlk sürümde cloud sync yerine:

```text
Şifreli Yedek Oluştur
```

özelliği olacak.

Dosya örneği:

```text
my-vault.backup
```

Dosyanın içeriği tamamen şifreli olacak.

---

# 24. Geri Yükleme

Ana ekranda:

```text
Yedekten Geri Yükle
```

kullanıcı backup dosyasını seçer.

Sonra:

```text
Ana Şifrenizi Girin
```

ve kasa açılır.

---

# 25. Plaintext Export

İlk sürümde mümkünse hiç eklenmemeli.

Çünkü kullanıcı yanlışlıkla:

```text
passwords.csv
```

oluşturup bilgisayarında bırakabilir.

V1 için:

```text
SADECE ŞİFRELİ YEDEK
```

yeterli.

---

# 26. Ayarlar

Ayarlar ekranı küçük tutulmalı.

```text
Tema
- Sistem
- Açık
- Koyu

Otomatik Kilitleme
- 1 dk
- 5 dk
- 10 dk
- 30 dk

Clipboard Temizleme
- 15 sn
- 30 sn
- 60 sn
- Kapalı

Ana Şifreyi Değiştir

Şifreli Yedek Oluştur

Yedekten Geri Yükle
```

Bundan fazlası ilk sürümde gerekli değil.

---

# 27. Ana Şifre Değiştirme

Akış:

```text
Eski Ana Şifre
       ↓
Kasa Anahtarı Açılır
       ↓
Yeni Ana Şifre
       ↓
Yeni Argon2id Anahtarı
       ↓
Kasa Anahtarı Tekrar Şifrelenir
```

Bütün kayıtları yeniden şifrelemek zorunda kalmamak tercih edilir.

---

# 28. Hatalı Ana Şifre

Yanlış parola girildiğinde:

```text
Ana şifre yanlış.
```

yeterli.

Teknik hata gösterilmemeli.

Örneğin kullanıcıya şunlar gösterilmemeli:

```text
AEAD decrypt failed
Argon2 verification failed
invalid authentication tag
```

---

# 29. Hata Mesajları

İyi:

```text
Kasayı açamadık.
Ana şifrenizi kontrol edin.
```

Kötü:

```text
CryptoError: Failed to decrypt encrypted_blob
```

Teknik log ayrı tutulabilir ama hassas veri içermemeli.

---

# 30. Loglama

Asla loglanmamalı:

```text
ana şifre
parola
kullanıcı adı
notlar
kasa anahtarı
şifreleme anahtarı
clipboard içeriği
```

Loglar sadece:

```text
uygulama başladı
veritabanı açıldı
backup oluşturuldu
ayar değiştirildi
```

gibi güvenli olayları içermeli.

---

# 31. UI Tasarım İlkeleri

Arayüz:

```text
minimal
modern
premium
hızlı
```

olmalı.

Fazla kart, popup ve menü kullanılmamalı.

Ana navigasyon:

```text
Parolalar
Notlar
Favoriler
Ayarlar
```

yeterli.

---

# 32. Klavye Kısayolları

Kullanımı kolaylaştırmak için:

```text
Ctrl + N
Yeni kayıt

Ctrl + F
Ara

Ctrl + L
Kasayı kilitle
```

İleri sürümde ek kısayollar eklenebilir.

---

# 33. İlk Sürüm Ekranları

Sadece şu ekranlar yeterli:

```text
1. İlk Kurulum
2. Kilit Ekranı
3. Ana Kasa
4. Kayıt Detayı
5. Yeni / Düzenle Kayıt
6. Parola Oluşturucu
7. Güvenli Not
8. Ayarlar
```

Toplam yaklaşık 8 temel ekran.

---

# 34. Güvenlik Testleri

Minimum testler:

- doğru ana şifre kasayı açıyor
- yanlış ana şifre kasayı açmıyor
- değiştirilmiş encrypted data açılamıyor
- kayıt ekleme çalışıyor
- kayıt düzenleme çalışıyor
- kayıt silme çalışıyor
- backup geri yükleme çalışıyor
- clipboard zamanında temizleniyor
- otomatik kilitleme çalışıyor

---

# 35. Geliştirme Aşamaları

## Aşama 1 — Proje İskeleti

- [ ] Tauri projesini oluştur
- [ ] React + TypeScript kur
- [ ] Rust backend oluştur
- [ ] SQLite bağlantısını hazırla
- [ ] temel UI temasını oluştur

---

## Aşama 2 — Crypto Core

- [ ] secure random sistemi
- [ ] Argon2id
- [ ] kasa anahtarı oluşturma
- [ ] kasa anahtarını şifreleme
- [ ] kayıt şifreleme
- [ ] kayıt çözme
- [ ] crypto testleri

Bu aşama bitmeden UI özelliklerini büyütme.

---

## Aşama 3 — İlk Kasa

- [ ] ilk kurulum
- [ ] ana şifre oluşturma
- [ ] kasa açma
- [ ] kasa kilitleme
- [ ] otomatik kilitleme

---

## Aşama 4 — Parola Kayıtları

- [ ] kayıt ekle
- [ ] kayıt listele
- [ ] kayıt görüntüle
- [ ] kayıt düzenle
- [ ] kayıt sil
- [ ] arama
- [ ] favoriler

---

## Aşama 5 — Kullanım Kolaylığı

- [ ] tek tık kullanıcı adı kopyalama
- [ ] tek tık parola kopyalama
- [ ] clipboard otomatik temizleme
- [ ] parola göster/gizle
- [ ] parola oluşturucu
- [ ] klavye kısayolları

---

## Aşama 6 — Güvenli Notlar

- [ ] not oluştur
- [ ] not düzenle
- [ ] not sil
- [ ] not ara

---

## Aşama 7 — Backup

- [ ] şifreli backup oluştur
- [ ] backup dosyasını doğrula
- [ ] backup geri yükle
- [ ] bozuk backup testi

---

## Aşama 8 — UI Polish

- [ ] açık tema
- [ ] koyu tema
- [ ] boş ekran tasarımları
- [ ] loading ekranları
- [ ] hata mesajları
- [ ] ikonlar
- [ ] sade animasyonlar

---

## Aşama 9 — Güvenlik Kontrolü

- [ ] plaintext veritabanı kontrolü
- [ ] log kontrolü
- [ ] dependency audit
- [ ] secret scan
- [ ] backup güvenlik testi
- [ ] clipboard testi
- [ ] memory kullanım incelemesi

---

## Aşama 10 — v1.0

İlk sürüm:

```text
Windows
Linux
Local Vault
Offline
No Account
No Cloud
No Browser Extension
```

---

# 36. V1 Tamamlanmış Sayılma Şartları

V1 hazır sayılabilmesi için:

- [ ] kullanıcı kasa oluşturabiliyor
- [ ] ana şifre ile kasayı açabiliyor
- [ ] kayıt ekleyebiliyor
- [ ] kayıt düzenleyebiliyor
- [ ] kayıt silebiliyor
- [ ] kayıt arayabiliyor
- [ ] kullanıcı adını tek tıkla kopyalayabiliyor
- [ ] parolayı tek tıkla kopyalayabiliyor
- [ ] güçlü parola oluşturabiliyor
- [ ] güvenli not oluşturabiliyor
- [ ] kasa otomatik kilitleniyor
- [ ] backup alınabiliyor
- [ ] backup geri yüklenebiliyor
- [ ] database içinde plaintext parola bulunmuyor
- [ ] loglarda hassas bilgi bulunmuyor
- [ ] Windows build çalışıyor
- [ ] Linux build çalışıyor

---

# 37. Sonraki Sürümler

## v1.1

- daha iyi arama
- etiketler
- klasörler
- parola gücü göstergesi
- duplicate password uyarısı
- eski parola geçmişi

## v1.2

- Windows Hello
- Touch ID / biometrics destekli masaüstü kilit açma
- sistem tray
- hızlı arama penceresi
- global shortcut

## v2.0

İhtiyaç gerçekten oluşursa:

- hesap sistemi
- encrypted cloud sync
- çoklu cihaz
- self-hosted server

## v3.0

Daha sonra:

- browser extension
- autofill
- mobil uygulama

---

# 38. Yapılmaması Gerekenler

```text
❌ İlk sürümde cloud sistemi kurmak
❌ Browser extension ile başlamak
❌ Mobil uygulama eklemek
❌ Kullanıcıyı 50 ayarla uğraştırmak
❌ Gereksiz hesap sistemi eklemek
❌ Ana şifreyi saklamak
❌ Plaintext parola saklamak
❌ Kendi crypto algoritmanı yazmak
❌ Math.random() ile güvenlik verisi üretmek
❌ Hassas verileri loglamak
❌ İlk sürümü gereksiz özelliklerle şişirmek
```

---

# 39. İlk Sprint

İlk geliştirme sprintinde sadece şunları yap:

```text
1. Tauri + React + TypeScript projesi
2. Rust crypto modülü
3. Argon2id
4. Random vault key
5. Vault key encryption
6. Item encryption/decryption
7. SQLite encrypted storage
8. İlk kurulum ekranı
9. Kilit ekranı
10. Basit parola listesi
```

Bu sprint sonunda hedef:

> Kullanıcı uygulamayı açıp bir ana şifre oluşturabilsin, bir kayıt ekleyebilsin, uygulamayı kapatıp tekrar açtığında ana şifresiyle kayıtlarını güvenli şekilde geri görebilsin.

---

# 40. Temel Ürün Prensibi

Bu uygulamanın farkı özellik sayısı değil:

```text
Basitlik
+
Hız
+
Güvenlik
```

olmalı.

Kullanıcının parola yöneticisini kullanmak için parola yöneticisi öğrenmesine gerek kalmamalı.

**V1 hedefi: güvenli ama sıkıcı derecede kolay bir masaüstü parola yöneticisi.**
