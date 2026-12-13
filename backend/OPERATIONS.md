# Deskly Backend — İşletim Notları

## Ortam değişkenleri

Tam liste `.env.example` içindedir. Zorunlu olanlar: `DATABASE_URL`, `JWT_SECRET`
(en az 32 karakter), `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
`CLOUDINARY_API_SECRET`. Eksik Cloudinary ayarında uygulama açılmaz; Cloudinary'ye
**erişilememesi** açılışı engellemez.

## Reverse proxy ve rate limit

- `TRUST_PROXY` boşsa `X-Forwarded-For` yok sayılır.
- Proxy arkasında hop sayısı (`1`) veya proxy adresleri (`10.0.0.0/8`) verin.
  Hop sayısı kullanıyorsanız uygulamaya proxy'yi atlayarak erişilememeli; aksi
  halde istemci IP'si sahtelenebilir. `true` kabul edilmez.
- **Rate limit bellek içidir ve tek örnek içindir.** Birden fazla örnekte sınır
  örnek sayısıyla çarpılır; merkezi bir sayaç (ör. Redis) olmadan çok örnekli
  üretim kurulumu uygun değildir.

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
  gidebilir.
- Gönderimden hemen önce pasif şirket (tüm türler) ve engelli adres (yalnızca
  ticket doğrulaması) kontrol edilir; iptal edilen kayıt `FAILED` olur ve şirket
  yeniden etkinleşse de gönderilmez.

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
