# Deskly – Product Overview

## 1. Ürün Tanımı

Deskly, şirketlerin müşterilerinden gelen destek taleplerini yönetebildiği, talepleri inceleyebildiği ve müşterilerine geri dönüş yapabildiği bir müşteri destek platformudur.

Platform, farklı sektörlerde faaliyet gösteren şirketlerin kendi müşteri destek süreçlerini tek bir sistem üzerinden yürütmesini sağlar.

Şirketler Deskly'ye kayıt olarak kendi destek sistemlerini oluşturabilir, müşterilerinden gelen talepleri yönetebilir ve destek süreçlerini takip edebilir.

## 2. Ürünün Amacı

Deskly'nin temel amacı, şirketler ile müşterileri arasındaki destek süreçlerini merkezi, düzenli ve yönetilebilir hale getirmektir.

Şirketlerin müşteri taleplerini farklı iletişim kanallarında takip etmek yerine tek bir platform üzerinden yönetebilmesini sağlamak hedeflenmektedir.

## 3. Hedef Kullanıcılar

### 3.1 Şirketler

Deskly'yi kullanarak müşterilerine destek hizmeti sunmak isteyen işletmeler.

Şirketler:

- Platforma kayıt olabilir.
- Kendi destek sistemlerini oluşturabilir.
- Müşteri erişim modelini belirleyebilir.
- Destek kategorilerini yönetebilir.
- Müşterilerden gelen talepleri inceleyebilir.
- Taleplere yanıt verebilir.
- Destek süreçlerini takip edebilir.
- Gerekli durumlarda müşterileri destek sisteminden kısıtlayabilir.

### 3.2 Müşteriler

Deskly üzerinden şirketlere destek talebi iletmek isteyen kişiler.

Müşteriler:

- Şirketlerin destek sistemlerine erişebilir.
- Erişim modeline bağlı olarak destek talebi oluşturabilir.
- Oluşturdukları talepleri takip edebilir.
- Şirketlerle talepler üzerinden iletişim kurabilir.

### 3.3 Platform Yönetimi — Sonraki Sürüm (Future Scope)

> MVP dışıdır.

Deskly'nin genel işleyişini yöneten platform yöneticileri.

Platform yönetimi:

- Şirketleri ve platform kullanıcılarını yönetebilir.
- Müşteri kısıtlama itirazlarını inceleyebilir.
- İtiraz süreçleri sonucunda gerekli değerlendirmeleri yapabilir.

## 4. Şirket Müşteri Erişim Modelleri

MVP iki erişim modelini destekler: Restricted ve Open. Şirketler kayıt sırasında birini seçmek zorundadır.

> Not: mevcut API kayıt sırasında model seçimi almaz; yeni şirket Restricted başlar ve Founder modeli sonradan değiştirir.

### 4.1 Restricted

Yalnızca şirket tarafından oluşturulan veya davet edilen müşteriler destek talebi oluşturabilir. Çalışanlar müşteri oluşturabilir.

### 4.2 Open

Herkes şirketin destek portalı üzerinden e-posta adresiyle ticket talebi oluşturabilir. E-postaya gönderilen onay etkinleştirilince ticket açılır; Deskly üyeliği zorunlu değildir.

### 4.3 Site Account — Sonraki Sürüm (Future Scope)

> MVP'de desteklenmez ve etkinleştirilmemelidir. Aşağıdaki tanım sonraki sürüm içindir.

Deskly hesabına sahip kullanıcılar, hesaplarıyla giriş yaparak destek talebi oluşturabilir.

## 5. Temel Ürün Özellikleri

- Şirket kayıt ve yönetimi
- Müşteri erişim modeli yönetimi
- Müşteri yönetimi
- Destek kategorisi yönetimi
- Destek talebi oluşturma ve yönetme
- Ticket durum takibi
- Ticket üzerinden mesajlaşma
- Otomatik ticket sonlandırma
- E-posta bildirimleri
- Müşteri kısıtlama yönetimi

## 6. Ürün İlkeleri

- Her şirket kendi destek süreçlerini bağımsız olarak yönetir.
- Şirketler yalnızca kendi müşterilerine ve destek taleplerine erişebilir.
- Müşteriler farklı şirketlerle birbirinden bağımsız destek süreçleri yürütebilir.
- Şirketlerin müşteri erişim modelleri birbirinden bağımsızdır.
- Müşteri kısıtlamaları şirket bazında uygulanır.
- Deskly, şirketler ile müşteriler arasındaki destek süreçlerini yönetmek için bir platform sağlar; şirketin sunduğu hizmetin gerçekten yerine getirilmesini garanti etmez.

## 7. Ürün Kapsamı

Deskly, farklı sektörlerdeki şirketlerin kendi müşteri destek süreçlerini yönetebileceği çok kiracılı (Multi-Tenant) bir SaaS platformu olarak geliştirilecektir.

İlk sürümün kapsamı; şirketlerin kayıt olabilmesi, destek sistemlerini yapılandırabilmesi, müşterilerinden ticket alabilmesi ve bu ticket'ları yönetebilmesi üzerine kuruludur.

Ürün geliştikçe yeni destek yönetimi özellikleri ve yönetim araçları eklenebilecektir.

## 8. Sonraki Sürüm (Future Scope)

- Site Account erişim modeli
- Uygulama içi bildirimler
- Müşteri kısıtlama itirazları ve kısıtlama gerekçesi
- Platform yönetimi: şirket ve kullanıcı yönetimi, istatistikler, şirketler adına ticket oluşturma, 24 saat yanıt uyarısı
- Çalışanın mesaj düzenlemesi ve silmesi
- Kategori silinirken yedek kategoriye taşıma
