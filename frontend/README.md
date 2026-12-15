# Deskly Frontend

Deskly müşteri destek platformunun web arayüzü: React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, React Router, TanStack Query.

**Durum:** anasayfa (`/`), şirket kaydı (`/register`), giriş yönlendirme (`/login`), personel paneli (`/app`), müşteri portalı (`/portal`) ve misafir görünümü (`/guest`) hazır. Kurucu ve çalışan müşterileri (`/app/customers`) ve engellenen adresleri (`/app/blocked-emails`) yönetir. Müşteri ayrıntısındaki salt okunur talep geçmişi `GET /tickets?customerId=` kullanır; bu filtreyi tanımayan eski bir backend filtreyi yok sayar, bu yüzden önce backend yayınlanmalıdır.

| Kullanıcı | Menü |
| --- | --- |
| Ziyaretçi | Anasayfa, Giriş yap, Şirket oluştur |
| Kurucu | Genel Bakış, Talepler, Müşteriler, Engellenen adresler, Çalışanlar, Kategoriler, Şirket Ayarları, Hesabım |
| Çalışan | Genel Bakış, Talepler, Müşteriler, Engellenen adresler, Hesabım |
| Müşteri | Destek Taleplerim, Yeni talep, Hesabım |
| Misafir | Yalnızca kendi talebi ve "Erişimi sonlandır" |

Giriş şirkete özeldir (`/c/:companyId/...`). Backend'de e-postadan şirket bulan bir uç olmadığından `/login` portal adresini ister.

## Gereksinim

Node.js 22.22 veya üzeri (React Router 8).

## Kurulum

```bash
npm install
cp .env.example .env    # PowerShell: Copy-Item .env.example .env
npm run dev
```

Uygulama `http://localhost:5173` adresinde açılır. Tasarım sistemi önizlemesi `http://localhost:5173/dev/design-system` adresindedir; yalnızca geliştirme sunucusunda bulunur, production paketine girmez.

## Komutlar

| Komut | İş |
| --- | --- |
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` | Tip kontrolü ve production derlemesi |
| `npm run preview` | Derlenmiş çıktıyı sunar |
| `npm run typecheck` | Yalnızca tip kontrolü |
| `npm run lint` | ESLint |
| `npm run test` | Testler (bir kez) |
| `npm run test:watch` | Testler (izleme modu) |

## Ortam değişkenleri

| Değişken | Açıklama |
| --- | --- |
| `VITE_API_URL` | Backend API taban adresi: `/api` veya tam `https` adresi. Boşsa `/api`. Hatalı değerde build durur. |
| `API_PROXY_TARGET` | Geliştirme proxy'sinin hedefi. Boşsa `http://localhost:3000`. Tarayıcı paketine girmez. |

`VITE_` önekli değişkenler tarayıcı paketine gömülür; secret koymayın.

Backend'de global prefix yoktur. Geliştirmede Vite, `/api/...` isteğini `/api` önekini silerek backend'e iletir. Production'da ya aynı işi yapan bir reverse proxy gerekir ya da `VITE_API_URL` backend adresi olmalı ve backend'de `CORS_ORIGINS` tanımlanmalıdır.

## API katmanı

- `lib/api/client.ts`: React'ten bağımsız fetch istemcisi. Hata `ApiError` olarak, iptal `AbortError` olarak gelir. Karar verirken `message`'a değil `code`'a bakın.
- `features/<ad>/`: `types.ts` (DTO'lar), `api.ts` (istekler), `queries.ts` (query key ve `queryOptions`). Anahtar düzeni `[feature, kapsam, ...parametreler]`.
- `useQuery` yalnızca GET için kullanılır; ağ hatası ve 503'te iki kez tekrar dener. Mutation'lar tekrar denenmez ve çevrimdışıyken kuyruğa alınmaz.
- Testlerde istekler MSW ile karşılanır; karşılığı olmayan istek testi düşürür.

## Oturum

- Dört ayrı oturum: personel, müşteri, misafir ve sistem genelindeki hesap (`/account/*`; şirket verisine erişmez, `/login` akışını değiştirmez). Access token (15 dk) yalnızca bellekte, `features/auth/session-store.ts` içindedir; loglanmaz. `localStorage`'da yalnızca gizli olmayan iz (`deskly.session.<tür>`) ve son şirket bulunur.
- Refresh token `HttpOnly; Secure; SameSite=Strict` çerezdedir; JavaScript okuyamaz. Sayfa yenilenince ve access token dolunca `session-refresh.ts` sessizce yeniler (tek uçuş + Web Locks). `401 TOKEN_EXPIRED` alan istek yenilemeden sonra bir kez tekrarlanır; yenileme ağ, `429` veya `5xx` ile başarısızsa oturum kapanmaz.
- API ile arayüz aynı *site* olmalıdır (çerez `SameSite=Strict`). `Secure` çerez düz `http` üzerinde yalnızca `localhost`'ta çalışır (Safari ve LAN IP'sinde çalışmaz).
- Kimlikli istekler `sessionClients.<tür>` ile yapılır. Token gönderilen istek `401` alırsa ve depodaki token hâlâ aynıysa yalnızca o oturum kapanır. `403` oturumu kapatmaz. Misafirde `401 TICKET_CLOSED` giriş sayfasına yönlendirmez: kapanma bildirilir ve gönderilemeyen metin salt okunur gösterilir (yalnızca bellekte tutulur).
- Kimlikli query anahtarları `sessionKey(<tür>)` ile başlamalıdır; oturum değişince veya kapanınca bu cache silinir (yenileme silmez).
- Route koruması `RequireSession` ve `RequireStaffRole` iledir. Bu yalnızca arayüz kolaylığıdır; yetkiyi backend uygular.
- E-posta bağlantısındaki `#` parametreleri belleğe alınıp adresten silinir; token yalnızca düğmeye basılınca tüketilir.
- Çıkış sunucudaki oturumu iptal eder; sunucuya ulaşılamazsa oturum açık kalır ve hata gösterilir. "Hesabım" sayfasında açık oturumlar listelenir, tek tek veya tümü kapatılır.
- XSS bellekteki access token ile istek gönderebilir: üçüncü taraf script eklemeyin, `dangerouslySetInnerHTML` kullanmayın.

## Giriş bağlantısı ve talep oluşturma

| Adres | İş |
| --- | --- |
| `/c/:companyId` | Destek portalı giriş sayfası |
| `/c/:companyId/staff-login`, `/login`, `/access`, `/new-ticket` (son üçü de `/c/:companyId` altında) | Personel girişi, müşteri girişi, misafir erişimi ve yeni talep için doğrulama bağlantısı isteme |
| `/tickets/new#companyId=…&token=…` | Doğrulama bağlantısıyla talep oluşturma |
| `/portal/tickets/new` | Oturum açmış müşterinin yeni talebi |
| `/c/:companyId/tickets/:ticketId` | Müşteri e-postasındaki bağlantı; oturuma göre müşteri veya misafir sayfasına yönlendirir |
| `/c/:companyId/staff/tickets/:ticketId` | Personel e-postasındaki bağlantı; oturum yoksa personel girişinden sonra talebe döner |
| `/c/:companyId/guest/tickets/:ticketId` | Misafir e-postasındaki bağlantı; bu talebin oturumu yoksa erişim bağlantısı isteme sayfasına gider |
| `/ticket-access#token=…&ticket=…` | Misafir erişim bağlantısı; bu talebin geçerli oturumu varsa bağlantı tüketilmeden talep açılır |

- Dosya sınırları `features/tickets/attachments.ts` içindedir ve backend kurallarının kopyasıdır; içerik kontrolünü backend yapar.
- Formlar React Hook Form ve Zod kullanır. Zod'u `@/lib/zod` üzerinden içe aktarın; doğrudan `zod` importu CSP ihlali üretir.
- E-posta bağlantılarının geliştirmede çalışması için backend'de `APP_URL=http://localhost:5173` olmalıdır.

## Güvenlik başlıkları (CSP)

- Politika `lib/security/csp.ts` içinde üretilir. Geliştirme sunucusunda uygulanmaz (Vite HMR inline script kullanır).
- `npm run preview`, politikayı `Content-Security-Policy-Report-Only` olarak gönderir. İhlaller tarayıcı konsolunda görünür.
- `deploy/nginx.example.conf` bir **örnektir**, hiçbir sunucuda denenmemiştir. Sunucuya uyarlayın; API farklı origin'deyse `connect-src`'ye ekleyin.
- Docker imajındaki `nginx.conf` politikayı **zorlayıcı** gönderir. `VITE_API_URL` tam adresse imaj derlenirken o origin `connect-src`'ye eklenir.
- Örnek yapılandırmada gerçek sunucuda ihlal görülmediğini doğruladıktan sonra başlığı `Content-Security-Policy` yapın ve `frame-ancestors 'none'` ekleyin.
- Nginx arkasında backend'de `TRUST_PROXY=1` gerekir; yoksa istek sınırları tüm kullanıcılar için ortak sayılır.

## Yapı

```
src/
├── app/
│   ├── providers/   # uygulama genelindeki provider'lar
│   ├── router/      # route haritası ve geçici sayfalar
│   ├── layouts/     # Public, Staff, Portal, Guest
│   └── dev/         # tasarım sistemi önizlemesi
├── components/
│   ├── ui/          # shadcn/ui
│   └── shared/      # uygulamaya özel ortak bileşenler
├── features/<ad>/   # özelliğe ait tipler, API istekleri, query'ler
├── lib/             # api/, query/, cn, sabitler
└── test/            # test kurulumu ve MSW sunucusu
```

## Kurallar

- Arayüz dili Türkçedir.
- Renkler `src/index.css` içindeki değişkenlerden kullanılır; bileşenlere sabit renk yazılmaz. Dark mode yoktur.
- shadcn bileşeni eklemek: `npx shadcn add <ad>`. CLI `cn` paketini eklerse importu `@/lib/utils` yapın ve paketi kaldırın.
- Bileşen dosyaları yalnızca bileşen export eder; varyant tanımları ayrı `*-variants.ts` dosyasındadır.
