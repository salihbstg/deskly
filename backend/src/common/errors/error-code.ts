/**
 * API'nin kararlı hata kodları. İstemci `message`'a değil `code`'a göre
 * davranır: mesaj değişebilir, kod değişmez. Liste API_ERRORS.md'de.
 */
export const ErrorCode = {
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  INVALID_TOKEN: 'INVALID_TOKEN',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  EMAIL_LINKED_TO_ACCOUNT: 'EMAIL_LINKED_TO_ACCOUNT',
  VERIFICATION_LINK_INVALID: 'VERIFICATION_LINK_INVALID',
  FORBIDDEN: 'FORBIDDEN',
  CUSTOMER_BLOCKED: 'CUSTOMER_BLOCKED',
  CUSTOMER_NOT_APPROVED: 'CUSTOMER_NOT_APPROVED',
  CUSTOMER_LOGIN_REQUIRED: 'CUSTOMER_LOGIN_REQUIRED',
  SITE_VERIFICATION_UNSUPPORTED: 'SITE_VERIFICATION_UNSUPPORTED',
  RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',
  RESOURCE_CONFLICT: 'RESOURCE_CONFLICT',
  COMPANY_INACTIVE: 'COMPANY_INACTIVE',
  CATEGORY_INACTIVE: 'CATEGORY_INACTIVE',
  TICKET_ALREADY_ACTIVE: 'TICKET_ALREADY_ACTIVE',
  TICKET_CLOSED: 'TICKET_CLOSED',
  INVALID_STATUS_TRANSITION: 'INVALID_STATUS_TRANSITION',
  ASSIGNEE_NOT_AVAILABLE: 'ASSIGNEE_NOT_AVAILABLE',
  LAST_FOUNDER_PROTECTED: 'LAST_FOUNDER_PROTECTED',
  ATTACHMENT_LIMIT_EXCEEDED: 'ATTACHMENT_LIMIT_EXCEEDED',
  UNSUPPORTED_FILE_TYPE: 'UNSUPPORTED_FILE_TYPE',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  STORAGE_UNAVAILABLE: 'STORAGE_UNAVAILABLE',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

const BY_STATUS: Record<number, [ErrorCode, string]> = {
  400: [ErrorCode.BAD_REQUEST, 'İstek geçersiz.'],
  401: [ErrorCode.UNAUTHORIZED, 'Oturum açmanız gerekiyor.'],
  403: [ErrorCode.FORBIDDEN, 'Bu işlem için yetkiniz yok.'],
  404: [ErrorCode.RESOURCE_NOT_FOUND, 'İstenen kaynak bulunamadı.'],
  409: [ErrorCode.RESOURCE_CONFLICT, 'İşlem mevcut veriyle çakışıyor.'],
  413: [ErrorCode.PAYLOAD_TOO_LARGE, 'Gönderilen veri çok büyük.'],
  415: [ErrorCode.UNSUPPORTED_MEDIA_TYPE, 'Desteklenmeyen içerik türü.'],
  429: [
    ErrorCode.RATE_LIMIT_EXCEEDED,
    'Çok fazla istek. Lütfen daha sonra tekrar deneyin.',
  ],
  500: [ErrorCode.INTERNAL_SERVER_ERROR, 'Beklenmeyen bir hata oluştu.'],
  503: [ErrorCode.SERVICE_UNAVAILABLE, 'Hizmet şu anda kullanılamıyor.'],
};

/** Kendi kodu olmayan hatalar için duruma göre kod ve güvenli mesaj. */
export function defaultError(status: number) {
  const [code, message] =
    BY_STATUS[status] ?? BY_STATUS[status < 500 ? 400 : 500];
  return { status, code, message };
}
