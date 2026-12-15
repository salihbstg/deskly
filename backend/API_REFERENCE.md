# Deskly Backend — API Referansı

Bu doküman backend'in HTTP API'sini endpoint endpoint açıklar. Kaynak: controller, DTO, guard, decorator, interceptor, exception filter ve ilgili servis kodu. Hata kodlarının tam açıklaması için [API_ERRORS.md](API_ERRORS.md), iş kuralları için [docs/business-rules.md](../docs/business-rules.md), kurulum ve ortam değişkenleri için [README.md](README.md) dosyasına bakın.

**Kapsam:** 14 controller, 52 endpoint. Swagger / OpenAPI yoktur; bu doküman tek kaynaktır.

**Örneklerde** `<UUID>`, `<JWT>` ve `ornek.com` gibi yer tutucular kullanılır. Gerçek token, secret veya kişisel veri yoktur.

---

## Genel bilgiler

### Biçim

- Gövde JSON'dur. Ek yükleyen üç endpoint hariç istekler `application/json` ile gönderilir; ek yükleyenler `multipart/form-data` de kabul eder.
- Başarılı yanıtlar **sarmalanmaz**: gövde doğrudan servis sonucudur.
- Sayfalı listeler `{ "data": [...], "meta": { "page", "limit", "total", "totalPages" } }` biçimindedir.
- Zaman damgaları ISO-8601 (`timestamptz`) olarak döner.

### Doğrulama (ValidationPipe)

- `whitelist: true`, `transform: true`. DTO'da tanımlı olmayan alanlar hata vermeden **sessizce atılır**. Örneğin gövdeye konan `companyId` kullanılmaz; şirket ve kimlik her zaman oturumdan alınır.
- Doğrulama hatası `400 VALIDATION_ERROR` döner; `details` alan bazında mesajları içerir.
- Geçersiz UUID path parametreleri `400 VALIDATION_ERROR` ile reddedilir. Büyük harfli UUID kabul edilir ve servislerde küçük harfe çevrilir.

### Normalizasyon

- E-posta alanları baştaki ve sondaki boşluklar atılarak küçük harfe çevrilir.
- Metin alanları (`name`, `subject`, `content` vb.) boşluklardan arındırılır.

### Rate limit

İki katman vardır:

1. **Route ve IP:** `@RateLimit(limit, saniye)`. Sayaç bellek içidir (tek süreç). Aşımda `429 RATE_LIMIT_EXCEEDED`.
2. **Servis düzeyi:** adres veya ticket bazında ek sınırlar. Her endpoint'te belirtilmiştir; aşımda da `429` döner.

Mesaj gönderme endpoint'lerinde aşım yanıtına `Retry-After` başlığı eklenir.

---

## Authentication

### Bearer token

```
Authorization: Bearer <JWT>
```

- **Algoritma:** HS256, anahtar `JWT_SECRET`. Geçerlilik 15 dakika; [`POST /auth/refresh`](#oturum-yönetimi) ile yenilenir.
- **Payload:**
  - Personel: `{ sub, companyId, type: "staff", sid }`
  - Müşteri: `{ sub, companyId, type: "customer", ver, sid }`
  - Misafir: `{ sub = ticketId, companyId, type: "guest", ticketId, ver, sid }`
  - Hesap: `{ sub, type: "account", sid }` (şirket yok; yalnızca [hesap uçları](#hesap-account) ve oturum listesi)
- `sid` sunucudaki oturumdur: oturum iptal edilmiş veya süresi dolmuşsa token `401 UNAUTHORIZED` alır.
- `ver` (müşteri `session_version`, misafir `access_version`) değiştiğinde eski token geçersiz olur. Personel token'ında `ver` yoktur.

### AuthGuard sırası

Global `AuthGuard` her istekte şu sırayla çalışır:

1. `@Public()` varsa geçer.
2. `@AllowAnonymous()` varsa ve `Authorization` başlığı **yoksa** geçer (yalnızca `POST /tickets`).
3. Bearer biçimi, imza ve süre kontrolü. Süre dolmuşsa `401 TOKEN_EXPIRED`; biçim veya imza hatasıysa `401 INVALID_TOKEN`; başlık yoksa `401 UNAUTHORIZED`.
4. Hesap token'ında `sid` oturumu ve hesabın aktifliği; diğerlerinde şirket aktif mi ve `sid` oturumu geçerli mi kontrolü. Personel ve müşteride `sid`, üyeliğin kendi oturumu veya üyeliğin bağlı olduğu hesabın oturumu olabilir. Değilse `401`.
5. Tür kontrolü:
   - Misafir: `sub === ticketId`, ticket şirkette var, `access_version` eşleşiyor ve `CLOSED` değil. Ticket `CLOSED` ise (token'ın diğer tüm kontrolleri geçtiği halde) `401 TICKET_CLOSED`; diğer durumlarda `401 UNAUTHORIZED`. Bu kural misafir token'ıyla yapılan her isteğe (`/me`, `/my/tickets/...`) uygulanır.
   - Personel: `users` tablosunda `id + companyId + isActive`.
   - Müşteri: `customers` tablosunda `id + companyId + isActive` ve `session_version` eşleşiyor.
6. Yetki: personelde `@Roles(...)` içinde rol aranır; müşteri ve misafirde `@Requesters()`, hesapta `@Accounts()` aranır. Uygun değilse `403 FORBIDDEN`.

Dekoratörü olmayan route `403` döner (deny-by-default). Metod düzeyindeki `@Roles`, sınıf düzeyindekini ezer.

### Kullanıcı türleri

| Tür | Kaynak | Rol | Dekoratör |
| --- | --- | --- | --- |
| `staff` / FOUNDER | `users.role = FOUNDER` | Kurucu; ticket'ları yalnızca okur | `@Roles(FOUNDER, ...)` |
| `staff` / EMPLOYEE | `users.role = EMPLOYEE` | Çalışan | `@Roles(EMPLOYEE, ...)` |
| `customer` | `customers` | Müşteri hesabı | `@Requesters()` |
| `guest` | Ticket erişim bağlantısı | Tek ticket, hesap yok | `@Requesters()` |
| PUBLIC | — | Kimlik gerekmez | `@Public()` veya `@AllowAnonymous()` |

Rol değerleri `FOUNDER` ve `EMPLOYEE`'dir. Rol her istekte veritabanından okunur; token'daki bilgi kullanılmaz.

### Tenant izolasyonu

- `companyId` yalnızca doğrulanmış token'dan gelir. Gövde, query veya `x-company-id` gibi başlıklardaki değerler kullanılmaz.
- Her sorgu oturumdaki `companyId` ile sınırlanır. Başka şirketin kaydı `404` döner; varlığı sızdırılmaz.

---

## Auth ve oturum endpoint'leri

Hepsi `@Public()`. Yanıtlar hesabın veya adresin var olup olmadığını **ifşa etmez**.

### 1. `POST /auth/staff/login-requests`

- **Açıklama:** Personel için giriş bağlantısı ister.
- **Kimlik:** PUBLIC.
- **Rate limit:** IP başına 10 / 15 dk; adres başına (`login:staff:{companyId}:{email}`) 3 / 15 dk.
- **Body:** `LoginRequestDto` — `companyId` (UUID, zorunlu), `email` (e-posta, en fazla 254, zorunlu).
- **Başarılı:** `202 Accepted`

  ```json
  { "message": "Hesap mevcutsa giriş bağlantısı e-posta ile gönderilecek." }
  ```

- **Hatalar:** `400 VALIDATION_ERROR`, `429 RATE_LIMIT_EXCEEDED`.
- **Kurallar:** Hesap aktif değilse, şirket pasifse veya hesap yoksa e-posta gönderilmez; yanıt aynıdır. Bağlantı 15 dakika geçerlidir ve tek kullanımlıktır.

### 2. `POST /auth/customer/login-requests`

- **Açıklama:** Müşteri için giriş bağlantısı ister.
- **Kimlik:** PUBLIC. Rate limit ve gövde 1 ile aynı.
- **Başarılı:** `202 Accepted`, aynı `message`.
- **Hatalar:** `400 VALIDATION_ERROR`, `429 RATE_LIMIT_EXCEEDED`.
- **Kurallar:** Bağlantı, hesap aktif ve şirket aktifse gönderilir. Onay kontrolü bu aşamada yapılmaz (bkz. [Belirsiz noktalar](#belirsiz-noktalar), madde 1).

### 3. `POST /auth/staff/sessions`

- **Açıklama:** Personel giriş bağlantısındaki token'ı tüketip JWT üretir.
- **Kimlik:** PUBLIC. Rate limit: IP başına 10 / 15 dk.
- **Body:** `CreateSessionDto` — `token`: metin, 20–200 karakter (zorunlu).
- **Başarılı:** `201 Created`

  ```json
  { "accessToken": "<JWT>", "tokenType": "Bearer" }
  ```

- **Hatalar:** `400 VALIDATION_ERROR`; `401 VERIFICATION_LINK_INVALID` (token geçersiz, süresi dolmuş, kullanılmış veya hesap/şirket pasif); `429`.
- **Kurallar:** Tüketme atomik bir `UPDATE` ile yapılır; aynı token iki kez kullanılamaz.

### 4. `POST /auth/customer/sessions`

- **Açıklama:** Müşteri giriş bağlantısındaki token'ı tüketip JWT üretir.
- **Kimlik:** PUBLIC. Rate limit ve gövde 3 ile aynı.
- **Başarılı:** `201 Created`, `{ "accessToken", "tokenType": "Bearer" }`.
- **Hatalar:** `400`, `401 VERIFICATION_LINK_INVALID`, `429`.
- **Kurallar:** Hesap ve şirket aktif olmalıdır. Bağlantıyı kullanmak adresin sahipliğini kanıtlar: `email_verified_at` boşsa doldurulur. Token'a `ver = session_version` eklenir.

### 5. `POST /auth/ticket-verification-requests`

- **Açıklama:** Misafirin ticket açabilmesi için adres doğrulama bağlantısı ister.
- **Kimlik:** PUBLIC.
- **Rate limit:** IP başına 10 / 15 dk; adres başına (`ticket-verify:{companyId}:{email}`) 3 / 15 dk.
- **Body:** `LoginRequestDto`.
- **Başarılı:** `202 Accepted`

  ```json
  { "message": "Bu adresle talep açılabiliyorsa doğrulama bağlantısı gönderilecek." }
  ```

- **Hatalar:** `400 VALIDATION_ERROR`, `429`.
- **Kurallar:** Bağlantı yalnızca şirketin erişim modu `OPEN`, şirket aktif ve adres engelli değilse gönderilir. Bağlantı 30 dakika geçerlidir. Biçimi `{APP_URL}/tickets/new#companyId=<UUID>&token=<token>`; `companyId` yalnızca sayfanın şirket bağlamıdır (ör. kategori listesi), yetki vermez: `POST /tickets` şirketi token'dan alır.

### 6. `POST /auth/ticket-access-requests`

- **Açıklama:** Misafirin adresine ait kapanmamış ticket'ı için erişim bağlantısı ister.
- **Kimlik:** PUBLIC.
- **Rate limit:** IP başına 10 / 15 dk; adres başına (`ticket-access:{companyId}:{email}`) 3 / 15 dk.
- **Body:** `LoginRequestDto`.
- **Başarılı:** `202 Accepted`

  ```json
  { "message": "Açık bir ticket varsa erişim bağlantısı e-posta ile gönderilecek." }
  ```

- **Hatalar:** `400 VALIDATION_ERROR`, `429`.
- **Kurallar:** Ticket yoksa, `CLOSED` ise veya şirket pasifse e-posta gönderilmez; yanıt aynıdır. Bağlantı 7 gün geçerlidir ve tek kullanımlıktır.

### 7. `POST /auth/ticket-access-sessions`

- **Açıklama:** Misafir erişim bağlantısını tüketip ticket'a özel JWT üretir.
- **Kimlik:** PUBLIC. Rate limit: IP başına 10 / 15 dk.
- **Body:** `CreateSessionDto` (`token`, 20–200 karakter).
- **Başarılı:** `201 Created`, `{ "accessToken", "tokenType": "Bearer" }`. Token'ın `sub` ve `ticketId` alanı ticket kimliğidir.
- **Hatalar:** `400`; `401 VERIFICATION_LINK_INVALID` (token geçersiz, kullanılmış veya süresi dolmuş; ticket `CLOSED`; şirket pasif); `429`.

### 8. `POST /auth/email-change-confirmations`

- **Açıklama:** Müşterinin bekleyen yeni e-posta adresini doğrular ve adresi değiştirir.
- **Kimlik:** PUBLIC. Rate limit: IP başına 10 / 15 dk.
- **Body:** `CreateSessionDto` (`token`, 20–200 karakter).
- **Başarılı:** `204 No Content`.
- **Hatalar:**
  - `400 VALIDATION_ERROR`
  - `401 VERIFICATION_LINK_INVALID`: token geçersiz, süresi dolmuş veya kullanılmış; müşteri veya şirket pasif; bekleyen adres artık güncel değil
  - `409 RESOURCE_CONFLICT`: yeni adres başka müşteride kullanılıyor (`Bu e-posta ile kayıtlı bir müşteri zaten var.`) ya da doğrulanmamış adresin misafir talebi açık
  - `409 CUSTOMER_BLOCKED`: adres veya eski adres engelli
  - `409 TICKET_ALREADY_ACTIVE`: açık talepler çakışıyor veya yeni adreste açık talep var
  - `429`
- **Kurallar:**
  - Açık ticket'lar yeni adrese taşınır ve müşteriye bağlanır.
  - Bekleyen bildirimler yeni adrese yönlendirilir; CLOSED ticket'lar değişmez.
  - Eski adres için kullanılmamış giriş, erişim ve doğrulama token'ları sona erdirilir.
  - Müşteri `session_version` ve ilgili ticket `access_version` artırılır; eski müşteri ve misafir token'ları geçersiz olur.
  - Tüm adımlar tek transaction'dadır.

---

## Oturum yönetimi

Giriş uçları (3, 4, 7) sunucuda bir oturum açar. İstek `X-Deskly-CSRF: 1` başlığını taşıyorsa (ve `Origin` varsa aynı origin, `APP_URL` veya `CORS_ORIGINS` ise) yanıta refresh çerezi yazılır; aksi halde yalnızca access token döner. Aynı adlı çerezdeki önceki oturum kapatılır.

- **Çerez:** `deskly_rt_staff`, `deskly_rt_customer`, `deskly_rt_guest_{ticketId}`, `deskly_rt_account`; `HttpOnly; Secure; SameSite=Strict; Path=/api/auth` (`AUTH_COOKIE_PATH`).
- **Süreler (kullanılmadan / en fazla):** personel 7/30, müşteri 30/90, misafir 7/30, hesap 30/90 gün. Yenileme ilk süreyi uzatır, ikincisini aşamaz.

### `POST /auth/refresh`

- **Kimlik:** refresh çerezi. `X-Deskly-CSRF: 1` zorunlu. Rate limit: IP başına 300 / 15 dk.
- **Body:** `{ "type": "staff" | "customer" | "guest" | "account", "ticketId"?: UUID }` (`ticketId` misafirde zorunlu).
- **Başarılı:** `200`, `{ "accessToken", "tokenType": "Bearer" }` ve yeni çerez.
- **Hatalar:** `400`; `401 UNAUTHORIZED` (çerez yok; oturum iptal veya süresi dolmuş; hesap, sürüm veya şirket geçersiz); `401 TICKET_CLOSED`; `403` (CSRF); `429`.
- **Kurallar:** Her token bir kez döndürülür. Kullanılmış token 10 saniye içinde yeniden gelirse (eşzamanlı sekmeler) yalnızca access token döner, çerez değişmez; sonrasında gelirse oturum iptal edilir. Başarısız yanıt çerezi silmez.

### `POST /auth/logout`

- **Kimlik:** refresh çerezi; access token gerekmez. `X-Deskly-CSRF: 1` zorunlu. Rate limit: IP başına 60 / 15 dk.
- **Body:** `refresh` ile aynı.
- **Başarılı:** `204`; oturum iptal edilir, çerez silinir. Çerez yoksa da `204`.

### `GET /auth/sessions`

- **Kimlik:** personel, müşteri veya hesap (misafir `403`).
- **Başarılı:** `200`, `[{ "id", "userAgent", "createdAt", "lastUsedAt", "current" }]`; yalnızca kendi açık oturumları (en fazla 100).

### `DELETE /auth/sessions/:id`

- **Başarılı:** `204`. Kendine ait açık oturum değilse `404`.

### `DELETE /auth/sessions`

- **Başarılı:** `204`; bu cihaz dahil tüm oturumlar iptal edilir.

---

## Hesap (account)

Sistem genelindeki kimlik; e-posta benzersizdir. Hesap token'ı **hiçbir şirket verisine erişim vermez**; [şirket açabilir](#10-post-companies), üyeliklerini yönetebilir ve seçtiği üyelik için [ayrı bir token](#üyelikler-ve-şirket-bağlamı) alabilir. `users` ve `customers` kayıtları yalnızca kişinin onayıyla bağlanır. Parola 10-128 karakterdir (scrypt). Bağlantılar 30 dakika geçerli ve tek kullanımlıktır.

| Uç | Body | Başarılı | Sınır (15 dk) |
| --- | --- | --- | --- |
| `POST /auth/account/setup-requests` | `{ email, target? }` | `202`; hesap varsa sıfırlama bağlantısı gider | adres 3, IP 10 |
| `POST /auth/account/setup` | `{ token, password }` | `201` access token + çerez (hedef varsa `target`); hesap burada oluşur | IP 10 |
| `POST /auth/account/sessions` | `{ email, password }` | `201` access token + çerez | adres 10, IP 20 |
| `POST /auth/account/password-reset-requests` | `{ email, target? }` | `202` | adres 3, IP 10 |
| `POST /auth/account/password-resets` | `{ token, password }` | `204`, hedef varsa `200 { target }`; tüm hesap oturumları kapanır | IP 10 |
| `GET /auth/account/me` | - | `200 { type: "ACCOUNT", accountId, email }` | - |

- **Hatalar:** `400 VALIDATION_ERROR`; `401 VERIFICATION_LINK_INVALID` (bağlantı geçersiz, kullanılmış veya adresin hesabı zaten var); `401 INVALID_CREDENTIALS` (yanlış parola, hesap yok veya pasif: ayırt edilmez); `429`.
- İstek uçlarının yanıtı hesabın varlığını belli etmez.
- `target` (isteğe bağlı): `{ type: "staff" | "customer", companyId: UUID, ticketId: UUID }`. Bağlantı başka cihazda açılsa da bildirimdeki talebe dönülebilsin diye token ile saklanır ve geri döner. Yalnızca yönlendirme ipucudur: URL kabul edilmez, yetki vermez, varlığı denetlenmez; erişim talep açılırken uygulanır.

### Üyelikler ve şirket bağlamı

Tümü hesap token'ı ister. Gövde `{ type: "staff" | "customer", companyId }`; hangi kaydın bağlanacağı hesabın doğrulanmış adresinden bulunur.

| Uç | Başarılı | Not |
| --- | --- | --- |
| `GET /auth/memberships` | `200 { memberships, pending }` | Öğe: `{ type, companyId, companyName }`; bağlı personelde `role`. `pending`: aynı adresli, aktif, bağlanmamış ve reddedilmemiş kayıtlar |
| `POST /auth/memberships/claims` | `204` | Kaydı hesaba bağlar; yinelenirse yine `204` |
| `POST /auth/memberships/declines` | `204` | Kayıt değişmez, yeniden sorulmaz |
| `POST /auth/context` | `200 { accessToken, tokenType }` | O üyeliğin personel veya müşteri token'ı (15 dk). Refresh çerezi yazmaz; hesap oturumuyla yeniden istenir |

- **Hatalar:** `404` üyelik yok, bağlı değil, pasif veya şirket pasif; `403 REAUTH_REQUIRED` bağlamın süresi doldu (personel 7 gün boşta / girişten 30 gün; müşteri 30 / 90), parolayla yeniden giriş gerekir.
- Bağlı hesabın oturumu kapanınca veya üyelik bağı kalkınca bağlam token'ları hemen geçersizdir. Bir üyeliğin kapatılması hesap oturumunu kapatmaz.
- Bağlam token'ıyla `/auth/sessions` uçları hesap oturumlarını listeler ve kapatır.

### Hesap e-postasını değiştirme

| Uç | Body | Başarılı |
| --- | --- | --- |
| `POST /auth/account/email-change-requests` (hesap token'ı) | `{ email, password }`: yeni adres, mevcut parola | `202`; bağlantı yeni adrese gider (30 dk) |
| `POST /auth/account/email-changes` | `{ token }` | `200 { detachedCompanies: string[] }` |

- Onayda hesap ve bağlı tüm üyelikler tek transaction'da değişir; müşterinin açık ticket'ları taşınır, hesap ve ilgili üyelik oturumları kapanır.
- `409 EMAIL_CHANGE_CONFLICT`: adreste başka hesap var veya bir şirkette çakışma var (mesajda şirket adı). Hiçbir şey değişmez, bağlantı tekrar denenebilir.
- Eski veya yeni adresin engelli olduğu şirketteki müşteri üyeliği **taşınmaz, hesaptan ayrılır**: kayıt ve engel aynen kalır; şirket adı `detachedCompanies`'te döner. Engel yeni adrese taşınmaz.
- `403 INVALID_CREDENTIALS` yanlış parola; `400` mevcut adres.

## Kimlik ve profil

### 9. `GET /me`

- **Açıklama:** Oturum sahibinin kimlik ve şirket özeti.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE, CUSTOMER, GUEST (`@Roles(FOUNDER, EMPLOYEE)` + `@Requesters()`).
- **Başarılı:** `200 OK`. Yanıt oturum türüne göre değişir.

  Personel:
  ```json
  { "type": "STAFF", "userId": "<UUID>", "role": "FOUNDER", "companyId": "<UUID>",
    "companyName": "Örnek Şirket", "email": "kurucu@ornek.com", "fullName": "Ad Soyad" }
  ```

  Müşteri:
  ```json
  { "type": "CUSTOMER", "customerId": "<UUID>", "companyId": "<UUID>",
    "companyName": "Örnek Şirket", "email": "musteri@ornek.com", "fullName": "Ad Soyad" }
  ```

  Misafir:
  ```json
  { "type": "GUEST", "companyId": "<UUID>", "companyName": "Örnek Şirket", "ticketId": "<UUID>" }
  ```

- **Hatalar:** `401` (`UNAUTHORIZED`, `INVALID_TOKEN`, `TOKEN_EXPIRED`; misafirde kapalı ticket için `TICKET_CLOSED`).
- **Kurallar:** Alanlar tek tek seçilir; parola özeti veya başka alan dönmez.

---

## Şirket (Company) endpoint'leri

Yalnızca FOUNDER. `:id` oturumdaki şirketle eşleşmezse `404 RESOURCE_NOT_FOUND` (`Şirket bulunamadı.`) döner.

### 10. `POST /companies`

- **Açıklama:** Yeni şirket ve ilk kurucuyu oluşturur.
- **Kimlik:** [hesap](#hesap-account) access token'ı (doğrulanmış hesap); personel ve müşteri `403`. Rate limit: IP başına 5 / saat.
- **Body:** `CreateCompanyDto`
  - `name`: metin, boş olamaz, en fazla 100 (zorunlu)
  - `founder`: nesne (zorunlu)
    - `fullName`: metin, boş olamaz, en fazla 150 (zorunlu)
- **Başarılı:** `201 Created`

  ```json
  { "id": "<UUID>", "name": "Örnek Şirket", "isActive": true,
    "customerAccessMode": "<mod>", "autoCloseHours": 24,
    "createdAt": "...", "updatedAt": "...",
    "founder": { "id": "<UUID>", "email": "kurucu@ornek.com", "fullName": "Ad Soyad" } }
  ```

  `customerAccessMode` ve `autoCloseHours` varsayılanları şirket entity'sinden gelir; bu dokümanda sabitlenmemiştir.
- **Hatalar:** `400 VALIDATION_ERROR`, `401`, `403`, `429 RATE_LIMIT_EXCEEDED`.
- **Kurallar:** Şirket ve kurucu tek transaction'da oluşturulur. Kurucunun e-postası hesabınkidir (gövdedeki `email` yok sayılır) ve kullanıcı satırı hesaba bağlanır. Bir hesap birden çok şirket açabilir. Hesap token'ı şirketin verisine erişim vermez; panele personel girişiyle ulaşılır.

### 11. `GET /companies`

- **Açıklama:** Oturumdaki şirketi listeler (yalnızca kendi şirketi).
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Query:** `page` (varsayılan 1, en az 1), `limit` (varsayılan 10, 1–100).
- **Başarılı:** `200 OK`, sayfalı.
- **Hatalar:** `400 VALIDATION_ERROR`, `401`, `403`.
- **Kurallar:** Şirket pasifse liste boş döner.

### 12. `GET /companies/:id`

- **Açıklama:** Oturumdaki şirketin ayrıntısı.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Path:** `id` UUID.
- **Başarılı:** `200 OK`, şirket kaydı.
- **Hatalar:** `400`, `401`, `403`, `404 RESOURCE_NOT_FOUND`.

### 13. `PATCH /companies/:id`

- **Açıklama:** Şirket ayarlarını günceller.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Path:** `id` UUID.
- **Body:** `UpdateCompanyDto` (hepsi isteğe bağlı; `null` reddedilir)
  - `name`: metin, boş olamaz, en fazla 100
  - `customerAccessMode`: yalnızca `RESTRICTED` veya `OPEN`; `SITE_ACCOUNT` MVP dışıdır ve `400` ile reddedilir
  - `autoCloseHours`: tam sayı, 1–168
- **Başarılı:** `200 OK`, güncellenmiş şirket kaydı.
- **Hatalar:** `400`, `401`, `403`, `404`, `409 COMPANY_INACTIVE`.
- **Kurallar:** `autoCloseHours` değişikliği yalnızca bundan sonra `RESOLVED` olacak ticket'lara uygulanır.

### 14. `DELETE /companies/:id`

- **Açıklama:** Şirketi pasifleştirir; kayıt silinmez.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Başarılı:** `204 No Content`.
- **Hatalar:** `400`, `401`, `403`, `404`, `409 COMPANY_INACTIVE`.

---

## Müşteri (Customer) endpoint'leri

Yetkili: FOUNDER ve EMPLOYEE. Müşteri görünümü:

```json
{ "id": "<UUID>", "email": "musteri@ornek.com", "fullName": "Ad Soyad", "isActive": true,
  "emailVerifiedAt": null, "approvedAt": "...", "approvedById": "<UUID>",
  "isBlocked": false, "pendingEmail": null, "createdAt": "...", "updatedAt": "..." }
```

`pendingEmail` doğrulanmayı bekleyen yeni adresi gösterir; `email` her zaman geçerli adrestir.

### 15. `POST /customers`

- **Açıklama:** Müşteri oluşturur; müşteri onaylı başlar.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Body:** `CreateCustomerDto` — `email` (e-posta, en fazla 254, zorunlu), `fullName` (metin, boş olamaz, en fazla 150, zorunlu).
- **Başarılı:** `201 Created`, müşteri görünümü. `approvedById` çağıran kullanıcıdır.
- **Hatalar:** `400`, `401`, `403`, `409 RESOURCE_CONFLICT` (`Bu e-posta ile kayıtlı bir müşteri zaten var.`), `409 COMPANY_INACTIVE`.

### 16. `GET /customers`

- **Açıklama:** Şirketin müşterileri.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Query:** `page`, `limit` (varsayılan 1 / 10, en fazla 100).
- **Başarılı:** `200 OK`, sayfalı. Sıralama `createdAt DESC`, sonra `id ASC`.
- **Hatalar:** `400`, `401`, `403`.

### 17. `GET /customers/:id`

- **Açıklama:** Tek müşteri.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Path:** `id` UUID.
- **Başarılı:** `200 OK`, müşteri görünümü.
- **Hatalar:** `400`, `401`, `403`, `404 RESOURCE_NOT_FOUND` (`Müşteri bulunamadı.`).

### 18. `PATCH /customers/:id`

- **Açıklama:** Müşteri adını ve e-postasını günceller. E-posta değişikliği doğrulama gerektirir.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Path:** `id` UUID.
- **Body:** `UpdateCustomerDto` (isteğe bağlı; `null` reddedilir)
  - `email`: e-posta, en fazla 254
  - `fullName`: metin, boş olamaz, en fazla 150
- **Başarılı:** `200 OK`, müşteri görünümü.
  - Yeni e-posta verilirse `email` **değişmez**; `pendingEmail` yeni adres olur ve bu adrese doğrulama bağlantısı gönderilir.
  - Mevcut `email` gönderilirse bekleyen istek iptal edilir.
  - Aynı bekleyen adres yeniden gönderilirse önceki bağlantı geçersiz olur ve yenisi üretilir.
- **Hatalar:**
  - `400 VALIDATION_ERROR`, `401`, `403`, `404`
  - `409 CUSTOMER_BLOCKED`: müşteri veya adres engelli
  - `409 RESOURCE_CONFLICT`: adres başka müşteride veya bekleyen adreste kullanılıyor; doğrulanmamış adresle açılmış misafir talebi var
  - `409 TICKET_ALREADY_ACTIVE`: açık talepler çakışıyor
- **Kurallar:** Ayrıntı için [POST /auth/email-change-confirmations](#8-post-authemail-change-confirmations).

### 19. `POST /customers/:id/approval`

- **Açıklama:** Müşteriyi onaylar. İlk onay zamanı ve onaylayan korunur.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Başarılı:** `200 OK`, müşteri görünümü.
- **Hatalar:** `400`, `401`, `403`, `404`.

### 20. `DELETE /customers/:id/approval`

- **Açıklama:** Onayı kaldırır (`approvedAt` ve `approvedById` boşalır).
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Başarılı:** `204 No Content`.
- **Hatalar:** `400`, `401`, `403`, `404`.
- **Kurallar:** `RESTRICTED` modda onaysız müşteri ticket açamaz (`CUSTOMER_NOT_APPROVED`).

### 21. `POST /customers/:id/block`

- **Açıklama:** Müşterinin e-posta adresini engeller.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Başarılı:** `200 OK`, müşteri görünümü (`isBlocked: true`).
- **Hatalar:** `400`, `401`, `403`, `404`.
- **Kurallar:** Açık ticket'lar kapatılmaz. Engelli adres yeni ticket açamaz ve adres değiştiremez; mevcut ticket'ına erişebilir.

### 22. `DELETE /customers/:id/block`

- **Açıklama:** Engeli kaldırır.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Başarılı:** `204 No Content`.
- **Hatalar:** `400`, `401`, `403`, `404`.

### `DELETE /customers/:id` ve `POST /customers/:id/activate`

- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Başarılı:** kapatmada `204`, açmada `200` ve müşteri görünümü.
- **Kurallar:** Kayıt silinmez. Üyelik yalnızca bu şirkette kapanır: portal oturumları hemen düşer, bekleyen e-posta değişikliği iptal edilir; hesap, diğer şirketler ve ticket'lar etkilenmez. Yeniden açma eski oturumları diriltmez.

---

## Engellenen e-postalar (Blocked email) endpoint'leri

Yetkili: FOUNDER, EMPLOYEE. Engel kaydı şirkete özeldir ve e-posta bazındadır; misafirleri de kapsar.

Kayıt biçimi: `{ "id", "companyId", "email", "blockedById", "createdAt" }`.

### 23. `POST /blocked-emails`

- **Açıklama:** E-posta adresini engeller. Adres zaten engelliyse mevcut kayıt döner.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Body:** `BlockEmailDto` — `email` (e-posta, en fazla 254, zorunlu).
- **Başarılı:** `201 Created`, engel kaydı.
- **Hatalar:** `400`, `401`, `403`.

### 24. `GET /blocked-emails`

- **Açıklama:** Engel listesi.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Query:** `page`, `limit`.
- **Başarılı:** `200 OK`, sayfalı; sıralama `createdAt DESC`.
- **Hatalar:** `400`, `401`, `403`.

### 25. `DELETE /blocked-emails/:id`

- **Açıklama:** Engel kaydını siler.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Başarılı:** `204 No Content`.
- **Hatalar:** `400`, `401`, `403`, `404 RESOURCE_NOT_FOUND` (`Engel kaydı bulunamadı.`).

---

## Kategori (Category) endpoint'leri

### 26. `POST /categories`

- **Açıklama:** Kategori oluşturur.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Body:** `CreateCategoryDto` — `name`: metin, boşluklar atılır, boş olamaz, en fazla 100 (zorunlu).
- **Başarılı:** `201 Created`

  ```json
  { "id": "<UUID>", "name": "Faturalama", "isActive": true, "createdAt": "...", "updatedAt": "..." }
  ```

- **Hatalar:** `400`, `401`, `403`, `409 RESOURCE_CONFLICT` (`Bu adda bir kategori zaten var.`).

### 27. `GET /categories`

- **Açıklama:** Şirketin kategorileri. **Pasif kategoriler de dahildir.**
- **Kimlik:** Bearer. **Yetkili:** FOUNDER, EMPLOYEE.
- **Query:** `page`, `limit`.
- **Başarılı:** `200 OK`, sayfalı; sıralama `name ASC`, sonra `id ASC`.
- **Hatalar:** `400`, `401`, `403`.

### 28. `PATCH /categories/:id`

- **Açıklama:** Kategori adını günceller.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Body:** `UpdateCategoryDto` — `name` isteğe bağlı; `null` reddedilir; diğer kurallar `CreateCategoryDto` ile aynıdır.
- **Başarılı:** `200 OK`, kategori görünümü.
- **Hatalar:** `400`, `401`, `403`, `404 RESOURCE_NOT_FOUND` (`Kategori bulunamadı.`), `409 RESOURCE_CONFLICT`.

### 29. `DELETE /categories/:id`

- **Açıklama:** Kategoriyi **pasifleştirir**; silmez. Mevcut ticket'lar bağlı kalır.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Başarılı:** `204 No Content`.
- **Hatalar:** `400`, `401`, `403`, `404`.

### 30. `GET /public/companies/:companyId/categories`

- **Açıklama:** Misafirin ticket açarken seçeceği aktif kategoriler.
- **Kimlik:** PUBLIC.
- **Path:** `companyId` UUID.
- **Başarılı:** `200 OK`. Sayfalı **değildir**; dizi döner:

  ```json
  [ { "id": "<UUID>", "name": "Faturalama" } ]
  ```

  Sıralama `name ASC`, sonra `id ASC`.
- **Hatalar:** `400 VALIDATION_ERROR`, `404 RESOURCE_NOT_FOUND` (`Şirket bulunamadı.`; şirket yok veya pasif).

---

## Kullanıcı (User / Employee) endpoint'leri

Sınıf düzeyinde yetki FOUNDER'dır. Kullanıcı görünümü:

```json
{ "id": "<UUID>", "email": "calisan@ornek.com", "fullName": "Ad Soyad",
  "role": "EMPLOYEE", "isActive": true, "createdAt": "...", "updatedAt": "..." }
```

### 31. `POST /users`

- **Açıklama:** Personel ekler.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Body:** `CreateUserDto`
  - `email`: e-posta, en fazla 254 (zorunlu)
  - `fullName`: metin, boş olamaz, en fazla 150 (zorunlu)
  - `role`: `FOUNDER` veya `EMPLOYEE` (varsayılan `EMPLOYEE`)
- **Başarılı:** `201 Created`, kullanıcı görünümü.
- **Hatalar:** `400`, `401`, `403`, `409 RESOURCE_CONFLICT` (`Bu e-posta şirkette zaten kayıtlı.`).
- **Kurallar:** Yeni EMPLOYEE eklenince bekleyen ticket'lar `createdAt` sırasıyla ona atanır.

### 32. `GET /users`

- **Açıklama:** Şirketin tüm personeli.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Query:** `page`, `limit`.
- **Başarılı:** `200 OK`, sayfalı.
- **Hatalar:** `400`, `401`, `403`.

### 33. `GET /users/assignable`

- **Açıklama:** Atama için seçilebilecek aktif çalışanlar.
- **Kimlik:** Bearer. **Yetkili:** EMPLOYEE. Metod düzeyi `@Roles(EMPLOYEE)` sınıf düzeyindeki FOUNDER'ı **ezer**; FOUNDER `403` alır.
- **Query:** `page`, `limit`.
- **Başarılı:** `200 OK`, sayfalı; her öğe yalnızca `{ "id", "fullName" }` içerir.
- **Hatalar:** `400`, `401`, `403`.

### 34. `GET /users/:id`

- **Açıklama:** Tek kullanıcı.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Path:** `id` UUID.
- **Başarılı:** `200 OK`, kullanıcı görünümü.
- **Hatalar:** `400`, `401`, `403`, `404 RESOURCE_NOT_FOUND` (`Kullanıcı bulunamadı.`).

### 35. `PATCH /users/:id`

- **Açıklama:** E-posta ve adı günceller.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Body:** `UpdateUserDto` — `email`, `fullName` isteğe bağlı; kuralları `CreateUserDto` ile aynı.
- **Başarılı:** `200 OK`, kullanıcı görünümü.
- **Hatalar:** `400`, `401`, `403`, `404`, `409 RESOURCE_CONFLICT`, `409 EMAIL_LINKED_TO_ACCOUNT` (hesaba bağlı üyeliğin e-postası değiştirilemez; ad değiştirilebilir).

### 36. `PATCH /users/:id/role`

- **Açıklama:** Rolü değiştirir.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Body:** `ChangeRoleDto` — `role`: `FOUNDER` veya `EMPLOYEE` (zorunlu).
- **Başarılı:** `200 OK`, kullanıcı görünümü. Rol zaten aynıysa değişiklik yapılmadan aynı görünüm döner.
- **Hatalar:** `400`, `401`, `403`, `404`, `409 LAST_FOUNDER_PROTECTED` (son aktif Founder'ın rolü düşürülemez).
- **Kurallar:** Founder'dan Employee'ye geçişte bekleyen ticket'lar atamaya dahil edilir.

### 37. `DELETE /users/:id`

- **Açıklama:** Kullanıcıyı **pasifleştirir**; kayıt silinmez.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Başarılı:** `204 No Content`.
- **Hatalar:** `400`, `401`, `403`, `404`, `409 LAST_FOUNDER_PROTECTED`.
- **Kurallar:** Pasifleştirilen çalışanın ticket'ları devredilir. Zaten pasifse işlem no-op'tur.

### 38. `POST /users/:id/activate`

- **Açıklama:** Pasif kullanıcıyı yeniden etkinleştirir.
- **Kimlik:** Bearer. **Yetkili:** FOUNDER.
- **Başarılı:** `200 OK`, kullanıcı görünümü.
- **Hatalar:** `400`, `401`, `403`, `404`.

---

## Staff ticket endpoint'leri

Liste ve ayrıntıyı FOUNDER ve EMPLOYEE okuyabilir. Durum değiştirme, atama ve mesaj yazma yalnızca EMPLOYEE'dir (sınıf düzeyi `@Roles(EMPLOYEE)`). Kurucu ticket'ları salt okunur görür; bu, iş kuralıyla uyumludur.

### 39. `GET /tickets`

- **Açıklama:** Şirketin ticket'larını filtreli listeler.
- **Kimlik:** Bearer. **Yetkili:** EMPLOYEE, FOUNDER.
- **Query:**

  | Parametre | Tip | Varsayılan | Kural |
  | --- | --- | --- | --- |
  | `page` | tam sayı | 1 | en az 1 |
  | `limit` | tam sayı | 10 | 1–100 |
  | `status` | enum | — | `OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED` |
  | `categoryId` | UUID | — | |
  | `assigneeId` | UUID veya `none` | — | `none` atanmamış ticket'lar |
  | `ticketId` | UUID | — | tam eşleşme |
  | `customerId` | UUID | — | yalnızca bu müşteri hesabına bağlı ticket'lar; e-posta değişse de eşleşir. Başka şirketin müşterisi boş liste döner. Hesap açılmadan önceki misafir ticket'ları dahil değildir |
  | `email` | metin | — | kısmi arama; normalize edilir; en fazla 254; `\u0000` yasak |
  | `subject` | metin | — | kısmi arama; en fazla 200; `\u0000` yasak |
  | `createdFrom` | ISO-8601 + saat dilimi | — | dahil |
  | `createdTo` | ISO-8601 + saat dilimi | — | hariç; `createdFrom`'dan sonra olmalı |

- **Başarılı:** `200 OK`, sayfalı. Öğe:

  ```json
  { "id": "<UUID>", "subject": "...", "status": "OPEN",
    "category": { "id": "<UUID>", "name": "..." },
    "requesterEmail": "musteri@ornek.com",
    "assignee": { "id": "<UUID>", "fullName": "..." } | null,
    "createdAt": "...", "updatedAt": "..." }
  ```

  Sıralama `createdAt DESC`.
- **Hatalar:** `400 VALIDATION_ERROR`, `401`, `403`.

### 40. `GET /tickets/:ticketId`

- **Açıklama:** Ticket ayrıntısı: mesajlar, atama ve durum geçmişi.
- **Kimlik:** Bearer. **Yetkili:** EMPLOYEE, FOUNDER.
- **Path:** `ticketId` UUID.
- **Başarılı:** `200 OK`. Veriler tek bir REPEATABLE READ transaction'ından okunur:

  ```json
  { "id": "<UUID>", "subject": "...", "status": "...",
    "category": { "id": "...", "name": "..." },
    "requester": { "email": "...", "customerId": "<UUID>" | null, "fullName": "..." | null },
    "assignee": { "id": "...", "fullName": "..." } | null,
    "messages": [ { "id", "senderType", "senderEmail", "sender", "body", "attachments", "createdAt" } ],
    "assignmentHistory": [ { "previousAssignee", "newAssignee", "assignedBy", "method", "reason", "createdAt" } ],
    "statusHistory": [ { "previousStatus", "newStatus", "actorType", "changedBy", "changedByEmail", "createdAt" } ],
    "resolvedAt": null, "autoCloseAt": null, "closedAt": null }
  ```

- **Hatalar:** `400`, `401`, `403`, `404 RESOURCE_NOT_FOUND` (`Ticket bulunamadı.`).

### 41. `PATCH /tickets/:ticketId/status`

- **Açıklama:** Ticket durumunu değiştirir.
- **Kimlik:** Bearer. **Yetkili:** EMPLOYEE.
- **Body:** `UpdateTicketStatusDto` — `status`: `OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED` (zorunlu).
- **Başarılı:** `200 OK`

  ```json
  { "id": "<UUID>", "status": "RESOLVED", "resolvedAt": "...", "autoCloseAt": "...",
    "closedAt": null, "updatedAt": "..." }
  ```

- **Hatalar:**
  - `400 VALIDATION_ERROR`, `401`, `403`, `404`
  - `409 INVALID_STATUS_TRANSITION`: geçiş yok (ör. `RESOLVED` → `OPEN`)
  - `409 TICKET_CLOSED`
  - `409 COMPANY_INACTIVE`
- **Geçişler (çalışan):** `OPEN` → `IN_PROGRESS`, `RESOLVED`, `CLOSED`; `IN_PROGRESS` → `RESOLVED`, `CLOSED`; `RESOLVED` ve `CLOSED` için geçiş yoktur. Aynı duruma istek etkisizdir ve `200` döner.
- **Kurallar:** `RESOLVED` olduğunda `autoCloseAt`, şirket ayarından hesaplanır. Çalışan mesajı durumu değiştirmez.

### 42. `PATCH /tickets/:ticketId/assignment`

- **Açıklama:** Ticket'ı aktif bir çalışana atar veya devreder.
- **Kimlik:** Bearer. **Yetkili:** EMPLOYEE.
- **Body:** `UpdateTicketAssignmentDto` — `employeeId`: UUID (zorunlu; atama kaldırılamaz).
- **Başarılı:** `200 OK`

  ```json
  { "id": "<UUID>", "status": "...", "assignee": { "id": "<UUID>", "fullName": "..." }, "updatedAt": "..." }
  ```

- **Hatalar:** `400`, `401`, `403`, `404 RESOURCE_NOT_FOUND`, `404 ASSIGNEE_NOT_AVAILABLE` (hedef aktif çalışan değil), `409 TICKET_CLOSED`, `409 COMPANY_INACTIVE`.
- **Kurallar:** Kurucu manuel atama yapamaz. Zaten aynı çalışanda olan ticket için işlem no-op'tur.

### 43. `GET /tickets/:ticketId/messages`

- **Açıklama:** Ticket mesajları (personel görünümü).
- **Kimlik:** Bearer. **Yetkili:** EMPLOYEE, FOUNDER.
- **Query:** `page`, `limit`. Sıralama `createdAt ASC`.
- **Başarılı:** `200 OK`, sayfalı. Öğe:

  ```json
  { "id": "<UUID>", "senderType": "CUSTOMER" | "EMPLOYEE", "senderEmail": "..." | null,
    "sender": { "id": "<UUID>", "fullName": "..." } | null,
    "content": "...", "attachments": [ { "id", "fileName", "mimeType", "sizeBytes" } ],
    "createdAt": "..." }
  ```

- **Hatalar:** `400`, `401`, `403`, `404`.

### 44. `POST /tickets/:ticketId/messages`

- **Açıklama:** Çalışan yanıtı; isteğe bağlı ek dosyalarla.
- **Kimlik:** Bearer. **Yetkili:** EMPLOYEE.
- **İçerik türü:** `application/json` veya `multipart/form-data` (dosyalar `files` alanında).
- **Body:** `CreateMessageDto` — `content`: boş olamaz, en fazla 10.000 karakter (zorunlu).
- **Ek kuralları:** [Ek (attachment) kuralları](#ek-attachment-kuralları).
- **Başarılı:** `201 Created`, personel mesaj görünümü.
- **Hatalar:**
  - `400 VALIDATION_ERROR`, `400 BAD_REQUEST`, `400 UNSUPPORTED_FILE_TYPE`
  - `401`, `403`, `404`
  - `409 TICKET_CLOSED`, `409 ATTACHMENT_LIMIT_EXCEEDED`
  - `413 PAYLOAD_TOO_LARGE`
  - `429 RATE_LIMIT_EXCEEDED` (`Retry-After` ile)
  - `500 STORAGE_UNAVAILABLE`
- **Mesaj sınırı:** Ticket ve çalışan başına 20 / dakika, 200 / saat.
- **Kurallar:** Mesaj sonrası müşteriye bildirim gider. Çalışan mesajı durumu değiştirmez.

### 45. `GET /tickets/:ticketId/attachments/:attachmentId`

- **Açıklama:** Ticket ekini indirir.
- **Kimlik:** Bearer. **Yetkili:** EMPLOYEE, FOUNDER.
- **Path:** `ticketId` UUID, `attachmentId` UUID.
- **Başarılı:** `200 OK`, dosya akışı. Başlıklar:
  - `Content-Type`: dosyanın MIME türü (`text/plain` için `charset=utf-8`)
  - `Content-Disposition: attachment; filename="..."; filename*=UTF-8''...`
  - `X-Content-Type-Options: nosniff`
  - `Cache-Control: private, no-store`
  - `Content-Length`
- **Hatalar:** `400`, `401`, `403`, `404 RESOURCE_NOT_FOUND` (`Ek bulunamadı.`). Akış ortasında hata olursa yarım dosya tamamlanmış gibi gösterilmez; bağlantı kesilir.

---

## Müşteri ve misafir ticket endpoint'leri (`/my/tickets`)

Tüm uçlar `@Requesters()` ile açıktır. Kapsam dışı ticket için `404` döner. Misafir yalnızca kendi ticket'ına erişir; liste ucu yalnızca müşteri içindir.

### 46. `GET /my/tickets`

- **Açıklama:** Müşterinin kendi ticket'ları.
- **Kimlik:** Bearer. **Yetkili:** CUSTOMER. Misafir `403 FORBIDDEN` alır.
- **Query:** `page`, `limit`.
- **Başarılı:** `200 OK`, sayfalı. Öğe: `{ "id", "categoryId", "subject", "status", "createdAt" }`. Sıralama `createdAt DESC`. Personel bilgisi dönmez.
- **Hatalar:** `400`, `401`, `403`.

### 47. `GET /my/tickets/:ticketId`

- **Açıklama:** Tek ticket.
- **Kimlik:** Bearer. **Yetkili:** CUSTOMER (kendi ticket'ı), GUEST (token'daki ticket).
- **Path:** `ticketId` UUID.
- **Başarılı:** `200 OK`, `{ "id", "categoryId", "subject", "status", "createdAt" }`.
- **Hatalar:** `400`, `401`, `404 RESOURCE_NOT_FOUND` (`Ticket bulunamadı.`).

### 48. `GET /my/tickets/:ticketId/messages`

- **Açıklama:** Ticket mesajları (müşteri görünümü).
- **Kimlik:** Bearer. **Yetkili:** CUSTOMER, GUEST (kendi ticket'ı).
- **Query:** `page`, `limit`. Sıralama `createdAt ASC`.
- **Başarılı:** `200 OK`, sayfalı. Öğe: `{ "id", "senderType", "content", "createdAt", "attachments" }`. Personel kimliği ve e-postası dönmez.
- **Hatalar:** `400`, `401`, `404`.

### 49. `POST /my/tickets/:ticketId/messages`

- **Açıklama:** Müşteri veya misafir mesajı; isteğe bağlı ek dosyalarla.
- **Kimlik:** Bearer. **Yetkili:** CUSTOMER, GUEST.
- **İçerik türü:** `application/json` veya `multipart/form-data` (dosyalar `files` alanında).
- **Body:** `CreateMessageDto` — `content`: boş olamaz, en fazla 10.000 (zorunlu).
- **Başarılı:** `201 Created`, müşteri mesaj görünümü.
- **Hatalar:**
  - `400 VALIDATION_ERROR`, `400 BAD_REQUEST`, `400 UNSUPPORTED_FILE_TYPE`
  - `401`, `404`
  - `401 UNAUTHORIZED`: pasif müşteri (AuthGuard, token doğrulamasında)
  - `403 FORBIDDEN`: e-postası doğrulanmamış müşteri
  - `403 CUSTOMER_BLOCKED`: adres engelli
  - `409 TICKET_CLOSED`, `409 ATTACHMENT_LIMIT_EXCEEDED`
  - Şirket pasifse AuthGuard `401` döner; `409 COMPANY_INACTIVE` yalnızca istek işlenirken şirket pasifleşirse oluşur.
  - `413 PAYLOAD_TOO_LARGE`
  - `429 RATE_LIMIT_EXCEEDED` (`Retry-After` ile)
- **Mesaj sınırı (müşteri ve misafir):** Ticket ve gönderen başına 10 / dakika, 60 / saat.
- **Kurallar:** `RESOLVED` ticket'a müşteri mesajı, ticket'ı aynı işlemde `OPEN` yapar ve zaman alanlarını temizler. Atanmış çalışana bildirim gider.

### 50. `GET /my/tickets/:ticketId/attachments/:attachmentId`

- **Açıklama:** Müşterinin veya misafirin ek dosyasını indirir.
- **Kimlik:** Bearer. **Yetkili:** CUSTOMER, GUEST (kendi ticket'ı).
- **Başarılı:** `200 OK`, dosya akışı (başlıklar [45](#45-get-ticketsticketidattachmentsattachmentid) ile aynı).
- **Hatalar:** `400`, `401`, `404 RESOURCE_NOT_FOUND` (`Ticket bulunamadı.` veya `Ek bulunamadı.`).

---

## Ticket açma (misafir ve müşteri)

### 51. `POST /tickets`

- **Açıklama:** Yeni ticket açar. Müşteri oturumuyla veya misafir doğrulama token'ıyla çalışır.
- **Kimlik:** `@AllowAnonymous()`: Bearer **olmadan** misafir yolu; Bearer ile müşteri yolu.
- **Yetkili:** CUSTOMER (oturumla), GUEST (token ile). Personel `403 FORBIDDEN` alır.
- **İçerik türü:** `application/json` veya `multipart/form-data`.
- **Misafir token'ı:**
  - JSON: `verificationToken` gövdede (20–200 karakter).
  - Multipart: `X-Verification-Token` başlığında. Gövdede de `verificationToken` gönderilirse `400 BAD_REQUEST`.
  - Token, ek yüklemeden önce doğrulanır, ancak **tüketilmez**. Tüketme, ticket oluşturma transaction'ında yapılır.
- **Body:** `CreateTicketDto`
  - `categoryId`: UUID (zorunlu)
  - `subject`: metin, boş olamaz, en fazla 200 (zorunlu)
  - `message`: metin, boş olamaz, en fazla 10.000 (zorunlu)
  - `verificationToken`: misafir için zorunlu; müşteri için gönderilmez (oturumla birlikte gönderilirse `400 BAD_REQUEST`)
- **Başarılı:** `201 Created`

  ```json
  { "id": "<UUID>", "categoryId": "<UUID>", "subject": "...", "status": "OPEN", "createdAt": "..." }
  ```

  Misafirin oturumu yoktur; erişim için [ticket-access-requests](#6-post-authticket-access-requests) akışı gerekir.
- **Hatalar:**
  - `400 VALIDATION_ERROR`, `400 BAD_REQUEST`
  - `401 UNAUTHORIZED`: misafir yolunda token yok
  - `401 VERIFICATION_LINK_INVALID`: misafir token'ı geçersiz, süresi dolmuş veya kullanılmış
  - `401 UNAUTHORIZED`: pasif müşteri (AuthGuard, token doğrulamasında)
  - `403 FORBIDDEN`: personel veya e-postası doğrulanmamış müşteri
  - `403 CUSTOMER_NOT_APPROVED`: `RESTRICTED` modda onaysız müşteri
  - `403 CUSTOMER_LOGIN_REQUIRED`: şirket misafir kabul etmiyor
  - `403 SITE_VERIFICATION_UNSUPPORTED`: `SITE_ACCOUNT` (MVP dışı)
  - `403 CUSTOMER_BLOCKED`: adres engelli
  - `404 RESOURCE_NOT_FOUND`: kategori yok
  - `409 CATEGORY_INACTIVE`: kategori pasif
  - `409 TICKET_ALREADY_ACTIVE`: aynı adres veya müşteri için kapanmamış ticket var
  - `413`, `415`, `429 RATE_LIMIT_EXCEEDED`
  - Şirket pasifse AuthGuard `401` döner; `409 COMPANY_INACTIVE` yalnızca istek işlenirken şirket pasifleşirse oluşur.
- **Rate limit:** IP başına 20 / 15 dk.
- **Kurallar:**
  - Müşteri ticket'ının `requesterEmail` alanı müşterinin adresidir; misafirde adres token'dan gelir.
  - Yeni ticket için personele duyuru gitmez; atanmış çalışana atama bildirimi gider.
  - Misafir için `TICKET_ACCESS_LINK` e-postası gönderilir.

---

## Public şirket bilgisi

### 52. `GET /public/companies/:companyId`

- **Açıklama:** Portalın kimlik doğrulaması olmadan ihtiyaç duyduğu şirket bilgisi.
- **Kimlik:** PUBLIC.
- **Path:** `companyId` UUID.
- **Başarılı:** `200 OK`. Yalnızca bu üç alan döner:

  ```json
  { "id": "<UUID>", "name": "Örnek Şirket", "customerAccessMode": "OPEN" }
  ```

  `customerAccessMode`: `RESTRICTED`, `OPEN` veya eski kayıtlarda `SITE_ACCOUNT` (MVP'de ticket açılamaz).
- **Hatalar:** `400 VALIDATION_ERROR`, `404 RESOURCE_NOT_FOUND` (`Şirket bulunamadı.`; şirket yok veya pasif).

---

## Ek (attachment) kuralları

Yükleme yapan endpoint'ler: `POST /tickets`, `POST /my/tickets/:ticketId/messages`, `POST /tickets/:ticketId/messages`.

| Kural | Değer | Aşıldığında |
| --- | --- | --- |
| Dosya alanı adı | `files` | Başka alan adı: `400 BAD_REQUEST` |
| Tek istekte dosya sayısı | en fazla 3 | `400 BAD_REQUEST` |
| Tek dosya boyutu | en fazla 10.000.000 byte | `413 PAYLOAD_TOO_LARGE` |
| Tek istekte toplam boyut | en fazla 20 MiB (20.971.520 byte) | `413 PAYLOAD_TOO_LARGE` |
| Ticket başına toplam boyut | en fazla 20 MiB (önceki ekler dahil) | `409 ATTACHMENT_LIMIT_EXCEEDED` |
| Ticket başına dosya sayısı | en fazla 3 (önceki ekler dahil) | `409 ATTACHMENT_LIMIT_EXCEEDED` |
| Desteklenen türler | PNG, JPEG, PDF, TXT | `400 UNSUPPORTED_FILE_TYPE` |
| Metin alanları | en fazla 10 alan, alan başına 64 KB | `400 BAD_REQUEST` |

Doğrulama aşamaları (gerçek davranış):

1. **Multer (akış sırasında, diske yazarken):** tek dosya 10.000.000 byte'ı aşarsa `413` (`LIMIT_FILE_SIZE`). Dosya sayısı 3'ü, alan sayısı veya alan boyutu sınırını aşarsa, ya da `files` dışında bir alan adı gelirse `400 BAD_REQUEST`. Multer sınırı tek dosya içindir; toplam boyutu denetlemez.
2. **`AttachmentService.prepare()` (Multer bitince):** tek istekteki dosyaların toplamı 20 MiB'ı (20.971.520 byte) aşarsa `413`. İçerik türü PNG, JPEG, PDF veya TXT değilse `400 UNSUPPORTED_FILE_TYPE`. Bu aşamada istek 3 dosyaya kadar 10 MB'lık dosya kabul ettiğinden, toplam sınır burada yakalanır. Dosyalar bu noktada zaten geçici dizindedir; istek sonunda temizlenir.
3. **Ticket sınırı (`assertWithinLimits`):** ticket'taki mevcut ekler ile yeni dosyaların toplamı 20 MiB'ı veya dosya sayısı 3'ü aşarsa `409 ATTACHMENT_LIMIT_EXCEEDED`. Kontrol, dosyalar depoya yüklenmeden önce yapılır ve transaction içinde (`attach`) tekrarlanır.

Tür doğrulaması içerik üzerinden yapılır; istemcinin MIME başlığına güvenilmez.
- Geçici dosyalar istek sonunda her durumda silinir.

---

## Ortak hata formatı

Tüm hatalar şu biçimdedir:

```json
{
  "success": false,
  "statusCode": 400,
  "code": "VALIDATION_ERROR",
  "message": "Gönderilen bilgiler geçersiz.",
  "details": [ { "field": "email", "message": "Geçerli bir e-posta adresi giriniz." } ],
  "timestamp": "2026-12-13T12:00:00.000Z",
  "path": "/customers",
  "requestId": "<UUID>"
}
```

- `details` yalnızca doğrulama hatalarında bulunur.
- `message` kullanıcıya gösterilebilir Türkçe metindir; istemci kararlarını `code` üzerinden vermelidir.
- Yanıtlar iç hata ayrıntısı, SQL veya yığın izi içermez; bunlar sunucuda loglanır.
- `requestId`, log eşleştirmesi için kullanılır.

### Durum kodları ve hata kodları

| HTTP | `code` | Ne zaman |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Gövde, query veya UUID doğrulaması |
| 400 | `BAD_REQUEST` | Genel hatalı istek (ör. yanlış dosya alanı, fazla dosya) |
| 400 | `UNSUPPORTED_FILE_TYPE` | Desteklenmeyen veya bozuk dosya |
| 401 | `UNAUTHORIZED` | Oturum yok |
| 401 | `INVALID_TOKEN` | JWT geçersiz |
| 401 | `TOKEN_EXPIRED` | JWT süresi dolmuş |
| 401 | `VERIFICATION_LINK_INVALID` | E-posta bağlantısı geçersiz veya kullanılmış |
| 403 | `FORBIDDEN` | Rol veya oturum türü yetkisiz |
| 403 | `CUSTOMER_BLOCKED` | Adres engelli |
| 403 | `CUSTOMER_NOT_APPROVED` | Müşteri onaylı değil |
| 403 | `CUSTOMER_LOGIN_REQUIRED` | Şirket misafir ticket kabul etmiyor |
| 403 | `SITE_VERIFICATION_UNSUPPORTED` | `SITE_ACCOUNT` MVP dışı |
| 404 | `RESOURCE_NOT_FOUND` | Kaynak yok veya erişim kapalı |
| 404 | `ASSIGNEE_NOT_AVAILABLE` | Atanacak aktif çalışan yok |
| 409 | `RESOURCE_CONFLICT` | Yinelenen kayıt veya eşzamanlı işlem |
| 409 | `COMPANY_INACTIVE` | Şirket pasif |
| 409 | `CATEGORY_INACTIVE` | Kategori pasif |
| 409 | `TICKET_ALREADY_ACTIVE` | Kapanmamış ticket zaten var |
| 401 | `TICKET_CLOSED` | Misafir erişimi ticket kapandığı için bitti |
| 409 | `TICKET_CLOSED` | Kapalı ticket değiştirilemez, mesaj almaz |
| 409 | `INVALID_STATUS_TRANSITION` | Bu durumdan istenen duruma geçiş yok |
| 409 | `LAST_FOUNDER_PROTECTED` | Son aktif Founder korunur |
| 409 | `ATTACHMENT_LIMIT_EXCEEDED` | Ticket başına 3 dosya / 20 MiB aşıldı |
| 413 | `PAYLOAD_TOO_LARGE` | Dosya, istek veya gövde çok büyük |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Desteklenmeyen içerik türü |
| 429 | `RATE_LIMIT_EXCEEDED` | Çok fazla istek |
| 500 | `INTERNAL_SERVER_ERROR` | Beklenmeyen hata |
| 500 | `STORAGE_UNAVAILABLE` | Dosya depolama kullanılamıyor |
| 503 | `SERVICE_UNAVAILABLE` | Veritabanı bağlantı hatası |

---

## Belirsiz noktalar

Bu bölüm, kodun ya da dokümanların net olmadığı konuları listeler. Bunlar davranış değişikliği yapılmadan önce karar gerektirir.

1. **Müşteri giriş bağlantısı ve onay:** `POST /auth/customer/login-requests` onaysız müşteriye de bağlantı gönderebilir. Onay kontrolü ticket açma aşamasında yapılır. Bağlantı göndermeden önce onay kontrolünün gerekip gerekmediği netleştirilmelidir.
2. **Çalışan yanıtı yetkisi:** `POST /tickets/:ticketId/messages` ve `PATCH /tickets/:ticketId/status` yalnızca EMPLOYEE rolünü kontrol eder. Atanan çalışana özel kontrol yoktur; herhangi bir aktif çalışan şirketin herhangi bir ticket'ına yanıt verebilir. İş kurallarında bu kısıt açıkça yazılmamıştır.
3. **Pasif kategoriler:** `GET /categories` pasif kategorileri de döndürür; yalnızca `GET /public/companies/:companyId/categories` aktif olanları döner. Yönetim ekranı için bu beklenen davranış mı, teyit edilmeli.
4. **Şirket yanıt biçimi:** `GET /companies*` ve `POST /companies` Company entity'sini doğrudan döndürür. Sonradan eklenecek iç alanların da sızma riski vardır; ayrı bir görünüm tanımlanması düşünülebilir.
5. **Misafir oturumu:** `POST /tickets` misafir için oturum döndürmez; erişim için ayrıca bağlantı istenmesi gerekir. Kodda açıkça yazılmıştır, ancak beklenen kullanıcı akışı bu olmayabilir.
6. **Genel `RESOURCE_CONFLICT`:** Bazı 409 yanıtları (ör. adres çakışması, `Bu e-posta şirkette zaten kayıtlı.`) özel bir `errorCode` olmadan üretilir ve istemci genel `RESOURCE_CONFLICT` alır.
7. **Rate limit sayaçları:** Bellek içidir. Birden fazla süreçte her süreç ayrı sayar; gerçek sınır çarpılır. Ayrıntı için [OPERATIONS.md](OPERATIONS.md#reverse-proxy-ve-rate-limit).
8. **Dosya türü ayrıntısı:** PNG, JPEG, PDF, TXT kayıtlı türlerdir; kabul kriteri içerik denetimindedir. Her türün ayrıntılı doğrulama kuralı bu dokümanda sıralanmamıştır.
9. **Tarih sınırları:** `createdFrom` ve `createdTo` için ISO-8601 ve saat dilimi zorunluluğu uygulanır. Saat dilimi ve yıl sınırları veritabanı tarafında da uygulanır; yanlış aralık `400` döner.

## Kontrol özeti

- Taranan controller: **14**
- Belgelenen endpoint: **52** (`GET /me` ve `POST /auth/email-change-confirmations` dahil)
- Kaynak: controller'lar, DTO'lar, `AuthGuard`, `RequesterTicketGuard`, `GuestUploadGuard`, `MessageRateLimitGuard`, `RateLimitGuard`, `ApiExceptionFilter`, `DatabaseErrorFilter`, `ValidationPipe` yapılandırması ve ilgili servisler.
- Bu doküman yazılırken testler çalıştırılmadı; hazırlık yalnızca kaynak okunarak yapıldı.
