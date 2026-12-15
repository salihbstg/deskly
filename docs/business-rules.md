# Deskly – Business Rules

## 1. Ticket Oluşturma ve Aktif Ticket Kısıtlaması

- Bir müşteri, aynı şirketle ilişkili aktif bir ticket'a sahipken aynı şirkete yeni bir ticket oluşturamaz.
- Bu kısıtlama şirket bazında uygulanır.
- Bir müşteri, A şirketinde aktif ticket sahibi olsa bile B şirketine yeni bir ticket oluşturabilir.
- Müşterinin farklı şirketlerde eş zamanlı aktif ticket sahibi olmasında herhangi bir kısıtlama yoktur.
- Her ticket yalnızca bir şirkete ve bir müşteriye bağlıdır.
- Ticket oluşturulurken ilgili şirketin aktif kategorilerinden biri seçilmelidir.
- Yeni oluşturulan ticket varsayılan olarak `OPEN` durumunda başlar. Open erişim modelinde ticket, e-posta ile gönderilen onay bağlantısı etkinleştirildikten sonra açılır.

## 2. Ticket Durumları ve Yaşam Döngüsü

Sistemde dört temel ticket durumu bulunur:

| Status | Açıklama |
|---|---|
| OPEN | Ticket oluşturuldu. Henüz işleme alınmadı. |
| IN_PROGRESS | Şirket ticket üzerinde çalışıyor. |
| RESOLVED | Şirket tarafından çözüme ulaştırıldığı bildirildi. |
| CLOSED | Ticket tamamen kapatıldı. |

### 2.1 Durum Geçişleri

- Yeni oluşturulan ticket `OPEN` durumunda başlar.
- Şirket çalışanı `OPEN` durumundaki ticket'ı `IN_PROGRESS` durumuna geçirebilir.
- Şirket çalışanı `IN_PROGRESS` durumundaki ticket'ı `RESOLVED` durumuna geçirebilir.
- Şirketin ticket'ı `RESOLVED` olarak işaretlemesi, hizmetin gerçekten yerine getirildiğinin Deskly tarafından doğrulandığı anlamına gelmez.
- Deskly, şirketin sunduğu hizmetin gerçekleştirilip gerçekleştirilmediğinden sorumlu değildir.

### 2.2 RESOLVED Durumu

- Müşteri (Customer veya Guest) `RESOLVED` ticket'ı manuel olarak kapatamaz. Sürece devam etmek isterse ticket'a mesaj gönderir.
- Customer veya Guest mesajı ticket'ı aynı işlemde `OPEN` durumuna döndürür; çözülme ve otomatik kapanma zamanları temizlenir.
- Employee mesajı `RESOLVED` durumunu ve otomatik kapanma zamanını değiştirmez.
- Employee, `OPEN` ve `IN_PROGRESS` ticket'larını doğrudan `CLOSED` yapabilir; `RESOLVED` ticket'ı manuel olarak kapatamaz. `RESOLVED` ticket yalnızca otomatik kapanma süresi dolduğunda sistem tarafından (`SYSTEM` aktörüyle) kapatılır (bkz. 3.1).

### 2.3 CLOSED Durumu

- `CLOSED` durumundaki ticket tamamlanmış kabul edilir.
- `RESOLVED` ticket, şirketin otomatik kapanma süresi dolduğunda sistem tarafından `CLOSED` durumuna geçirilir (bkz. 3.1).
- `CLOSED` ticket yeniden açılamaz ve veritabanından silinmez. Employee ve müşteri geçmiş ticket'ları görüntüleyebilir.
- Kapatılan ticket üzerinden yeni mesaj gönderilemez.
- Kapatılan ticket üzerinden yeni bir işlem gerçekleştirilemez.

## 3. Otomatik Ticket Sonlandırma ve Yanıt Süreleri

### 3.1 Müşteri Yanıt Süresi

- Ticket `RESOLVED` durumuna geçtiğinde otomatik kapanma süresi başlar. Süre şirket ayarıdır (`autoCloseHours`): varsayılan 24 saat, en az 1, en fazla 168 saat (7 gün). Ayarı Founder değiştirir.
- Ayar değişikliği yalnızca bundan sonra `RESOLVED` olacak ticket'lara uygulanır; daha önce çözülmüş ticket'ların kapanma zamanı değişmez.
- Süre dolduğunda ticket sistem tarafından `CLOSED` yapılır, durum geçmişine sistem kaydı yazılır ve müşteriye durum değişikliği e-postası gönderilir. Çözülme zamanı korunur.
- Yalnızca aktif şirketlerin ticket'ları otomatik kapatılır.
- Kontrol dakikada bir yapılır ve kapanma genellikle süre dolduktan sonraki ilk kontrolde gerçekleşir. Şirkette o anda başka bir işlem sürüyorsa, çok sayıda ticket'ın süresi aynı anda dolduysa veya sistem kesintisi yaşandıysa kapanma birkaç kontrol daha gecikebilir. Bu arada Customer veya Guest mesaj gönderirse ticket kapanmaz, `OPEN` durumuna döner. Kapanma tamamlandıktan sonra gönderilen mesaj reddedilir.

### 3.2 Şirket Yanıt Süresi

- 24 saat yanıt uyarısı ve ortalama yanıt süresi MVP dışıdır (bkz. 12. Sonraki Sürüm (Future Scope)).
- Yeni ticket için çalışanlara duyuru e-postası gönderilmez. Atanmış çalışana atama ve müşteri mesajı bildirimleri gönderilir (bkz. 8.3).

## 4. Şirket Bazlı Ticket Yönetimi

- Her ticket yalnızca bir şirkete bağlıdır.
- Ticket oluşturulurken ilgili şirket belirlenir.
- Bir müşterinin farklı şirketlerle açtığı ticket'lar birbirinden bağımsız yönetilir.
- Bir şirket yalnızca kendi bünyesindeki ticket'ları görüntüleyebilir ve yönetebilir.
- Şirketler başka şirketlerin müşterilerine ve ticket kayıtlarına erişemez.

### 4.1 Ticket Listeleme ve Arama

- Founder ve Employee, şirketlerinin tüm ticket'larını listeler. Founder'ın erişimi salt okunurdur.
- Customer yalnızca hesabına bağlı ticket'ları listeler (`CLOSED` dahil); atanan çalışan bilgisi gösterilmez. Hesap oluşmadan önce açılmış, hesaba bağlanmamış ticket'lar listede yer almaz. Engellenen müşteri listelemeye devam edebilir.
- Guest için listeleme yoktur; yalnızca erişim bağlantısındaki ticket'ı görüntüler.
- Founder ve Employee listesinde filtreler birlikte uygulanır: ticket ID (tam eşleşme), müşteri e-postası (kısmi; ticket açılışındaki ve müşterinin güncel adresi), konu (kısmi), durum, kategori, atanan çalışan veya atanmamış, oluşturulma tarihi aralığı.
- E-posta ve konu araması büyük/küçük harf duyarsızdır. Konu aramasında Türkçe harf kuralları geçerlidir: `I` ile `ı`, `İ` ile `i` eşleşir; `I` ile `i`, `İ` ile `ı` eşleşmez (bu nedenle büyük `I` içeren "WIFI" gibi bir konu "wifi" aramasıyla bulunmaz). E-posta araması dil bağımsızdır (`I` ile `i` eşleşir). Mesaj içeriğinde arama yapılmaz.
- Tarih aralığı saat dilimi içeren ISO-8601 değerleriyle verilir; başlangıç dahil, bitiş hariçtir.
- Liste en yeni ticket'tan başlar; `CLOSED` ticket'lar da listede yer alır.

## 5. Ticket Assignment (Ticket Atama)

### 5.1 Otomatik Atama

- Yeni oluşturulan ticket'lar şirket çalışanlarına otomatik olarak atanır.
- Otomatik atama Round-Robin algoritmasıyla gerçekleştirilir.
- Her şirket için bağımsız bir atama index'i tutulur.
- Her yeni ticket oluşturulduğunda index bir sonraki çalışana ilerler.
- Atama işlemi çalışanların mevcut ticket sayılarını dikkate almaz.
- Ticket sayısı fazla veya az olan çalışanlar atama sırasını etkilemez.
- Founder otomatik atama havuzuna dahil edilmez.
- Atama sırasında teknik sorun yaşanırsa çalışanlar ticket'ları kendi aralarında manuel olarak devredebilir. Aynı şirkette atamayı etkileyen eş zamanlı işlemler (ticket açma, manuel devir ve çalışan ekleme, pasifleştirme, aktifleştirme veya rol değişikliği) şirket kilidiyle sıraya girer. Aynı ticket için eş zamanlı devir istekleri de sırayla işlenir ve son işlenen geçerli olur; "ticket bu sırada başkasına devredildi" uyarısı verilmez. Atanan çalışanı değiştiren her devir atama geçmişine yazılır. İstekteki çalışan o anda ticket'a zaten atanmışsa işlem değişiklik, atama geçmişi kaydı ve bildirim üretmez.
- Çalışan ayrıldığında ticket'ları kalan çalışanlara index yöntemiyle dağıtılır ve ardından çalışan hesabı kapatılır. Atanabilecek çalışan yoksa ticket'lar atanmamış olarak bekler.
- Şirket aktif olduğu sürece aktif Employee olmasa da ticket oluşturulabilir; bu ticket'lar atanmamış olarak bekler.
- Aktif bir Employee kullanılabilir olduğunda (eklenme, yeniden aktifleştirme veya Founder'dan Employee'ye geçiş) `CLOSED` olmayan bekleyen ticket'lar `createdAt` sırasıyla atanır. İlk aktif Employee bekleyenlerin tamamını alır.
- Sonradan eklenen Employee'ler daha önce atanmış ticket'ların dağılımını değiştirmez.

### 5.2 Manuel Ticket Devri

- Aynı şirketteki aktif herhangi bir Employee, şirketin herhangi bir ticket'ını başka bir aktif Employee'ye atayabilir veya üzerine alabilir.
- Bu işlem için ticket'ın mevcut atanan çalışanı olma şartı yoktur.
- Founder, Customer ve Guest manuel atama yapamaz.
- Hedef çalışan aynı şirkette aktif Employee olmalıdır.
- `CLOSED` ticket'a atama yapılamaz.
- Aynı çalışan zaten atanmışsa değişiklik, atama geçmişi kaydı ve bildirim oluşmaz.
- Manuel devir işlemi otomatik atama index'ini değiştirmez.

### 5.3 Atama Geçmişi

- Otomatik ve manuel atama işlemleri kayıt altında tutulur.
- Atama işlemini gerçekleştiren kişinin bilgisi saklanır.
- Önceki ve yeni atanan çalışanın bilgileri saklanır.
- Atama tarihi kayıt altında tutulur.
- Founder şirketine ait ticket'ların atama geçmişini görüntüleyebilir.

## 6. Ticket Conversation (Mesajlaşma)

### 6.1 Mesajlaşma

- Müşteri ve şirket çalışanları ticket üzerinden mesajlaşabilir.
- Mesajlaşma gerçek zamanlı (real-time) çalışmaz.
- Kullanıcılar ticket detay sayfasından mesajları kontrol edebilir.
- Mesajlar kronolojik sırayla görüntülenir.
- Çalışanların adları müşterilere gösterilmez; yanıt gönderen, şirket adı ve `Agent` ifadesiyle gösterilir (ör. `Destroy Agent`).
- Her mesajın göndericisi ve gönderim tarihi kayıt altında tutulur.
- Mesaj gönderimi, gönderen ve ticket başına sınırlıdır:

| Gönderen | Dakikada | Saatte |
| --- | ---: | ---: |
| Customer | 10 | 60 |
| Guest | 10 | 60 |
| Employee | 20 | 200 |

- Customer ve Guest hakları ayrı sayılır. Aynı ticket'ın tüm Guest oturumları ortak hakkı kullanır.
- Sınır aşıldığında mesaj kaydedilmez, ek yüklenmez ve bildirim üretilmez; istemciye ne kadar beklemesi gerektiği bildirilir.

### 6.2 Mesaj Düzenleme ve Silme

- Müşteriler gönderdikleri mesajları düzenleyemez veya silemez.
- Şirket çalışanları gönderdikleri mesajları düzenleyemez veya silemez.
- Şirket çalışanlarının müşterilere yönelik iletişiminde kurumsal dil kullanması beklenir.

### 6.3 Kapalı Ticket Mesajlaşması

- `CLOSED` durumundaki ticket üzerinden yeni mesaj gönderilemez.
- Müşteri ve şirket çalışanları kapatılmış ticket üzerinden mesajlaşamaz.

## 7. Attachment Management (Dosya Yönetimi)

- Müşteriler ve şirket çalışanları mesajlarına dosya ve görsel ekleyebilir.
- Desteklenen türler: PNG, JPEG, PDF ve UTF-8 TXT. Diğer formatlar kabul edilmez.
- Tek dosya en fazla 10 MB (10.000.000 bayt) olabilir.
- Bir ticket'ta, tüm mesajlar birlikte, en fazla 3 dosya bulunabilir.
- Bir ticket'taki eklerin toplam boyutu en fazla 20 MiB (20.971.520 bayt) olabilir.
- Yüklenen dosyaların türü ve boyutu kontrol edilir.
- Dosyalar harici depolama servisinde tutulur ve erişim bağlantısı kaydedilir. Dosya yaşam döngüsü harici servisin koşullarına bağlıdır.
- Açık ticket'a ait veriler ve dosya bağlantıları ticket açık kaldığı sürece saklanır. Performans açısından sorun yaratmadığı sürece dosya bağlantıları korunabilir.
- Dosya bağlantısı bozuk veya erişilemez durumdaysa dosyanın silindiği kullanıcıya belirtilebilir.
- Dosya erişimi yetkilendirme kurallarına tabidir.
- Farklı şirketlerin dosyalarına yetkisiz erişim engellenir.
- Her dosya ilgili mesajla ilişkilendirilir.
- Dosya adı, boyutu, formatı ve yüklenme tarihi kayıt altında tutulur.

## 8. Notification Management (Bildirim Yönetimi)

### 8.1 Müşteri Bildirimleri

Müşterilere aşağıdaki durumlarda bildirim gönderilir:

- Şirket çalışanı ticket'a yeni yanıt gönderdiğinde.
- Ticket durumunda değişiklik yapıldığında (otomatik kapanma dahil).

### 8.2 Bildirim Kanalları

- Müşterinin kayıtlı e-posta adresine e-posta gönderilir.
- Bildirimler ilgili ticket ile ilişkilendirilir.
- Bildirimlerde ilgili ticket'a erişim bağlantısı bulunur. Bu bağlantı token taşımaz; erişim açılan sayfadaki oturum veya girişle sağlanır:
  - Ticket aktif bir müşteri hesabına bağlıysa müşteri portalındaki ticket sayfasına gider.
  - Aksi halde (misafir) misafir ticket sayfasına gider: tarayıcıda bu ticket'ın misafir oturumu varsa ticket açılır, yoksa şirketin erişim bağlantısı isteme sayfasına yönlendirilir. `CLOSED` ticket için misafir erişimi olmadığından bildirimde bağlantı bulunmaz.
  - Misafirin yeni talebinde bunun yerine tek kullanımlık, 7 gün geçerli erişim bağlantısı gönderilir.
- Müşteri ve çalışan bağlantıları merkezi hesapla çalışır: açık oturum varsa ticket doğrudan açılır; yoksa giriş, gerekiyorsa hesap oluşturma, parola yenileme ve üyelik onayı sonrasında aynı ticket'a dönülür. Hesabın o şirkette üyeliği yoksa farklı hesapla giriş önerilir. Bağlantıdaki kimlikler yetki vermez.

### 8.3 Şirket Çalışanı Bildirimleri

- Yeni ticket için tüm çalışanlara duyuru e-postası gönderilmez; yalnızca ticket'ın atandığı çalışan bilgilendirilir.
- Müşteri (veya misafir) ticket'a mesaj gönderdiğinde atanmış çalışana e-posta bildirimi gönderilir. Ticket atanmamışsa bu e-posta gönderilmez. Çalışanın mesajında bildirim müşteriye gider (bkz. 8.1).
- **Yeni atanan çalışana** "talep atandı" e-postası şu durumlarda gönderilir:
  - Yeni ticket otomatik atandığında.
  - Ticket manuel olarak ona devredildiğinde. Çalışan ticket'ı kendisi üstlenirse e-posta gönderilmez.
  - Atanan çalışan pasifleştirildiği veya Founder yapıldığı için ticket otomatik devredildiğinde.
  - Atanmamış bekleyen ticket ona dağıtıldığında.
- **Eski atanan çalışana** "talep devredildi" e-postası yalnızca manuel devirde (başka bir çalışanın ticket'ı üstlenmesi dahil) ve hâlâ aktif Employee ise gönderilir. Pasifleştirme veya Founder yapılma nedeniyle otomatik devirde gönderilmez.
- Ticket aynı çalışana tekrar atanırsa bildirim üretilmez.
- Atama e-postaları müşteri bilgisi veya ticket içeriği taşımaz.
- Çalışan bildirimleri (atama, devir, müşteri mesajı) ilgili ticket'ın bağlantısını taşır. Bağlantı yalnızca şirket ve ticket kimliğini içerir, token taşımaz; erişim personel oturumuyla sağlanır.
- Müşteri mesajı bildirimi gönderilmeden ticket devredilirse veya çalışan pasifleşirse, eski çalışana gönderilmez. Yeni atanan çalışana bu mesaj için ayrıca e-posta gitmez; yukarıdaki atama bildirimi kuralları geçerlidir.
- Henüz gönderilmemiş ve geçerliliğini yitirmiş atama bildirimleri iptal edilir. Gönderimi başlamış bir e-posta geri alınamaz; teslim sırası garanti edilmez ve nadiren aynı e-posta iki kez ulaşabilir. Güncel atama için Deskly paneli esas alınır.
- Çalışanlar Deskly panelini düzenli olarak kontrol eder.

### 8.4 Bildirim Geçmişi

- Gönderilen bildirimler kayıt altında tutulur.
- Bildirimin türü, alıcısı ve oluşturulma tarihi saklanır.
- E-posta gönderim durumu takip edilir.
- E-posta gönderimi başarısız olursa yeniden gönderim denenir.
- Ticket yanıtı ve durum değişikliklerinde müşteriye e-posta gönderilir. Durum e-postaları; incelemeye alınma, yanıt verilme ve çözülme gibi aşamaları açıklayabilir.

## 9. Customer Restriction & Appeal (Müşteri Kısıtlama ve İtiraz)

### 9.1 Müşteri Kısıtlama

- Şirketler kendi müşterilerini destek sistemine erişim açısından kısıtlayabilir.
- MVP'de kısıtlama için gerekçe istenmez ve saklanmaz (bkz. 12. Sonraki Sürüm (Future Scope)).
- Kısıtlama kararı şirketin sorumluluğundadır.
- Şirket, kötüye kullanım veya sistemin suistimal edilmesi durumunda müşteriyi kısıtlayabilir.
- Kısıtlanan müşteri ilgili şirket üzerinden yeni destek talebi oluşturamaz.
- Kısıtlama yalnızca işlemi gerçekleştiren şirket için geçerlidir.
- Şirket, müşterinin kısıtlamasını kaldırabilir.
- Müşteri kısıtlandığında ilgili şirketteki mevcut ticket'ları otomatik olarak kapatılmaz ve durumları değişmez. Kısıtlı müşteri bu ticket'ları görüntüleyebilir ancak mesaj gönderemez (dolayısıyla `RESOLVED` ticket'ı yeniden açamaz); çalışanlar ticket'ları olağan akışla yönetmeye devam eder ve `RESOLVED` olanlar süresi dolunca otomatik kapanır.
- Bir şirket tarafından kısıtlanan müşteri diğer şirketlerle destek süreçlerine devam edebilir.

### 9.2 İtiraz Mekanizması — Sonraki Sürüm (Future Scope)

> MVP dışıdır; aşağıdaki maddeler uygulanmamıştır.

- Müşteri, kendisine uygulanan kısıtlamaya itiraz edebilir.
- İtirazlar Deskly platform yönetimine iletilir.
- İtirazda kısıtlamaya neden olan ticket incelenir.
- İnceleme yalnızca ilgili şirket ve müşteri arasındaki olay üzerinden gerçekleştirilir.
- İnceleme sonucunda müşteriye e-posta yoluyla geri dönüş yapılır.
- Kural ihlali tespit edilirse kısıtlama kaldırılmaz. İhlal yoksa şirketten kısıtlamayı kaldırması istenir; kısıtlama kararı ve kaldırma işlemi şirket yetkisindedir.
- Kısıtlama ve itiraz geçmişi kayıt altında tutulur.

### 9.3 Müşteri E-posta Değişikliği

- Çalışanın girdiği yeni adres (`PATCH /customers/:id`) doğrulanana kadar `pendingEmail` olarak bekler; giriş, erişim ve bildirimler eski adresle sürer. Aynı bekleyen adresi yeniden göndermek yeni bir bağlantı üretir ve öncekini hemen geçersiz kılar. Mevcut adresi yeniden göndermek isteği iptal eder.
- Doğrulama bağlantısı yeni adrese gönderilir; 24 saat geçerli ve tek kullanımlıktır (`POST /auth/email-change-confirmations`, gövde: `{ "token": "..." }`, yanıt: 204).
- Onayda açık ticket ve bekleyen bildirimler yeni adrese taşınır; eski bağlantılar, müşteri oturumları ve misafir oturumları geçersiz olur. CLOSED ticket geçmişi değişmez.
- Eski adres doğrulanmışsa aynı adresli açık misafir ticket'ı müşteriye bağlanır; doğrulanmamışsa değişiklik reddedilir.
- Adres başka müşteride veya başka bir açık ticket'ta kullanılıyorsa, müşteri ya da adres engelliyse veya birden fazla açık ticket çakışıyorsa 409 döner.

## 10. Category Management (Kategori Yönetimi)

- Her şirket kendi destek kategorilerini oluşturabilir.
- Şirketler kendi kategorilerini düzenleyebilir ve silebilir.
- Kategoriler yalnızca oluşturuldukları şirkete aittir.
- Silme işlemi kategoriyi pasifleştirir.
- Her ticket yalnızca bir kategoriye bağlı olabilir.
- Ticket oluşturulurken kategori seçimi zorunludur.
- Sistem varsayılan kategori oluşturmaz; aktif kategorisi olmayan şirkette ticket oluşturulamaz.
- Pasif kategoriler yeni ticket oluşturma seçeneklerinde gösterilmez ve yeni ticket'larda kullanılamaz.
- Mevcut ticket'lar kategorilerini korur; yedek kategoriye otomatik taşıma yapılmaz.

## 11. Genel İlkeler

- Ticket yönetimi şirket bazında gerçekleştirilir.
- Şirketler yalnızca kendi müşterilerinin destek taleplerini yönetebilir.
- Müşteriler farklı şirketlerle bağımsız destek süreçleri yürütebilir.
- Kişi, doğruladığı e-posta adresi ve parolayla sistem genelinde tek bir hesap açabilir. Hesap tek başına hiçbir şirket verisine erişim vermez; şirket kayıtları yalnızca kişinin onayıyla bağlanır.
- Şirket yalnızca doğrulanmış bir hesapla açılır. Kurucunun e-postası hesabın adresidir ve kurucu kaydı hesaba bağlanır; bağlı personel kaydının e-postası şirket tarafından değiştirilemez.
- Kişi, aynı adresle kayıtlı üyeliklerini tek tek onaylar veya reddeder; onay ekranı yalnızca şirket adını ve üyelik türünü gösterir. Giriş merkezidir ve personel ile müşteri için tek giriş yöntemi e-posta ve paroladır; çalışılacak şirket girişten sonra seçilir. Misafir erişimi hesaptan ayrıdır ve tek kullanımlık e-posta bağlantısıyla sürer.
- Hesap e-postası, yeni adres doğrulanınca bağlı tüm üyeliklerle birlikte değişir; bir şirkette çakışma varsa hiçbiri değişmez. Adresin engelli olduğu şirketteki müşteri üyeliği hesaptan ayrılır, engel yeni adrese taşınmaz.
- Şirket bir müşteri üyeliğini kapatabilir; bu yalnızca o şirketi etkiler. Şirketin bağlı müşterinin adresini değiştirmesi (müşteri doğrulayınca) hesap bağını kaldırır.
- Ticket durum değişiklikleri kayıt altında tutulur.
- Otomatik gerçekleştirilen işlemler sistem tarafından kayıt altına alınır.
- Müşteri kısıtlamaları denetlenebilir olmalıdır.
- Ticket atamaları ve devir işlemleri geçmişe dönük incelenebilir olmalıdır.

## 12. Sonraki Sürüm (Future Scope)

Aşağıdakiler MVP'de yoktur:

- Kısıtlama gerekçesi.
- Kategori yedeğine otomatik taşıma ve varsayılan kategori.
- Mesaj düzenleme ve silme.
- Uygulama içi bildirimler.
- İtiraz mekanizması (9.2) ve platform yönetimi.
- 24 saat yanıt uyarısı (3.2).
- Site Account erişim modeli.
