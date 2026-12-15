# Deskly Backend — İşletim Notları

## Ortam değişkenleri

Tam liste `.env.example` içindedir. Zorunlu olanlar: `DATABASE_URL`, `JWT_SECRET`
(en az 32 karakter), `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
`CLOUDINARY_API_SECRET`. Eksik Cloudinary ayarında uygulama açılmaz; Cloudinary'ye
**erişilememesi** açılışı engellemez.

### Production

Dağıtım ortamı `NODE_ENV=production` vermelidir (`npm run start:prod` bunu kendisi
ayarlamaz; verilmezse aşağıdaki denetim çalışmaz). Bu durumda eksik veya hatalı
ayarla uygulama açılmaz:

| Değişken | Koşul |
| --- | --- |
| `DATABASE_URL` | `postgres://` veya `postgresql://` |
| `JWT_SECRET` | en az 32 karakter |
| `EMAIL_TRANSPORT` | `resend` |
| `RESEND_API_KEY` | dolu |
| `EMAIL_FROM` | `a@b.com` veya `Ad <a@b.com>` |
| `APP_URL` | `https://`; sorgu, `#`, kimlik bilgisi ve sondaki `/` yok |
| `STORAGE_ENV` | `a-z`, `0-9`, `-`; `development` olamaz |
| `STORAGE_INSTALLATION_ID` | UUID |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | dolu |

`STORAGE_ENV` daha önce tanımlanmadan `NODE_ENV=production` ile çalışmış bir
kurulumda `production` verin; başka bir değer mevcut ekleri okunamaz yapar.
`CORS_ORIGINS` ve `TRUST_PROXY` isteğe bağlıdır, verilirse açılışta denetlenir.

## Reverse proxy ve rate limit

- `TRUST_PROXY` boşsa `X-Forwarded-For` yok sayılır.
- Proxy arkasında hop sayısı (`1`) veya proxy adresleri (`10.0.0.0/8`) verin.
  Hop sayısı kullanıyorsanız uygulamaya proxy'yi atlayarak erişilememeli; aksi
  halde istemci IP'si sahtelenebilir. `true` kabul edilmez.
- **Rate limit bellek içidir ve tek örnek içindir.** Birden fazla örnekte sınır
  örnek sayısıyla çarpılır; merkezi bir sayaç (ör. Redis) olmadan çok örnekli
  üretim kurulumu uygun değildir.
- Mesaj gönderme route'ları IP yerine şirket, ticket ve gönderen başına
  dakikalık ve saatlik sınırlanır (değerler `docs/business-rules.md` 6.1).
  Yetkisiz istekler hak harcamaz; yetkili ama reddedilen (400, 403 engel, 409)
  istekler harcar. Aşımda `429` ve saniye cinsinden `Retry-After` döner.
  Sayaçlar yeniden başlatmada sıfırlanır.

## CORS

`CORS_ORIGINS` virgülle ayrılmış tam origin listesidir. Boşsa CORS kapalıdır.

## Ek yükleme

- Dosya başına 10.000.000 bayt, ticket başına 3 dosya ve toplam 20 MiB.
  DB'deki `size_bytes` kısıtı 20 MiB üst sınırı olarak bilinçli bırakılmıştır.
- Dosyalar Cloudinary'ye DB transaction'ından **önce** yüklenir. Transaction
  başarısız olursa silinir; silinemezse temizlik işine kalır. Commit sonucu
  belirsizse dosya korunur.
- Misafir, multipart ile ticket açarken doğrulama token'ını
  `X-Verification-Token` başlığında gönderir (JSON isteğinde gövdede kalır).

## Depo temizliği

- Saatte bir çalışır. `STORAGE_CLEANUP_MODE=delete` değilse hiçbir şey silinmez.
- Depo kısmı PostgreSQL advisory lock ile tek örnekte çalışır (transaction
  modundaki bir bağlantı havuzlayıcı session kilitlerini bozar). Yarım kalan
  `.part` dosyaları her örneğin kendi diskinde temizlenir.
- Yalnızca `deskly/{STORAGE_ENV}/{STORAGE_INSTALLATION_ID}/` altı silinebilir.
- Şu durumlarda silme yapılmaz: kimlik yok veya geçersiz; DB'deki eklerin hiçbiri
  bu kimliğe ait değil; kayıtlı dosyalar bu Cloudinary hesabında yok; klasörün
  sahiplik kaydı başka veritabanına ait; aday sayısı
  `STORAGE_CLEANUP_MAX_DELETES` (100) değerini ya da 10'dan fazlayken
  `STORAGE_CLEANUP_MAX_DELETE_RATIO` (0.2) oranını aşıyor.

### `STORAGE_INSTALLATION_ID`

Her kuruluma özel bir UUID üretin ve DB yedeğinden bağımsız saklayın. Yoksa
yükleme çalışır (`unassigned` klasörüne) ama depo temizliği yapılmaz.

### Yedekten dönme ve klonlama

**Temizliği açmadan önce kimliği mutlaka değiştirin:**

1. Temizliği `dry-run` yapın.
2. Geri yüklenen veya klonlanan kuruluma **yeni** bir `STORAGE_INSTALLATION_ID`
   verin. Klona mümkünse ayrı `STORAGE_ENV` de verin.
3. Eski dosyalar okunmaya devam eder, silinmez ve artık otomatik temizlenmez.
   İlk yeni ek yüklenene kadar temizlik `foreign-records` ile durur.

Kimlik değiştirilmeden eski yedek geri yüklenirse, yedekten sonra yüklenen
dosyalar sahipsiz görünür; eşiklerin altında kalan sayıdaysa **silinirler**.

## Outbox e-postaları

- Teslim **en az bir kez**dir: sağlayıcıya gönderimden sonra, durum yazılmadan
  önce süreç çökerse veya gönderim 60 sn'lik kiralamayı aşarsa e-posta iki kez
  gidebilir. Token taşımayan e-postalarda outbox kaydının kimliği Resend
  idempotency anahtarı olarak gönderilir (sağlayıcı 24 saat saklar); token
  taşıyanlarda anahtar yoktur.
- Ticket ataması değişince bekleyen eski atama bildirimleri aynı transaction'da
  iptal edilir; gönderimden hemen önce alıcının hâlâ geçerli olduğu yeniden
  denetlenir. Gönderim başladıktan sonraki devir geri alınamaz; eski atanana
  "devredildi" e-postası ardından gider.
- Çalışana giden "yeni müşteri mesajı" bildirimi de gönderimden hemen önce aynı
  denetimden geçer: alıcı artık ticket'ın aktif atananı değilse iptal edilir.
  Müşteriye giden yanıt bildirimi atamadan etkilenmez.
- Gönderimden hemen önce pasif şirket (tüm türler) ve engelli adres (yalnızca
  ticket doğrulaması) kontrol edilir; iptal edilen kayıt `FAILED` olur ve şirket
  yeniden etkinleşse de gönderilmez.
- **Yeni sürümden önce** `1797170000000-AddTicketUnassignedNotification`
  migration'ı uygulanmalıdır. Uygulanmazsa (test veritabanında doğrulandı):
  - `500` döner: aktif Employee varken ticket açma, manuel devir/üstlenme,
    açık ticket'ı devralınacak Employee'yi pasifleştirme veya Founder yapma,
    ticket beklerken yeni Employee ekleme.
  - Outbox turu tümden başarısız olur: erişim ve doğrulama bağlantıları dahil **hiçbir
    e-posta gitmez** (istek yine `202` döner, kayıtlar `PENDING` bekler).
  - Çalışmaya devam eder: aktif Employee yokken ticket açma, durum değiştirme,
    mesaj yazma, atanabilir listesi.
- Bu migration enum'u yeniden kurar: `email_notifications` tablosu yeniden
  yazılır ve süre boyunca `ACCESS EXCLUSIVE` kilitlenir (okuma da bekler). Hata
  olursa tümüyle geri alınır. Geri alma (`down`) `TICKET_UNASSIGNED`
  kayıtlarını **siler**. Bu sırada bildirim yazan iş istekleri bekler ve şirket
  satırı kilidini tutar; commit sonrası devam eder.
- Birden fazla uygulama kopyası çalışırsa e-posta sırası garanti edilmez: eski
  "atandı" e-postası "devredildi"den sonra ulaşabilir. Kiralama süresi
  uygulama saatiyle yazılıp veritabanı saatiyle okunur; sunucu saatleri
  eşitlenmiş (NTP) olmalıdır.

## Otomatik ticket kapanma

- `TICKET_AUTO_CLOSE_ENABLED=false` ile kapatılır; tanımsızsa açıktır. Testler
  kapalı çalışır.
- Her uygulama örneğinde 60 sn'de bir çalışır. Bir tur en fazla 50 şirketi
  (süresi en uzun zamandır dolmuş olan önce) ve şirket başına en fazla 100
  ticket'ı (süresi en eski olan önce) işler; kalanlar sonraki turlara kalır.
- Gecikme bir dakikayla sınırlı **değildir**. Çok sayıda ticket'ın süresi aynı
  anda dolduğunda, uygulama veya veritabanı kesintisinden sonra biriken
  ticket'larda, şirket satırı kilitli olduğu için erteleme yaşandığında veya
  şirketin işlemi tekrar tekrar hata verdiğinde kapanma birden fazla tura
  uzayabilir. Ertelenen ve hatalı şirket sayısı tur özeti logunda görünür.
- Her şirket ayrı transaction'dır: şirket satırı `FOR NO KEY UPDATE SKIP LOCKED`,
  ardından ticket'lar `FOR UPDATE` ile kilitlenir (Company → Ticket). Şirket
  satırı o anda kilitliyse (kullanıcı işlemi veya başka bir örnek) şirket sonraki
  tura ertelenir; birden fazla örnek aynı ticket'ı iki kez kapatmaz.
- Kapanış, `SYSTEM` durum geçmişi ve `STATUS_CHANGED` bildirimi birlikte
  yazılır. Hata olursa yalnızca o şirketin işlemi geri alınır ve sonraki turda
  yeniden denenir.
- Süre veritabanı saatiyle karşılaştırılır.
- Log: işlem olan turlarda tek satır özet (kapatılan ticket, ertelenen ve hatalı
  şirket sayısı); hata satırında yalnızca şirket kimliği ve hata türü yazılır.
- Uzun bir kesintiden sonraki ilk turlar çok sayıda durum e-postası üretebilir.

## Migration

Migration'lar derlenmiş çıktıdan çalışır; `src/`, `ts-node` ve geliştirme
bağımlılıkları gerekmez. `backend/` klasöründe, `npm run build` sonrasında:

```bash
npm run migration:show:prod
PGOPTIONS="-c lock_timeout=5s" npm run migration:run:prod
```

- Komutlar `DATABASE_URL` neyi gösteriyorsa ona uygulanır.
- Docker komutları için `../DOCKER.md`. Repoda CI yapılandırması yok. Migration,
  uygulama açılışında değil, yeni sürümden önce **tek seferlik ayrı bir adım**
  olmalıdır.
- `lock_timeout` hatası alırsanız hiçbir şey uygulanmamıştır; yoğunluk azken
  tekrar deneyin. Bu sınır kilit beklemesini keser, migration süresini kesmez.

### `1797170000000` için sıra

1. Yedek alın. `email_notifications` boyutunu ve boş diski kontrol edin
   (yeniden yazım tablonun ve index'lerinin ikinci bir kopyasını oluşturur).
2. `migration:show:prod` ile bekleyen migration'ları görün; birden fazlaysa hepsi
   tek transaction'da çalışır.
3. Uzun süren transaction olmadığından emin olun: migration onu beklerken
   tabloya gelen sonraki tüm okuma ve yazmalar da sıraya girer.
4. Yeni sürümü derleyin ve eski sürüm çalışırken `migration:run:prod` çalıştırın.
5. Yeni sürümü yayınlayın; eski kopyaları kısa sürede kapatın (eski sürüm
   "devredildi" kayıtlarını işlemez, eski atama bildirimlerini iptal etmez).
6. Sorun olursa önce yalnızca uygulamayı geri alın; `down` kayıt sildiği için
   gerekmedikçe çalıştırmayın.

Yerel ölçüm (sentetik veri, üretim değil): 100 bin satır (17 MB) ≈ 0,8 sn,
300 bin satır (48 MB) ≈ 1,6 sn. Daha büyük tabloda ölçülmedi.

### `1797180000000` ticket liste index'i

- `tickets(company_id, created_at)` index'ini ekler. Uygulanmasa da uygulama
  çalışır; yalnızca varsayılan liste ve tarih filtresi index'siz kalır.
- Index `CONCURRENTLY` olmadan oluşturulur: süre boyunca `tickets` tablosuna
  yazma bekler, okuma sürer. Süre gerçek veri hacminde ölçülmedi.

## Telemetri

Varsayılan kapalıdır. `OBSERVE_ENABLED=true` ve gerçek `OBSERVE_APP_KEY` /
`OBSERVE_APP_SECRET` ile açılır.

- Gönderilen: HTTP metodu, yol (kayıt UUID'leri dahil), durum kodu, süre,
  provider metot adları, hata mesajı ve yığını (ajanın maskelemesinden geçer),
  Node çalışma zamanı metrikleri, sürüm bilgisi.
- Kapatılan: log iletimi, istek gövdesi ve başlıkları, SQL sorguları, giden HTTP
  istekleri, kaynak kodu parçaları.
- Bu liste paketin seçenekleri ve kaynak kodu okunarak çıkarıldı; ağ trafiği
  izlenerek doğrulanmadı. Hata mesajları beklenmedik veri içerebilir; açmadan
  önce gözden geçirin.
