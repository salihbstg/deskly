# Deskly – Product Requirements

## 1. Company User Management

### 1.1 Founder Management

- Şirket kaydı sırasında bir kurucu hesabı oluşturulur.
- Kurucu hesabı şirketin root hesabıdır.
- Çalışan hesaplarını oluşturabilir ve yönetebilir.
- Şirket ayarlarını yönetebilir.
- Şirketin ticket'larını, mesajlarını, eklerini ve atama geçmişini salt okunur görüntüleyebilir. Mesaj gönderemez, ticket atayamaz veya yeniden atayamaz, durum değiştiremez ve ticket kapatamaz. Employee ticket'ı founder'a devredemez.
- İhtiyaç duyması halinde müşteri yönetimi işlemlerini gerçekleştirebilir.
- Müşteri oluşturabilir, düzenleyebilir ve kısıtlayabilir.

### 1.2 Employee Management

- Çalışan hesapları kurucu tarafından oluşturulur.
- Tüm çalışanlar aynı yetkilere sahiptir.
- Çalışanlar ticket süreçlerini yönetir.
- Şirketin müşteri erişim modeli yalnızca şirket içinde müşteri oluşturulmasına izin veriyorsa müşteri oluşturabilir.
- Ticket'ları kontrol edebilir ve farklı bir çalışana ticket devredebilir.
- Şirketin geçmiş tüm ticket'larını görüntüleyebilir.
- Müşterilere kısıtlama uygulayabilir.
- Müşteri hesaplarının kim tarafından oluşturulduğu kayıt altında tutulur.

## 2. Category Management

### 2.1 Kategori Oluşturma

- Her şirket kendi destek kategorilerini oluşturabilir.
- Kategoriler yalnızca oluşturuldukları şirkete aittir.
- Bir şirket başka bir şirketin kategorilerini görüntüleyemez veya yönetemez.

### 2.2 Kategori Düzenleme

- Şirket, oluşturduğu kategorilerin adını ve bilgilerini düzenleyebilir.
- Kategori değişiklikleri ilgili şirketin destek sisteminde geçerli olur.

### 2.3 Kategori Silme

- Şirket kendi kategorilerini silebilir; silme işlemi kategoriyi pasifleştirir.
- Pasif kategoriler yeni ticket oluşturma seçeneklerinde gösterilmez ve yeni ticket'larda kullanılamaz.
- Mevcut ticket'lar kategorilerini korur; yedek kategoriye otomatik taşıma yapılmaz.

### 2.4 Ticket-Kategori İlişkisi

- Her ticket yalnızca bir kategoriye bağlı olabilir.
- Ticket oluşturulurken kategori seçimi zorunludur.
- Ticket kategorisi ilgili şirketin oluşturduğu kategoriler arasından seçilir.

### 2.5 Kategorisiz Şirket

- Sistem varsayılan kategori oluşturmaz; kategorileri şirket kendisi oluşturur.
- Aktif kategorisi olmayan şirkette ticket oluşturulamaz.

## 3. Ticket Assignment Management

### 3.1 Automatic Ticket Assignment

- Yeni oluşturulan ticket'lar şirket çalışanlarına otomatik olarak atanır.
- Otomatik atama Round-Robin algoritması ile gerçekleştirilir.
- Sistem, şirket çalışanları arasında sıralı bir atama index'i tutar.
- Her yeni ticket oluşturulduğunda index bir sonraki çalışana ilerler.
- Atama işlemi mevcut çalışanların ticket sayılarını dikkate almaz.
- Ticket sayısı az veya fazla olan çalışanlar atama sırasını etkilemez.
- Her şirketin otomatik atama index'i birbirinden bağımsızdır.
- Founder otomatik ticket atama havuzuna dahil edilmez.
- Atama sırasında teknik sorun olursa çalışanlar ticket'ları kendi aralarında devrederek çözebilir. Aynı şirkette atamayı etkileyen eş zamanlı işlemler (ticket açma, manuel devir ve çalışan ekleme, pasifleştirme, aktifleştirme veya rol değişikliği) birbirini bekleyerek sırayla işlenir. Aynı ticket için eş zamanlı devir istekleri de sırayla işlenir ve son işlenen geçerli olur; "ticket bu sırada başkasına devredildi" uyarısı verilmez. Atanan çalışanı değiştiren her devir atama geçmişine yazılır. İstekteki çalışan o anda ticket'a zaten atanmışsa işlem değişiklik, atama geçmişi kaydı ve bildirim üretmez.
- Çalışan ayrıldığında ticket'ları kalan çalışanlara index yöntemiyle dağıtılır, sonra hesabı kapatılır. Atanabilir çalışan yoksa ticket'lar atanmamış olarak bekler.
- Şirket aktif olduğu sürece aktif Employee olmasa da ticket oluşturulabilir; bu ticket'lar atanmamış olarak bekler.
- Aktif bir Employee kullanılabilir olduğunda (eklenme, yeniden aktifleştirme veya Founder'dan Employee'ye geçiş) `CLOSED` olmayan bekleyen ticket'lar `createdAt` sırasıyla atanır. İlk aktif Employee bekleyenlerin tamamını alır.
- Sonradan eklenen Employee'ler daha önce atanmış ticket'ların dağılımını değiştirmez.

### 3.2 Manual Ticket Transfer

- Aynı şirketteki aktif herhangi bir Employee, şirketin herhangi bir ticket'ını başka bir aktif Employee'ye atayabilir veya üzerine alabilir.
- Bu işlem için ticket'ın mevcut atanan çalışanı olma şartı yoktur.
- Founder, Customer ve Guest manuel atama yapamaz.
- Hedef çalışan aynı şirkette aktif Employee olmalıdır.
- `CLOSED` ticket'a atama yapılamaz.
- Aynı çalışan zaten atanmışsa değişiklik, atama geçmişi kaydı ve bildirim oluşmaz.
- Devir işlemi manuel olarak yapılır.
- Devir işlemi; atamayı gerçekleştiren çalışan, önceki çalışan, yeni çalışan ve işlem tarihiyle birlikte kayıt altında tutulur.
- Manuel devir işlemi otomatik atama index'ini değiştirmez.

### 3.3 Assignment History

- Her otomatik ve manuel atama işlemi kayıt altında tutulur.
- Atama geçmişi ilgili ticket üzerinden görüntülenebilir.
- Founder şirketine ait ticket'ların atama geçmişini görüntüleyebilir.

## 4. Employee Notification Management

- Yeni ticket için tüm çalışanlara duyuru e-postası gönderilmez.
- Atama ve devirde ilgili çalışanlara e-posta gönderilir; koşullar 7.3'te tanımlıdır.
- Müşteri (veya misafir) ticket'a mesaj gönderdiğinde atanmış çalışana e-posta bildirimi gönderilir.
- Çalışanlar gün içerisinde Deskly panelini düzenli olarak kontrol eder.
- Ticket takibi çalışanların günlük iş sorumluluklarından biridir.

## 5. Ticket Conversation Management

### 5.1 Mesajlaşma Sistemi

- Müşteri ve şirket çalışanları ticket üzerinden mesajlaşabilir.
- Mesajlaşma sistemi gerçek zamanlı (real-time) çalışmayacaktır.
- Kullanıcılar ticket detay sayfasına girerek yeni mesajları kontrol edebilir.
- Mesajlar ticket geçmişinde kronolojik sırayla görüntülenir.
- Her mesaj ilgili ticket ile ilişkilendirilir.
- Mesajın göndericisi ve gönderim tarihi kayıt altında tutulur.
- Müşteriye çalışan adı gösterilmez; çalışan yanıtı şirket adı ve `Agent` etiketiyle gösterilir.

### 5.2 Mesaj Düzenleme ve Silme

- Gönderilen mesajlar değiştirilemez ve silinemez (Customer, Guest ve Employee).
- Çalışanların müşteriye ilettiği mesajlarda kurumsal iletişim dili kullanması beklenir.

### 5.3 E-posta Bildirimleri

- Şirket çalışanı ticket'a yanıt verdiğinde müşteriye e-posta bildirimi gönderilir.
- Müşteri (veya misafir) ticket'a mesaj gönderdiğinde atanmış çalışana e-posta bildirimi gönderilir.
- E-posta bildirimi müşteriyi yeni yanıt hakkında bilgilendirir.
- Müşteri yeni yanıtı görüntülemek için ilgili ticket'a erişebilir.

### 5.4 Dosya ve Görsel Ekleri

- Müşteriler mesajlarına dosya ve görsel ekleyebilir.
- Şirket çalışanları mesajlarına dosya ve görsel ekleyebilir.
- Eklenen dosyalar ilgili mesajla ilişkilendirilir.
- Dosya ve görseller ticket geçmişinde görüntülenebilir.

### 5.5 Ticket Durumuna Bağlı Mesajlaşma

- `CLOSED` durumundaki ticket'lara yeni mesaj gönderilemez.
- `CLOSED` ticket yeniden açılamaz; geçmişten görüntülenebilir ve veritabanından silinmez.
- Müşteri ve şirket çalışanları kapatılmış ticket üzerinden mesajlaşamaz.
- Mesajlaşma, ticket aktif olduğu sürece devam edebilir.

## 6. Attachment Management

### 6.1 Dosya Ekleme

- Müşteriler ve şirket çalışanları ticket mesajlarına dosya ekleyebilir.
- Desteklenen türler: PNG, JPEG, PDF ve UTF-8 TXT. Diğer formatlar kabul edilmez.
- Tek dosya en fazla 10 MB (10.000.000 bayt) olabilir.
- Bir ticket'ta, tüm mesajlar birlikte, en fazla 3 dosya bulunabilir.
- Bir ticket'taki eklerin toplam boyutu en fazla 20 MiB (20.971.520 bayt) olabilir.

### 6.2 Dosya Güvenliği

- Yüklenen dosyaların türü ve boyutu kontrol edilmelidir.
- Dosya erişimi yetkilendirme kurallarına tabi olmalıdır.
- Farklı şirketlerin dosyalarına yetkisiz erişim engellenmelidir.
- Dosyalar harici depolama servisinde saklanır; yaşam döngüleri servisin koşullarına bağlıdır.
- Açık ticket'ın verileri ve dosya bağlantıları ticket açık kaldığı sürece saklanır. Performans sorunu yaratmadığı sürece dosya bağlantısı korunabilir.
- Dosya bağlantısı bozuk veya erişilemezse dosyanın silindiği belirtilebilir.

### 6.3 Dosya İlişkileri

- Her dosya ilgili mesajla ilişkilendirilmelidir.
- Dosya adı, boyutu, formatı ve yüklenme tarihi kayıt altında tutulmalıdır.
- Dosyalar mesaj geçmişinde görüntülenebilmelidir.

## 7. Notification Management

### 7.1 Müşteri Bildirimleri

Müşterilere aşağıdaki olaylarda bildirim gönderilir:

- Ticket'a şirket çalışanı tarafından yeni yanıt gönderildiğinde.
- Ticket durumunda değişiklik yapıldığında (otomatik kapanma dahil).

### 7.2 Bildirim Kanalları

- Müşterinin kayıtlı e-posta adresine e-posta gönderilir.
- Bildirimler ilgili ticket ile ilişkilendirilir.
- Bildirim içerisinde ilgili ticket'a erişim bağlantısı bulunur.

### 7.3 Şirket Çalışanı Bildirimleri

- Yeni ticket için tüm çalışanlara duyuru e-postası gönderilmez; yalnızca atanan çalışan bilgilendirilir.
- Yeni atanan çalışana "talep atandı" e-postası gönderilir: yeni ticket'ın otomatik ataması, manuel devir, pasifleştirme veya Founder yapılma nedeniyle otomatik devir ve bekleyen ticket dağıtımı. Kendi üstlenen çalışana gönderilmez.
- Eski atanan çalışana "talep devredildi" e-postası yalnızca manuel devirde ve hâlâ aktif Employee ise gönderilir.
- Müşteri (veya misafir) ticket'a mesaj gönderdiğinde atanmış çalışana e-posta bildirimi gönderilir; ticket atanmamışsa gönderilmez.
- Aynı çalışana tekrar atama bildirim üretmez.
- Atama e-postaları müşteri bilgisi veya ticket içeriği taşımaz.
- Müşteri mesajı bildirimi gönderilmeden ticket devredilirse veya çalışan pasifleşirse eski çalışana gönderilmez; yeni atanana bu mesaj için ayrıca e-posta gitmez.
- Gönderilmemiş geçersiz atama bildirimleri iptal edilir; gönderimi başlamış e-posta geri alınamaz ve teslim sırası garanti edilmez.
- Çalışanlar destek panelini düzenli olarak kontrol eder.

### 7.4 Bildirim Geçmişi

- Gönderilen bildirimler kayıt altında tutulmalıdır.
- Bildirimin türü, alıcısı ve oluşturulma tarihi saklanmalıdır.
- E-posta gönderim durumu takip edilebilmelidir.
- E-posta gönderimi başarısız olursa yeniden deneme yapılmalıdır.
- Ticket yanıtı ve durum değişikliklerinde müşteriye e-posta gönderilmelidir. E-postalar incelemeye alınma, yanıt verilme veya çözülme gibi durumları açıklayabilir.

## 8. Ticket Yaşam Döngüsü ve Yanıt Takibi

- Open erişim modelinde müşteri e-posta adresiyle ticket talebi oluşturur; e-postadaki onay etkinleştirildiğinde ticket açılır.
- Customer veya Guest `RESOLVED` ticket'ı manuel olarak kapatamaz. Ticket'a mesaj gönderirse ticket aynı işlemde `OPEN` durumuna döner ve otomatik kapanma iptal edilir. Employee mesajı durumu ve kapanma zamanını değiştirmez.
- Employee, `OPEN` ve `IN_PROGRESS` ticket'larını doğrudan `CLOSED` yapabilir; `RESOLVED` ticket'ı manuel olarak kapatamaz. `RESOLVED` ticket yalnızca otomatik kapanma süresi dolduğunda sistem tarafından (`SYSTEM` aktörüyle) kapatılır.
- `RESOLVED` ticket, şirketin otomatik kapanma süresi dolunca sistem tarafından `CLOSED` yapılır ve müşteriye durum e-postası gider. Süre şirket ayarıdır (`autoCloseHours`; varsayılan 24, en az 1, en fazla 168 saat) ve Founder tarafından değiştirilir; değişiklik yalnızca sonraki çözümlere uygulanır. Yalnızca aktif şirketlerin ticket'ları kapatılır. Kapanma dakikalık kontrollerle yapılır; yoğunluk, kilit nedeniyle erteleme veya kesinti sonrasında birkaç kontrol gecikebilir. Bu sırada gelen Customer veya Guest mesajı ticket'ı yeniden açar.
- `CLOSED` ticket hiçbir koşulda yeniden açılmaz ve veritabanından silinmez. Employee ve müşteri geçmiş ticket'ları görüntüleyebilir.
- Müşteri kısıtlandığında ilgili şirketteki mevcut ticket'ları otomatik olarak kapatılmaz ve durumları değişmez. Kısıtlı müşteri bu ticket'ları görüntüleyebilir ancak mesaj gönderemez (dolayısıyla `RESOLVED` ticket'ı yeniden açamaz); çalışanlar ticket'ları olağan akışla yönetmeye devam eder ve `RESOLVED` olanlar süresi dolunca otomatik kapanır.

## 9. Platform Yönetimi — Sonraki Sürüm (Future Scope)

> MVP dışıdır; aşağıdaki maddeler uygulanmamıştır.

- Şirket istatistiklerini görüntüleyebilir.
- Şirketleri aktif veya deaktif yapabilir.
- Herhangi bir şirket adına, platform yöneticisi kimliğiyle ticket oluşturabilir.

## 10. Ticket Listeleme ve Arama

- Founder ve Employee, şirketlerinin tüm ticket'larını listeler. Founder'ın erişimi salt okunurdur.
- Customer yalnızca hesabına bağlı ticket'ları listeler (`CLOSED` dahil); atanan çalışan bilgisi gösterilmez. Hesap oluşmadan önce açılmış, hesaba bağlanmamış ticket'lar listede yer almaz. Engellenen müşteri listelemeye devam edebilir.
- Guest için listeleme yoktur; yalnızca erişim bağlantısındaki ticket'ı görüntüler.
- Founder ve Employee listesinde filtreler birlikte uygulanır: ticket ID (tam eşleşme), müşteri e-postası (kısmi; ticket açılışındaki ve müşterinin güncel adresi), konu (kısmi), durum, kategori, atanan çalışan veya atanmamış, oluşturulma tarihi aralığı.
- E-posta ve konu araması büyük/küçük harf duyarsızdır. Konu aramasında Türkçe harf kuralları geçerlidir: `I` ile `ı`, `İ` ile `i` eşleşir; `I` ile `i`, `İ` ile `ı` eşleşmez (bu nedenle büyük `I` içeren "WIFI" gibi bir konu "wifi" aramasıyla bulunmaz). E-posta araması dil bağımsızdır (`I` ile `i` eşleşir). Mesaj içeriğinde arama yapılmaz.
- Tarih aralığı saat dilimi içeren ISO-8601 değerleriyle verilir; başlangıç dahil, bitiş hariçtir.
- Liste en yeni ticket'tan başlar; `CLOSED` ticket'lar da listede yer alır.

## 11. Sonraki Sürüm (Future Scope)

Aşağıdakiler MVP'de yoktur:

- Engellenen e-posta için zorunlu gerekçe ve gerekçenin saklanması.
- Kategori silinirken ticket'ların yedek kategoriye taşınması.
- Çalışanın mesaj düzenlemesi ve silmesi, mesaj değişiklik kaydı.
- Uygulama içi bildirimler.
- Kısıtlama itirazları.
- Platform yönetimi (9. bölüm) ve Founder'ın platformla doğrudan iletişimi.
- Şirket 24 saat içinde yanıt vermediğinde platform uyarısı ve ortalama yanıt süresi.
- Site Account erişim modeli.
