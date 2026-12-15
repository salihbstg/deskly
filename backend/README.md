# Deskly Backend

Deskly, çok kiracılı (multi-tenant) bir müşteri destek (ticket) SaaS'ının backend'idir. Her şirket kendi çalışanları, müşterileri ve ticket'larıyla izole çalışır. Bu README geliştiricinin projeyi sıfırdan çalıştırabilmesi için yazıldı; iş kuralları için [docs/business-rules.md](../docs/business-rules.md) ve [docs/requirements.md](../docs/requirements.md) dosyalarına bakın.

## 1. Özellikler

- Şirket bazlı tenant izolasyonu; her sorgu oturumdaki `companyId` ile sınırlanır.
- Merkezi giriş: e-posta ve parolayla tek hesap; şirket üyeliği kişinin onayıyla bağlanır.
- Misafir (guest) ticket erişimi: e-posta doğrulamalı ticket açma ve tek ticket'a özel erişim oturumu.
- Ticket yaşam döngüsü: `OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`; otomatik kapanma.
- Ticket atama, devir ve atama geçmişi.
- Müşteri onayı, engelleme (blocked e-posta) ve e-posta değişikliği (doğrulama gerektirir).
- Cloudinary üzerinde ticket ekleri (PNG, JPEG, PDF, TXT).
- Transactional outbox ile e-posta bildirimleri (Resend).
- İsteğe bağlı telemetri (NestJS Observe).

## 2. Teknoloji yığını

| Alan | Teknoloji |
| --- | --- |
| Çatı | NestJS 12 (ESM, `"type": "module"`), Express platformu |
| Veritabanı | PostgreSQL, TypeORM 1.x, `pg` |
| Kimlik | `@nestjs/jwt` (HS256, 15 dakika) + sunucu taraflı oturum |
| Dosya depolama | Cloudinary (`cloudinary` 2.x) |
| E-posta | Resend (`resend`); geliştirmede test taşıyıcısı |
| Zamanlayıcı | `@nestjs/schedule` |
| Test | Vitest 4, Supertest |
| Lint / format | oxlint (type-aware), Prettier |
| Dil | TypeScript 6 |

## 3. Mimari ve modül yapısı

```
backend/
├── src/
│   ├── main.ts                  # Bootstrap: configureApp + shutdown hooks
│   ├── app.module.ts            # Kök modül, TypeORM, global filtreler
│   ├── common/                  # Hata filtreleri, env doğrulama, rate limit, pagination
│   ├── security/                # AuthGuard, decorator'lar, JWT, giriş ve erişim servisleri
│   ├── company/                 # Şirket, erişim modu (OPEN / RESTRICTED / SITE_ACCOUNT)
│   ├── user/                    # Personel (FOUNDER, EMPLOYEE)
│   ├── customer/                # Müşteri, onay, engel listesi, e-posta değişikliği
│   ├── category/                # Ticket kategorileri
│   ├── ticket/                  # Ticket, mesaj, ek, durum, atama, otomatik kapanma
│   ├── email/                   # Outbox, outbox worker, token'lar, şablonlar, Resend
│   ├── storage/                 # Cloudinary depolama
│   ├── observability/           # Opsiyonel telemetri
│   └── database/
│       ├── data-source.ts       # TypeORM CLI veri kaynağı
│       └── migrations/          # Migration dosyaları
└── test/                        # E2E testleri ve test yardımcıları
```

Önemli kurallar:

- **Yetkilendirme deny-by-default:** `AuthGuard` global olarak kayıtlıdır. Dekoratörü olmayan route reddedilir; açık route için `@Public()`, personel için `@Roles(...)`, müşteri ve misafir için `@Requesters()` kullanılır.
- **Entity ve şema eşitliği:** `test/migrations.e2e-spec.ts` entity tanımları ile migration zincirinin aynı şemayı ürettiğini doğrular.
- **Yazma sırası:** şirket satırı kilitlenir, ardından müşteri ve ticket. Değişiklikler tek transaction'da yapılır.
- **Hata kodları:** API hata kodları [API_ERRORS.md](API_ERRORS.md) dosyasında listelenir.

## 4. Gereksinimler

- Node.js: `package.json` içinde sürüm kısıtı (`engines`) yoktur. `@types/node` 24 ile hizalı bir LTS sürüm kullanılması önerilir. Bu sürüm doğrulanmadı.
- npm (repoda `package-lock.json` var; `npm ci` önerilir).
- PostgreSQL. Sürüm kısıtı kodda belirtilmemiştir; migration'lar `uuid-ossp` tabanlı `uuid_generate_v4()` ve kısmi (partial) unique index kullanır, bu nedenle eski sürümlerde doğrulama yapılmalıdır.
- Cloudinary hesabı (ek yükleme için).
- Resend hesabı (yalnızca `EMAIL_TRANSPORT=resend` ile gerçek e-posta göndermek için).

## 5. Yerel geliştirme kurulumu

```bash
cd backend
npm ci
cp .env.example .env     # ardından değerleri doldurun (bkz. bölüm 7)
```

`.env` dosyası `backend/` içinde okunur (`ConfigModule`, `envFilePath: '.env'`). Gerçek değerleri `.env` içinde tutun; repoya eklemeyin.

## 6. PostgreSQL yapılandırması

1. Yerel bir PostgreSQL sunucusu çalıştırın ve geliştirme veritabanını oluşturun.
2. `DATABASE_URL` değerini ayarlayın:

   ```
   DATABASE_URL=postgres://KULLANICI:PAROLA@localhost:5432/deskly
   ```

3. Uygulama `synchronize: false` ile çalışır; şema yalnızca migration'larla değişir (bkz. bölüm 8).
4. E2E testleri kendi veritabanlarını oluşturur (`deskly_test_<rastgele>`) ve işleri bitince siler. Bu nedenle `DATABASE_URL`'in kullanıcısı `CREATE DATABASE` yetkisine sahip olmalıdır. Testleri çalıştırırken `DATABASE_URL` geliştirme veritabanınızı değil, sunucunun bakım veritabanını (`postgres`) göstermelidir. Testler mevcut veritabanına yazmaz, ancak bu ayar yanlışlıkla geliştirme veritabanına bağlanmayı önler.

## 7. Ortam değişkenleri

Tam liste `.env.example` dosyasındadır. Aşağıdaki tablo kaynak koddaki kullanımdan çıkarılmıştır. "Zorunlu" sütunu, uygulamanın açılışta reddettiği değerleri ifade eder; production dışı ortamlarda (`NODE_ENV` production değilken) çoğu değer varsayılanla çalışır.

| Değişken | Ne işe yarar | Zorunlu | Örnek değer |
| --- | --- | --- | --- |
| `DATABASE_URL` | PostgreSQL bağlantısı (`postgres://` veya `postgresql://`) | Evet | `postgres://user:password@localhost:5432/deskly` |
| `PORT` | HTTP portu (varsayılan 3000) | Hayır | `3000` |
| `NODE_ENV` | `production` ise açılışta yapılandırma denetimi çalışır; `prod` ile başlayan ama tam `production` olmayan değer açılışı durdurur | Production için evet | `production` |
| `JWT_SECRET` | JWT imza anahtarı, en az 32 karakter | Evet | `<32+ karakter rastgele değer>` |
| `EMAIL_TRANSPORT` | `resend` ise Resend; diğer değerler test taşıyıcısıdır (e-posta göndermez) | Production'da `resend` | `test` |
| `RESEND_API_KEY` | Resend API anahtarı | `resend` için evet | `<Resend anahtarı>` |
| `EMAIL_FROM` | Gönderici: `a@b.com` veya `Ad <a@b.com>` | `resend` için evet | `Deskly <destek@ornek.com>` |
| `APP_URL` | E-posta bağlantılarının kök adresi; production'da `https://`, sondaki `/` yok | Production'da evet (varsayılan `http://localhost:3000`) | `https://destek.ornek.com` |
| `OUTBOX_WORKER_ENABLED` | `false` ise outbox worker çalışmaz | Hayır (varsayılan açık) | `true` |
| `TICKET_AUTO_CLOSE_ENABLED` | `false` ise otomatik kapanma çalışmaz | Hayır (varsayılan açık) | `true` |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary hesap adı | Evet (her ortamda; eksikse açılış başarısız olur) | `<hesap adı>` |
| `CLOUDINARY_API_KEY` | Cloudinary API anahtarı | Evet (her ortamda) | `<Cloudinary anahtarı>` |
| `CLOUDINARY_API_SECRET` | Cloudinary API sırrı | Evet (her ortamda) | `<Cloudinary sırrı>` |
| `UPLOAD_TMP_DIR` | Yükleme geçici dizini; mutlak yol olmalı, boşsa sistem geçici dizini | Hayır | `C:/deskly/tmp` |
| `STORAGE_ENV` | Cloudinary klasörünü (`deskly/{STORAGE_ENV}/`) belirler; yalnızca `a-z`, `0-9`, `-`; `development` production'da yasak | Production'da evet; yoksa `NODE_ENV`, o da yoksa `development` | `production` |
| `STORAGE_INSTALLATION_ID` | Kuruluma özgü UUID; yazma ve silme yalnızca bu klasörde yapılır. Tanımsız veya geçersizse yazımlar `unassigned` klasörüne gider ve depo temizliği yapılmaz. Klonlama veya yedekten dönme sonrası değiştirilmeli | Production'da evet; geliştirmede önerilir | `<UUID>` |
| `STORAGE_CLEANUP_MODE` | Yalnızca tam olarak `delete` ise silme yapılır; diğer her değer (boş dahil) yalnızca raporlar | Hayır (varsayılan dry-run) | `dry-run` |
| `STORAGE_CLEANUP_MAX_DELETES` | Bir turdaki en fazla aday sayısı; aşılırsa hiçbir şey silinmez. Boş bırakılırsa 100; negatif veya sayı olmayan değer silmeyi durdurur | Hayır (varsayılan 100) | `100` |
| `STORAGE_CLEANUP_MAX_DELETE_RATIO` | Toplam kayıt içindeki en fazla aday oranı (0 < oran ≤ 1). Oran yalnızca aday sayısı 10'u aştığında uygulanır; boş bırakılırsa 0.2; geçersiz değer silmeyi durdurur | Hayır (varsayılan 0.2) | `0.2` |
| `TRUST_PROXY` | Güvenilen proxy: hop sayısı veya IP/CIDR listesi; boşsa hiçbir proxy'ye güvenilmez, `true` kabul edilmez | Hayır | `1` |
| `CORS_ORIGINS` | Virgülle ayrılmış tam origin listesi; boşsa CORS kapalı, `*` kabul edilmez | Hayır | `https://panel.ornek.com` |
| `AUTH_COOKIE_PATH` | Refresh çerezinin tarayıcıdaki yolu; boşsa `/api/auth` | Hayır | `/auth` |
| `OBSERVE_ENABLED` | `true` ise telemetri yüklenir | Hayır (varsayılan kapalı) | `false` |
| `OBSERVE_APP_KEY` | Telemetri uygulama anahtarı; `OBSERVE_ENABLED=true` iken zorunlu | Koşullu | `<Observe anahtarı>` |
| `OBSERVE_APP_SECRET` | Telemetri uygulama sırrı; `OBSERVE_ENABLED=true` iken zorunlu | Koşullu | `<Observe sırrı>` |

Notlar:

- `.env` dosyası telemetri tarafından da okunur; ortam değişkenleri dosyadaki değerlerin önündedir.
- Production denetimi `NODE_ENV=production` ile çalışır ve hata mesajlarında değer yazmaz. Doğrulanan değişkenler: `DATABASE_URL`, `JWT_SECRET`, `EMAIL_TRANSPORT`, `RESEND_API_KEY`, `EMAIL_FROM`, `APP_URL`, `STORAGE_ENV`, `STORAGE_INSTALLATION_ID` ve üç Cloudinary değişkeni.
- Cloudinary'ye erişilememesi açılışı engellemez; yalnızca eksik ayar engeller.
- **Cloudinary değişkenleri (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) her ortamda zorunludur.** `CloudinaryStorage.onModuleInit` bunları okur; biri tanımsızsa uygulama geliştirmede de açılmaz. Production'da `assertProductionEnv` aynı kontrolü daha önce ve ayrıntılı mesajla yapar.
- Development ile production arasındaki fark: production'da `STORAGE_ENV`, `STORAGE_INSTALLATION_ID`, Resend ayarları ve `APP_URL` kontrolü de zorunludur; geliştirmede bunlar eksik olabilir (`STORAGE_ENV` yoksa `development`, kurulum kimliği yoksa `unassigned` klasörü ve temizlik kapalı).

## 8. Migration

Migration dosyaları `src/database/migrations/` altındadır ve `src/database/data-source.ts` ile TypeORM CLI'a tanıtılır.

**Üretim (derlenmiş çıktı):**

```bash
npm run build
npm run migration:show:prod          # uygulanan ve bekleyen migration'lar
PGOPTIONS="-c lock_timeout=5s" npm run migration:run:prod
```

PowerShell (Windows):

```powershell
npm run build
npm run migration:show:prod
$env:PGOPTIONS = "-c lock_timeout=5s"
npm run migration:run:prod
Remove-Item Env:PGOPTIONS            # oturumda kalmasın
```

`PGOPTIONS` değişkeni `pg` sürücüsü tarafından okunur (`node_modules/pg/lib/connection-parameters.js`, `options` anahtarı için `PGOPTIONS`). TypeORM bağlantıyı bu sürücüyle kurduğu için ayar migration oturumuna uygulanır. Bu, yerelde TypeORM `DataSource` üzerinden doğrulandı: `SHOW lock_timeout` değeri ortam değişkeni yokken `0`, `PGOPTIONS="-c lock_timeout=5s"` ile `5s` çıktı. Sınır yalnızca kilit beklemesini keser; migration'ın toplam süresini sınırlamaz. Komut her seferinde yeni bir oturum açtığı için ayar tek çalıştırmayla sınırlıdır.

Bu komutlar `dist/database/data-source.js` dosyasını kullanır ve `DATABASE_URL`'in gösterdiği veritabanına uygulanır. Repoda Docker veya CI yapılandırması yoktur; migration, yeni sürümden önce ayrı bir adım olarak çalıştırılmalıdır (bkz. [OPERATIONS.md](OPERATIONS.md#migration)).

**Geliştirme:**

- `package.json` içinde geliştirme için migration çalıştırma, oluşturma veya geri alma scripti yoktur. `typeorm` CLI komutları doğrudan kullanılabilir (ör. `npx typeorm migration:run -d src/database/data-source.ts`), ancak bu komutun TypeScript üzerinde çalıştığı bu README'de doğrulanmadı.
- Yeni migration'ı elle yazın; dosya adı zaman damgası ile başlamalı ve sınıf adı dosya adıyla aynı olmalıdır (mevcut örnek: `1797190000000-AddCustomerEmailChange.ts`). Enum ve CHECK değişikliklerinde mevcut migration'ların yaptığı gibi tipi yeniden oluşturun, çünkü `ALTER TYPE ... ADD VALUE` aynı transaction'da kullanılamaz.
- `down` yolunu da yazın ve `test/migrations.e2e-spec.ts` ile doğrulayın.

## 9. Uygulamayı geliştirme ortamında çalıştırma

```bash
npm run start:dev        # watch modunda
npm run start:debug      # debugger ile watch modunda
```

Varsayılan adres: `http://localhost:3000`. Geliştirmede `EMAIL_TRANSPORT=test` ise e-postalar gönderilmez; içerik loglanmaz.

## 10. Test, lint ve build komutları

| Komut | Ne yapar |
| --- | --- |
| `npm test` | Unit testler (`vitest run`, `*.spec.ts`) |
| `npm run test:watch` | Unit testler, izleme modu |
| `npm run test:cov` | Unit testler, kapsam raporu |
| `npm run test:debug` | Unit testler, tek dosya sırası ile debugger |
| `npm run test:e2e` | E2E testler (`vitest run --config ./vitest.config.e2e.ts`); geçici veritabanları oluşturur ve siler |
| `npm run lint` | `oxlint --type-aware src/ test/` |
| `npm run format` | Prettier ile `src/` ve `test/` dosyalarını biçimlendirir |
| `npm run build` | `nest build`; çıktı `dist/` |
| `npx tsc --noEmit` | Tip denetimi (script olarak tanımlı değil) |

E2E testleri, dış ağa çıkmayı engelleyen `test/utils/no-network.ts` ve sahte Cloudinary (`test/utils/fake-cloudinary.ts`) ile çalışır; gerçek Resend veya Cloudinary istekleri gönderilmez.

## 11. Swagger ve API dokümantasyonu

Projede Swagger / OpenAPI entegrasyonu **yoktur**. API sözleşmesi için kaynaklar:

- Hata kodları: [API_ERRORS.md](API_ERRORS.md)
- İş kuralları ve ticket akışı: [docs/business-rules.md](../docs/business-rules.md)
- Ürün gereksinimleri: [docs/requirements.md](../docs/requirements.md)

Başlıca endpoint grupları (controller'lardan): `/auth/*` (giriş ve erişim bağlantıları, oturumlar, e-posta değişikliği onayı), `/me`, `/customers`, `/blocked-emails`, `/tickets` (personel), `/my/tickets` (müşteri ve misafir). Tam ve güncel endpoint listesi bu README'de yer almaz.

## 12. Authentication ve tenant izolasyonu

- **Access token:** HS256, `JWT_SECRET` ile imzalanır, 15 dakika geçerlidir. İçeriği: `sub`, `companyId`, `type` (`staff`, `customer` veya `guest`), `sid` (oturum, zorunlu); misafir token'ında ayrıca `ticketId`.
- **Oturum:** `auth_sessions` kaydı; iptal edilince veya süresi dolunca access token da geçmez. Refresh oturumu yalnızca hesap (30/90 gün) ve misafir (7/30) içindir; personel (7/30) ve müşteri (30/90) süreleri hesap oturumundan üyelik token'ı alınırken uygulanır.
- **Refresh token:** `HttpOnly; Secure; SameSite=Strict` çerez (`deskly_rt_account`, `deskly_rt_guest_{ticketId}`), veritabanında yalnızca SHA-256 özeti. Her yenilemede değişir; 10 saniyelik toleranstan sonra eskisi yeniden gelirse oturum iptal edilir.
- **CSRF:** `/auth/refresh` ve `/auth/logout` `X-Deskly-CSRF: 1` başlığı ister; `Origin` varsa aynı origin, `APP_URL` veya `CORS_ORIGINS` olmalıdır. Giriş uçları bu denetimi geçmeyen isteğe çerez yazmaz.
- **Doğrulama:** `AuthGuard` her istekte imzayı ve süreyi doğrular; ardından şirketin aktifliğini ve hesabın (personel, müşteri) veya ticket'ın hâlâ geçerli olduğunu veritabanından kontrol eder. Personel rolü token'dan değil veritabanından okunur.
- **Tenant izolasyonu:** `companyId` yalnızca imzalı token'dan alınır; istemcinin gönderdiği `x-company-id` gibi başlıklar ve query parametreleri yok sayılır. Her sorgu bu değerle sınırlanır.
- **Giriş:** `POST /auth/account/sessions` hesap oturumu açar; `POST /auth/context` seçilen üyelik için personel veya müşteri token'ı verir.
- **Misafir erişimi:** `POST /auth/ticket-access-requests` ile gönderilen bağlantı, yalnızca o adrese ait açık ticket'ı kapsar.
- **Oturum geçersizleme:** müşteri ve misafir token'ları `ver` alanı ile (müşteri `session_version`, ticket `access_version`) doğrulanır; e-posta değişikliğinde eski oturumlar düşer. Pasif üyelik veya şirketin token'ı hemen reddedilir; hesap oturumu açık kalır.
- **Rate limit:** giriş ve bağlantı uçları, istek başına ve adres başına sınırlıdır. Sınır bellek içi (`Map`) tutulur; birden fazla süreçte çalışırken her süreç kendi sayacını tutar (bkz. [OPERATIONS.md](OPERATIONS.md#reverse-proxy-ve-rate-limit)).

## 13. Cloudinary dosya yükleme yapılandırması

- Dosyalar `authenticated` tipte, `deskly/{STORAGE_ENV}/{STORAGE_INSTALLATION_ID}/` klasöründe saklanır. Okuma yalnızca bu ortamın klasörü için yapılır.
- Yüklemeler `upload_stream` ile yapılır ve geçici dosyalar `UPLOAD_TMP_DIR` (veya sistem geçici dizini) altında tutulur.
- Ek sınırları (kaynak: `ticket/attachments/file-inspection.ts`, `attachment.service.ts`):

  | Kural | Değer | Aşıldığında |
  | --- | --- | --- |
  | Tek dosya boyutu | en fazla 10.000.000 byte (ondalık 10 MB) | `413 PAYLOAD_TOO_LARGE` |
  | Tek istekte toplam boyut | en fazla 20 MiB (20.971.520 byte) | `413 PAYLOAD_TOO_LARGE` |
  | Tek istekte dosya sayısı | en fazla 3 | `400 BAD_REQUEST` |
  | Ticket başına toplam boyut | en fazla 20 MiB (önceki ekler dahil) | `409 ATTACHMENT_LIMIT_EXCEEDED` |
  | Ticket başına dosya sayısı | en fazla 3 (önceki ekler dahil) | `409 ATTACHMENT_LIMIT_EXCEEDED` |

  Tek dosya boyutu ve istek toplamı, dosyalar depoya yazılmadan önce `413` ile reddedilir. Ticket toplamı ve sayısı kilit altında yeniden kontrol edilir ve `409` döner. Bu davranışlar `test/ticket-attachments.e2e-spec.ts` içinde doğrulanmıştır.
- Yetim dosya temizliği (`ticket/attachments/attachment-cleanup.service.ts`) varsayılan olarak yalnızca raporlar. Silme için `STORAGE_CLEANUP_MODE=delete` gerekir. Eşikler:
  - Aday sayısı `STORAGE_CLEANUP_MAX_DELETES` değerini (varsayılan 100) aşarsa,
  - Aday sayısı 10'dan fazla **ve** oran `STORAGE_CLEANUP_MAX_DELETE_RATIO` değerini (varsayılan 0.2) aşarsa,
  - Eşik ayarları geçersizse (`MAX_DELETES` negatif veya sayı değil, `RATIO` 0 ile 1 dışında),

  bir turda hiçbir dosya silinmez.
- Adaylık yaşı: geçici yükleme dosyaları 1 saatten, depodaki yetim dosyalar 24 saatten eski olmalıdır.
- Kuruluma özgü `STORAGE_INSTALLATION_ID`, bir kurulumun diğerinin dosyalarını silmesini önler. Klonlama veya yedekten dönme sonrası **mutlaka değiştirin**.

## 14. Resend e-posta ve Outbox Worker

- **Transactional outbox:** bildirimler, iş değişikliğiyle aynı transaction içinde `email_notifications` tablosuna yazılır; gönderim ayrı bir adımdır.
- **Worker:** her 5 saniyede bir çalışır (`OUTBOX_WORKER_ENABLED=false` ile kapanır). Bir turda en fazla 10 kayıt alır; token taşıyan bildirimler (giriş, doğrulama, erişim, e-posta değişikliği) öncelikli sıradadır ve diğer bildirimlere en az 2 yer ayrılır.
- **Kiralama:** kayıtlar 60 saniyelik kira süresiyle alınır. Gönderim transaction dışında yapılır.
- **Yeniden deneme:** en fazla 5 deneme; aralıklar 1, 5, 15, 60 dakikadır. Sonunda `FAILED` olur.
- **Gönderim anı kontrolleri:** şirket aktif değilse, engelli adrese doğrulama gönderilmeye çalışılıyorsa, atama değişmişse veya e-posta değişikliği eskimişse gönderim iptal edilir.
- **Teslim garantisi:** en az bir kez. Gönderimden sonra çökme, nadiren mükerrer e-postaya yol açabilir; token içeren gönderimler sağlayıcı idempotency anahtarı kullanmaz.
- **Token'lar:** ham değer yalnızca e-postada bulunur, veritabanında SHA-256 özeti saklanır. Süreler: giriş 15 dakika, doğrulama 30 dakika, ticket erişimi 7 gün, e-posta değişikliği 24 saat. Her token tek kullanımlıktır.
- **Test modu:** `EMAIL_TRANSPORT` `resend` değilse hiçbir e-posta gönderilmez.

Gerçek Resend gönderimi yalnızca production'da ve bilinçli olarak `EMAIL_TRANSPORT=resend` ile yapılır. Geliştirmede gerçek teslimat test edilecekse ayrı, onaylı bir test alıcısı kullanın.

## 15. Production çalıştırma ve güvenlik notları

```bash
npm ci
npm run build
NODE_ENV=production npm run start:prod      # node dist/main
```

- `npm run start:prod` `NODE_ENV` değerini kendisi ayarlamaz; dağıtım ortamı bunu vermelidir. Verilmezse açılış denetimi çalışmaz.
- Açılıştan önce migration'ları ayrı adımda çalıştırın (bölüm 8).
- `TRUST_PROXY` ve `CORS_ORIGINS` yalnızca gerçek dağıtım topolojisine göre ayarlanmalıdır.
- Uygulama SIGTERM aldığında zamanlayıcıları durdurur ve veritabanı bağlantılarını kapatır.
- Telemetri gönderimleri ve kapsamı [OPERATIONS.md](OPERATIONS.md#telemetri) içinde açıklanmıştır; açmadan önce gözden geçirin.
- Gizli değerleri (`JWT_SECRET`, API anahtarları) repoya, loglara veya ticket'lara yazmayın.

**Bilinen eksikler:** repoda sağlık kontrolü (health endpoint), yedekleme ve geri alma prosedürü, Docker veya CI yapılandırması yoktur. Bunlar dağıtım kurulurken ayrıca ele alınmalıdır.

`package.json` içindeki `deploy` scripti (`nest deploy`) bu README'de doğrulanmadı; kullanmadan önce içeriğini inceleyin.

## 16. İlgili dokümanlar

- [OPERATIONS.md](OPERATIONS.md): işletim notları, production ortam tablosu, reverse proxy, depo temizliği, outbox ve migration ayrıntıları
- [API_ERRORS.md](API_ERRORS.md): API hata kodları
- [AGENTS.md](AGENTS.md): NestJS ve telemetri geliştirme notları
- [../docs/business-rules.md](../docs/business-rules.md): iş kuralları
- [../docs/requirements.md](../docs/requirements.md): gereksinimler
- [../docs/product-overview.md](../docs/product-overview.md): ürüne genel bakış
