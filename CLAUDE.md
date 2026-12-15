## Token ve Kaynak Tasarrufu

- Gereksiz uzun açıklamalar yapma; kısa, açık ve doğrudan yanıt ver.
- Kullanıcı istemedikçe araştırma yapma veya web araması gerçekleştirme.
- Görevle ilgisi olmayan dosyaları inceleme.
- Tüm projeyi tekrar tekrar tarama; mevcut bağlamdan yararlan.
- Gereksiz subagent çağırma. Yalnızca gerçekten ihtiyaç varsa kullan.
- Aynı bilgiyi farklı şekillerde tekrar etme.
- Büyük görevleri gereksiz yere genişletme; yalnızca istenen kapsamda kal.
- Kullanıcı istemedikçe kod üretme, dosya değiştirme veya terminal komutu çalıştırma.
- Bir işlem için yeterli bilgi varsa tekrar tekrar doğrulama yapma.
- Belirsizlik önemliyse tahmin yürütmek yerine kısa bir soru sor.
- Yanıtlarında önce sonucu, ardından gerekiyorsa kısa gerekçesini ver.

**Öncelik:** Gereken işi mümkün olan en az token, araç çağrısı ve işlemle tamamla. Kaliteden ve doğruluktan ödün verme.
## Kimlik sistemi yol haritası

Aşama aşama ilerlenir: yalnızca istenen aşama uygulanır, bitince rapor verilip onay beklenir. İstenmedikçe commit, deploy veya production veritabanı işlemi yapılmaz.

### Kararlar (yeniden tartışılmaz)
- Global `accounts` tablosu, e-posta sistem genelinde benzersiz. `users` ve `customers` şirket üyeliği olarak kalır; ID'ler, composite FK'ler ve tenant izolasyonu değişmez.
- Merkezi e-posta/parola girişi, doğrulama zorunlu, parola sıfırlama; girişte portal adresi istenmez; tek üyelikte otomatik, çokta şirket seçimi.
- E-posta sahipliği doğrulanmadan ve kişi onaylamadan kayıtlar bağlanmaz veya birleştirilmez; onay ekranı fazladan şirket verisi göstermez.
- Access token 15 dk, refresh token HttpOnly çerez + sunucu oturumu + rotation. Süreler (boşta/mutlak gün): personel 7/30, müşteri 30/90, misafir 7/30.
- Misafirler `accounts` dışındadır; bildirimlerine yeni access token konmaz (mevcut oturum, yoksa bağlantı isteme).
- Global e-posta değişikliğinde şirketin engel kaydı yeni adrese taşınmaz; çakışmalar açıkça yönetilir.
- Founder başkasının global e-postasını doğrulamasız değiştiremez.

### Aşamalar
| Aşama | Amaç | Bağımlılık | Durum |
|---|---|---|---|
| A0 | Bildirim bağlantıları, CSP | - | Tamamlandı |
| A1 | Sunucu oturumu, refresh, rotation, logout | - | Tamamlandı (2026-12-15) |
| A2 | `accounts`, e-posta doğrulama, parola, sıfırlama; hesap hiçbir şirket verisine erişim vermez | A1 | Tamamlandı, onaylandı (2026-12-15) |
| A3 | Doğrulanmış hesapla şirket kaydı (`users.account_id`); doğrulanmadan şirket açılamaz | A2 | Tamamlandı, Docker + tarayıcıda doğrulandı, onaylandı (2026-12-15) |
| A4 | Üyelik onayı (`customers.account_id`), merkezi giriş, şirket seçimi, müşteri üyeliği iptali (yalnızca o şirket), hesap e-postası değiştirme | A3 | Tamamlandı, Docker + tarayıcıda doğrulandı, onaylandı (2026-12-15) |
| A5 | Bildirimden girişten sonra aynı ticket'a dönüş | A4 | Tamamlandı, Docker + tarayıcıda doğrulandı, onaylandı (2026-12-15) |
| A6 | Personel/müşteri magic link girişini kaldırma, `sid` zorunlu; misafir bağlantıları kalır | A5 | Uygulandı, Docker + tarayıcıda doğrulandı; onay bekliyor (2026-12-15) |

### Bilinen eksikler
- `auth_sessions.user_id`/`customer_id` sütunları ve `STAFF`/`CUSTOMER` özne türleri artık yazılmaz, şemada duruyor.
- Personel pasifleştirilip yeniden etkinleştirilirse açık hesap oturumu üyeliğe tekrar erişir.
- Yeni çalışana veya müşteriye hesap daveti gönderilmez; kişi hesabını kendisi açıp üyeliği onaylar.
- Refresh yanıtı kaybolup 10 sn sonra tekrar denenirse oturum düşer; bu süre içinde çalınmış eski token bir access token alabilir.
- Rate limit bellek içi (tek backend örneği).
- Hesap girişi adres başına 15 dk'da 10 denemeyle sınırlı: başkası bu hakkı tüketip kişiyi geçici olarak kilitleyebilir.
- Hesap silme/pasifleştirme ucu ve oturum açıkken parola değiştirme yok; sızmış parola listesi denetimi yok.
- Onay ekranında reddedilen üyelik arayüzden geri alınamaz; şirket adresi değiştirirse yeniden sorulur.
- Hesap e-postası değişince eski adrese uyarı gönderilmez.
- Hesaptan açılan panelden çıkış, o tarayıcıdaki hesap oturumunu ve diğer paneli de kapatır. Tarayıcı başına aynı anda tek personel ve tek müşteri bağlamı vardır (sekmeler paylaşır).
- Hesabı olmayan mevcut kullanıcılar hesap açıp üyeliklerini onaylamadan panele giremez.
- HTTPS yalnızca kendinden imzalı sertifikalı TLS proxy ile, veritabanı yükseltmesi yalnızca sentetik veriyle doğrulandı. Gerçek sertifika, gerçek Resend teslimi ve production verisi denenmedi; Safari/Firefox denenmedi.
- Kapatılan müşteri üyeliği misafir erişim bağlantılarını etkilemez (mevcut davranış).
- Bildirim hedefi tarayıcıda 1 saat saklanır; süre dolarsa giriş sonrası şirket seçimine düşülür. Bu süre içinde hedefin üyeliğine sahip hesapla şirket seçimi açılırsa talep doğrudan açılır.
- Aynı şirkette başka kişinin açık panel oturumu varsa bağlantı "Talep bulunamadı" gösterir; hesap değiştirme önerisi yalnızca o şirkette üyelik yoksa çıkar.
