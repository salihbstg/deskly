/** Backend'in kararlı hata kodları (backend/API_ERRORS.md). */
const SERVER_ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'INVALID_TOKEN',
  'TOKEN_EXPIRED',
  'VERIFICATION_LINK_INVALID',
  'INVALID_CREDENTIALS',
  'REAUTH_REQUIRED',
  'EMAIL_CHANGE_CONFLICT',
  'FORBIDDEN',
  'CUSTOMER_BLOCKED',
  'CUSTOMER_NOT_APPROVED',
  'CUSTOMER_LOGIN_REQUIRED',
  'SITE_VERIFICATION_UNSUPPORTED',
  'RESOURCE_NOT_FOUND',
  'RESOURCE_CONFLICT',
  'COMPANY_INACTIVE',
  'CATEGORY_INACTIVE',
  'TICKET_ALREADY_ACTIVE',
  'TICKET_CLOSED',
  'INVALID_STATUS_TRANSITION',
  'ASSIGNEE_NOT_AVAILABLE',
  'LAST_FOUNDER_PROTECTED',
  'ATTACHMENT_LIMIT_EXCEEDED',
  'UNSUPPORTED_FILE_TYPE',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'RATE_LIMIT_EXCEEDED',
  'STORAGE_UNAVAILABLE',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_SERVER_ERROR',
] as const

export type ServerErrorCode = (typeof SERVER_ERROR_CODES)[number]

/** Son üçü yalnızca istemcide üretilir. */
export type ApiErrorCode =
  | ServerErrorCode
  | 'NETWORK_ERROR'
  | 'INVALID_RESPONSE'
  | 'UNKNOWN_ERROR'

export interface ApiErrorDetail {
  field: string
  message: string
}

/** Backend'in tek hata gövdesi. */
export interface ApiErrorBody {
  success: false
  statusCode: number
  code: ServerErrorCode
  message: string
  details?: ApiErrorDetail[]
  timestamp: string
  path: string
  requestId: string
}

export interface ApiErrorInit {
  /** HTTP durumu; yanıt hiç alınamadıysa 0. */
  status: number
  code: ApiErrorCode
  message: string
  details?: readonly ApiErrorDetail[]
  requestId?: string | null
  /** Saniye. */
  retryAfter?: number | null
  cause?: unknown
}

export class ApiError extends Error {
  override readonly name = 'ApiError'
  readonly status: number
  readonly code: ApiErrorCode
  readonly details: readonly ApiErrorDetail[]
  readonly requestId: string | null
  readonly retryAfter: number | null

  constructor(init: ApiErrorInit) {
    super(init.message, { cause: init.cause })
    this.status = init.status
    this.code = init.code
    this.details = init.details ?? []
    this.requestId = init.requestId ?? null
    this.retryAfter = init.retryAfter ?? null
  }
}

/** Gövde backend biçiminde değilse (ör. proxy hatası) duruma göre karar verilir. */
const BY_STATUS: Record<number, [ApiErrorCode, string]> = {
  400: ['BAD_REQUEST', 'İstek geçersiz.'],
  401: ['UNAUTHORIZED', 'Oturum açmanız gerekiyor.'],
  403: ['FORBIDDEN', 'Bu işlem için yetkiniz yok.'],
  404: ['RESOURCE_NOT_FOUND', 'İstenen kaynak bulunamadı.'],
  409: ['RESOURCE_CONFLICT', 'İşlem mevcut veriyle çakışıyor.'],
  413: ['PAYLOAD_TOO_LARGE', 'Gönderilen veri çok büyük.'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'Desteklenmeyen içerik türü.'],
  429: [
    'RATE_LIMIT_EXCEEDED',
    'Çok fazla istek. Lütfen daha sonra tekrar deneyin.',
  ],
  500: ['INTERNAL_SERVER_ERROR', 'Beklenmeyen bir hata oluştu.'],
  // 502/504 proxy'den gelir (geliştirmede backend kapalıyken Vite 502 döner).
  502: ['SERVICE_UNAVAILABLE', 'Hizmet şu anda kullanılamıyor.'],
  503: ['SERVICE_UNAVAILABLE', 'Hizmet şu anda kullanılamıyor.'],
  504: ['SERVICE_UNAVAILABLE', 'Hizmet şu anda kullanılamıyor.'],
}

const isServerCode = (value: unknown): value is ServerErrorCode =>
  SERVER_ERROR_CODES.some((code) => code === value)

const isDetail = (value: unknown): value is ApiErrorDetail =>
  typeof value === 'object' &&
  value !== null &&
  'field' in value &&
  typeof value.field === 'string' &&
  'message' in value &&
  typeof value.message === 'string'

function parseErrorBody(text: string): Partial<ApiErrorBody> | null {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' &&
      value !== null &&
      'success' in value &&
      value.success === false
      ? (value as Partial<ApiErrorBody>)
      : null
  } catch {
    return null
  }
}

export function apiErrorFromResponse(
  status: number,
  headers: Headers,
  bodyText: string,
): ApiError {
  const body = parseErrorBody(bodyText)
  const [code, message] = BY_STATUS[status] ?? [
    'UNKNOWN_ERROR',
    'İstek tamamlanamadı.',
  ]
  const retryAfter = headers.get('Retry-After')

  return new ApiError({
    status,
    code: isServerCode(body?.code) ? body.code : code,
    message: typeof body?.message === 'string' ? body.message : message,
    details: Array.isArray(body?.details) ? body.details.filter(isDetail) : [],
    requestId:
      typeof body?.requestId === 'string'
        ? body.requestId
        : headers.get('X-Request-Id'),
    retryAfter:
      retryAfter !== null && /^\d+$/.test(retryAfter)
        ? Number(retryAfter)
        : null,
  })
}
