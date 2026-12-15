# API hata sözleşmesi

Tüm hata yanıtları aynı biçimdedir. Başarılı yanıtlar değişmez.

```ts
interface ErrorResponse {
  success: false;
  statusCode: number;
  code: ErrorCode; // src/common/errors/error-code.ts
  message: string; // kullanıcıya gösterilebilir
  details?: { field: string; message: string }[]; // yalnızca doğrulama
  timestamp: string; // ISO 8601
  path: string; // sorgu dizesi olmadan
  requestId: string; // X-Request-Id başlığıyla aynı
}
```

```json
{
  "success": false,
  "statusCode": 400,
  "code": "VALIDATION_ERROR",
  "message": "Gönderilen bilgiler geçersiz.",
  "details": [
    {
      "field": "founder.fullName",
      "message": "Geçerli bir kurucu e-postası giriniz."
    }
  ],
  "timestamp": "2026-12-13T10:00:00.000Z",
  "path": "/companies",
  "requestId": "3f0c2a1e-8b7d-4c1a-9a57-2f4f3f0d9b11"
}
```

## Kurallar

- Karar verirken `message`'a değil `code`'a bakın; mesaj değişebilir.
- Tanımadığınız bir `code` gelirse `statusCode`'a göre davranın.
- `details[].message` bazı alanlarda İngilizcedir (özel mesajı olmayan DTO
  kuralları). Alanı `field` ile eşleyin.
- Destek için `requestId`'yi gösterin. İstemci `X-Request-Id` başlığıyla kendi
  UUID'sini gönderebilir; UUID değilse sunucu yenisini üretir.

- Mesaj gönderme route'larındaki `429` yanıtı `Retry-After` header'ı (saniye)
  taşır; o süre dolmadan yeniden denemeyin.

## Kodlar

| code                          | HTTP      | Anlamı                                     |
| ----------------------------- | --------- | ------------------------------------------ |
| BAD_REQUEST                   | 400       | İstek okunamadı veya kurala uymuyor        |
| VALIDATION_ERROR              | 400       | Alan veya kimlik doğrulaması (`details`)   |
| UNSUPPORTED_FILE_TYPE         | 400       | PNG, JPEG, PDF, TXT dışı veya bozuk dosya  |
| UNAUTHORIZED                  | 401       | Oturum yok veya artık geçerli değil        |
| INVALID_TOKEN                 | 401       | JWT geçersiz: yeniden giriş                |
| TOKEN_EXPIRED                 | 401       | Access token doldu: yenile veya giriş yap  |
| VERIFICATION_LINK_INVALID     | 401       | E-posta bağlantısı geçersiz: yenisini iste |
| INVALID_CREDENTIALS           | 401       | E-posta veya parola hatalı                 |
| FORBIDDEN                     | 403       | Bu rol veya oturum türü yetkisiz           |
| CUSTOMER_BLOCKED              | 403 / 409 | Adres engelli                              |
| CUSTOMER_NOT_APPROVED         | 403       | Müşteri hesabı onaylı değil                |
| CUSTOMER_LOGIN_REQUIRED       | 403       | Şirket misafir ticket kabul etmiyor        |
| SITE_VERIFICATION_UNSUPPORTED | 403       | SITE_ACCOUNT MVP dışı; ticket açılamaz     |
| RESOURCE_NOT_FOUND            | 404       | Kaynak yok (veya erişiminize kapalı)       |
| ASSIGNEE_NOT_AVAILABLE        | 404       | Atanacak aktif Employee bulunamadı         |
| RESOURCE_CONFLICT             | 409       | Yinelenen kayıt veya eşzamanlı işlem       |
| COMPANY_INACTIVE              | 409       | Şirket pasif                               |
| EMAIL_LINKED_TO_ACCOUNT       | 409       | Hesaba bağlı üyeliğin e-postası değişmez   |
| EMAIL_CHANGE_CONFLICT         | 409       | Hesap e-postası değişikliği çakışıyor      |
| REAUTH_REQUIRED               | 403       | Bağlam süresi doldu, parola gerekli        |
| CATEGORY_INACTIVE             | 409       | Kategori pasif                             |
| TICKET_ALREADY_ACTIVE         | 409       | Kapanmamış ticket zaten var                |
| TICKET_CLOSED                 | 401 / 409 | Kapalı ticket (401: misafir erişimi bitti) |
| INVALID_STATUS_TRANSITION     | 409       | Bu durumdan istenen duruma geçilemez       |
| LAST_FOUNDER_PROTECTED        | 409       | Son aktif Founder korunur                  |
| ATTACHMENT_LIMIT_EXCEEDED     | 409       | Ticket başına 3 dosya / 20 MiB aşıldı      |
| PAYLOAD_TOO_LARGE             | 413       | Dosya, istek veya gövde çok büyük          |
| UNSUPPORTED_MEDIA_TYPE        | 415       | Desteklenmeyen içerik türü                 |
| RATE_LIMIT_EXCEEDED           | 429       | Çok fazla istek                            |
| INTERNAL_SERVER_ERROR         | 500       | Beklenmeyen hata                           |
| STORAGE_UNAVAILABLE           | 500 / 503 | Dosya deposuna ulaşılamadı; tekrar denenir |
| SERVICE_UNAVAILABLE           | 503       | Veritabanına ulaşılamadı; tekrar denenir   |
