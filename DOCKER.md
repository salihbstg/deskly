# Deskly — Docker ile çalıştırma

Üç servis: `postgres` (PostgreSQL 17), `backend` (NestJS), `frontend` (Nginx).
Yalnızca frontend host'a açılır (varsayılan `127.0.0.1:8080`); `/api/` istekleri
önek silinerek backend'e iletilir. Tüm komutlar proje kökünde çalıştırılır.

## Kurulum

Windows/macOS: Docker Desktop. Linux: Docker Engine ve Compose eklentisi.
Kontrol: `docker version` ve `docker compose version` (Compose 2.29 ile denendi).

## Environment yapılandırması

`.env.example` dosyasını kökte `.env` olarak kopyalayın ve "Zorunlu" alanları
doldurun. `backend/.env` Compose tarafından kullanılmaz ve imaja kopyalanmaz.

- Backend `NODE_ENV=production` ile çalışır; eksik veya hatalı ayarla açılmaz
  (koşullar: `backend/OPERATIONS.md`).
- `POSTGRES_PASSWORD` bağlantı adresine gömülür; yalnızca harf ve rakam kullanın.
  Parola, kullanıcı ve veritabanı adı **ilk kurulumda** volume'a yazılır;
  sonradan `.env` içinde değiştirmek veritabanını güncellemez.
- `APP_URL` https olmalıdır. Compose TLS sağlamaz; önüne bir TLS proxy'si koyun.
- `TRUST_PROXY`: yalnızca konteyner Nginx'i varsa `1`. Önünde bir TLS proxy'si
  daha varsa `2` (aksi halde tüm kullanıcılar rate limit'te tek IP sayılır). `2`
  iken frontend portuna proxy atlanarak erişilememelidir. Dış proxy
  `X-Forwarded-For` eklemeli ve `client_max_body_size 25m` kullanmalıdır.
- Oturum çerezi `Secure; SameSite=Strict`'tir: arayüz https (veya `localhost`)
  üzerinden açılmalı, API aynı site olmalıdır. `AUTH_COOKIE_PATH` (`/api/auth`)
  yalnızca `VITE_API_URL` değiştirilirse ayarlanır.
- `VITE_API_URL` build zamanında pakete gömülür (varsayılan `/api`).

## İlk çalıştırma

```bash
docker compose config -q                 # yapılandırmayı doğrula
docker compose build
docker compose up -d --wait postgres
docker compose run --rm backend npm run migration:show:prod
docker compose run --rm -e PGOPTIONS="-c lock_timeout=5s" backend npm run migration:run:prod
docker compose up -d --wait
```

Arayüz: <http://127.0.0.1:8080>

## Build, başlatma ve durdurma

```bash
docker compose build            # imajları derle
docker compose up -d --wait     # başlat
docker compose ps               # durum ve healthcheck
docker compose stop             # durdur
docker compose start            # yeniden başlat
docker compose down             # konteynerleri kaldır (veri volume'da kalır)
```

`docker compose down -v` veritabanını **siler**; kullanmayın. Backend'i birden
fazla kopya çalıştırmayın (`--scale` yok): rate limit bellek içidir.

## Loglar

```bash
docker compose logs -f backend
docker compose logs --tail 100 frontend postgres
```

Her servis en fazla 3 × 10 MB log tutar.

## Migration

Migration'lar uygulama açılışında **çalışmaz**. Yeni sürümden önce tek seferlik
adım olarak çalıştırın:

```bash
docker compose run --rm backend npm run migration:show:prod
docker compose run --rm -e PGOPTIONS="-c lock_timeout=5s" backend npm run migration:run:prod
```

Kilit ve sıra uyarıları için `backend/OPERATIONS.md` › Migration.

## PostgreSQL yedekleme ve geri yükleme

`POSTGRES_USER` / `POSTGRES_DB` değiştirdiyseniz `deskly` yerine onları yazın.
Dosya yönlendirmesi (`>`) yerine `cp` kullanılır; PowerShell ikili veriyi bozar.
Git Bash'te önce `export MSYS_NO_PATHCONV=1` çalıştırın.

Yedek:

```bash
docker compose exec -T postgres pg_dump -U deskly -d deskly -Fc -f /tmp/deskly.dump
docker compose cp postgres:/tmp/deskly.dump ./deskly.dump
```

Yedek dosyası kişisel veri içerir: repoya eklemeyin, sunucu dışında saklayın.

Geri yükleme (**mevcut verinin üzerine yazar**):

```bash
docker compose stop backend
docker compose cp ./deskly.dump postgres:/tmp/restore.dump
docker compose exec -T postgres pg_restore -U deskly -d deskly --clean --if-exists --single-transaction /tmp/restore.dump
docker compose up -d --wait
```

Geri yüklemeden **önce** `.env` içinde `STORAGE_CLEANUP_MODE=dry-run` olduğundan
emin olun ve `STORAGE_INSTALLATION_ID` değerini yenileyin; aksi halde ek
dosyaları silinebilir (`backend/OPERATIONS.md` › Yedekten dönme).

## Güncelleme

```bash
# 1. Yedek alın (yukarıda).
# 2. Geri dönüş için mevcut imajları etiketleyin.
docker tag deskly-backend deskly-backend:previous
docker tag deskly-frontend deskly-frontend:previous
git pull
docker compose build --pull
docker compose run --rm -e PGOPTIONS="-c lock_timeout=5s" backend npm run migration:run:prod
docker compose up -d --wait
```

Oturum sürümüne geçiş (`AddAuthSessions`): migration yalnızca tablo ekler;
backend ve frontend birlikte güncellenmelidir. Herkes bir kez yeniden giriş
yapar. Geri dönüşte önce eski imajlar başlatılır; yeni tablolar eski sürümü
etkilemez, istenirse yeni imajla `migration:revert` edilir (oturumlar silinir).

Hesap sürümü (`AddAccounts`): üç enum yeniden oluşturulduğu için
`email_notifications`, `email_verifications` ve `auth_sessions` kısa süre
kilitlenir; yoğun olmayan bir saatte çalıştırın. Geri dönüşte sıra önemlidir:
backend durdurulur, yeni imajla `migration:revert` edilir (hesaplar, hesap
oturumları ve bekleyen hesap e-postaları silinir), sonra eski imajlar
başlatılır.

Doğrulamalı şirket kaydı (`AddUserAccount`): `users` tablosuna boş bir sütun
ekler. `POST /companies` artık hesap oturumu ister; backend ve frontend
birlikte güncellenmelidir. Geri dönüşte sütun eski sürümü etkilemez; istenirse
yeni imajla `migration:revert` edilir (yalnızca hesap bağları silinir). `revert` her seferinde son migration'ı geri alır: `AddAccounts`'ı geri
almadan önce bu migration geri alınmalıdır.

Üyelik bağlama ve merkezi giriş (`AddMembershipLinks`): yalnızca sütun, kısıt ve
indeks ekler; hiçbir kayıt kendiliğinden bağlanmaz. Backend ve frontend birlikte
güncellenmelidir: `/login` e-posta ve parola ister. Geri dönüşte önce yeni imajla
`migration:revert` edilir (müşteri bağları, onay redleri ve bekleyen hesap e-postası
değişiklikleri silinir; değişmiş adresler satırlarda kalır).

Bildirimden talebe dönüş (`AddAccountLinkTarget`): `email_notifications` ve
`email_verifications` tablolarına boş bir `target` sütunu ve kısıt ekler. Backend
ve frontend birlikte güncellenmelidir. Geri dönüşte yeni imajla `migration:revert`
edilir; bekleyen bağlantılar çalışmaya devam eder, yalnızca hedef talebi unutur.

Eski girişin kaldırılması (`RemoveLegacyLogin`): personel ve müşteri
`auth_sessions` kayıtlarını, eski giriş e-postası ve token kayıtlarını ve enum
değerlerini siler; `email_notifications` ve `email_verifications` kısa süre
kilitlenir. Silinen kayıtlar geri gelmez, **önce yedek alın**. Backend ve
frontend birlikte güncellenmelidir. Herkes hesap açıp üyeliğini onaylayarak
girer. Geri dönüşte yeni imajla `migration:revert` edilir (yalnızca enum
değerleri geri gelir), sonra eski imajlar başlatılır.

PostgreSQL ana sürümünü (`17`) yalnızca etiketi değiştirerek yükseltmeyin;
yedekle–geri yükle gerekir.

## Healthcheck

Backend'de ayrı bir health endpoint'i yoktur. Healthcheck, var olmayan bir
şirketi `GET /public/companies/:id` ile sorgular ve `404` bekler; böylece HTTP,
veritabanı bağlantısı ve `companies` tablosu denetlenir. Bekleyen her migration'ı
yakalamaz. Her denetim backend loguna bir `WARN` satırı yazar.
