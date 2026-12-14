import { MailMessage } from './mail-transport.js';

/** Token URL fragment'ında taşınır; sunucu erişim loglarına düşmez. */
export function loginEmail(
  to: string,
  appUrl: string,
  account: 'staff' | 'customer',
  token: string,
): MailMessage {
  const link = `${appUrl}/auth/verify#type=${account}&token=${token}`;
  const intro = 'Deskly hesabınıza giriş yapmak için bağlantıyı kullanın.';
  const note = 'Bağlantı 15 dakika geçerlidir ve bir kez kullanılabilir.';
  return {
    to,
    subject: 'Deskly giriş bağlantınız',
    text: `${intro}\n${link}\n${note}`,
    html: `<p>${intro}</p><p><a href="${link}">Giriş yap</a></p><p>${note}</p>`,
  };
}

export function ticketAccessEmail(
  to: string,
  appUrl: string,
  token: string,
): MailMessage {
  const link = `${appUrl}/ticket-access#token=${token}`;
  const intro = 'Destek talebinizi görüntülemek için bağlantıyı açın.';
  const note = 'Bağlantı 7 gün geçerlidir ve bir kez kullanılabilir.';
  return {
    to,
    subject: 'Deskly destek talebi erişim bağlantınız',
    text: `${intro}\n${link}\n${note}`,
    html: `<p>${intro}</p><p><a href="${link}">Talebi görüntüle</a></p><p>${note}</p>`,
  };
}

export function emailChangeEmail(
  to: string,
  appUrl: string,
  token: string,
): MailMessage {
  const link = `${appUrl}/email-change#token=${token}`;
  const intro = 'Deskly hesabınızın yeni e-posta adresini doğrulayın.';
  const note = 'Bağlantı 24 saat geçerlidir ve bir kez kullanılabilir.';
  return {
    to,
    subject: 'Deskly e-posta değişikliği doğrulaması',
    text: `${intro}\n${link}\n${note}`,
    html: `<p>${intro}</p><p><a href="${link}">Adresi doğrula</a></p><p>${note}</p>`,
  };
}

const plain = (to: string, subject: string, text: string): MailMessage => ({
  to,
  subject,
  text,
  html: `<p>${text}</p>`,
});

export function ticketVerificationEmail(
  to: string,
  appUrl: string,
  token: string,
  companyId: string,
): MailMessage {
  // companyId yalnızca sayfanın şirket bağlamıdır; yetki token'dan gelir.
  const link = `${appUrl}/tickets/new#companyId=${companyId}&token=${token}`;
  const intro = 'Destek talebi açmak için adresinizi doğrulayın.';
  const note = 'Bağlantı 30 dakika geçerlidir ve bir kez kullanılabilir.';
  return {
    to,
    subject: 'Deskly adres doğrulama bağlantınız',
    text: `${intro}\n${link}\n${note}`,
    html: `<p>${intro}</p><p><a href="${link}">Talep aç</a></p><p>${note}</p>`,
  };
}

/** Talep sahibine giden bildirimin bağlantı hedefi. */
export type RequesterTarget =
  | { account: 'customer'; companyId: string; ticketId: string }
  | { account: 'guest'; companyId: string };

/** Bağlantıda token yoktur; erişim kuralı açılan sayfada uygulanır. */
function requesterNotice(
  to: string,
  subject: string,
  text: string,
  appUrl: string,
  target?: RequesterTarget,
): MailMessage {
  if (!target) return plain(to, subject, text);
  const [path, label] =
    target.account === 'customer'
      ? [
          `/c/${target.companyId}/tickets/${target.ticketId}`,
          'Talebi görüntüle',
        ]
      : [`/c/${target.companyId}/access`, 'Erişim bağlantısı iste'];
  const link = `${appUrl}${path}`;
  return {
    to,
    subject,
    text: `${text}\n${label}: ${link}`,
    html: `<p>${text}</p><p><a href="${link}">${label}</a></p>`,
  };
}

// Konu veya mesaj içeriği e-postaya yazılmaz.
export const ticketCreatedEmail = (
  to: string,
  appUrl: string,
  target?: RequesterTarget,
) =>
  requesterNotice(
    to,
    'Deskly destek talebiniz alındı',
    'Destek talebiniz oluşturuldu.',
    appUrl,
    target,
  );

export const ticketAssignedEmail = (to: string) =>
  plain(
    to,
    'Deskly: size bir talep atandı',
    'Size yeni bir destek talebi atandı.',
  );

export const ticketUnassignedEmail = (to: string) =>
  plain(
    to,
    'Deskly: talep devredildi',
    'Size atanmış bir destek talebi başka bir çalışana devredildi.',
  );

/** Müşteriye: çalışan yanıt yazdığında. */
export const newMessageEmail = (
  to: string,
  appUrl: string,
  target?: RequesterTarget,
) =>
  requesterNotice(
    to,
    'Deskly: yeni mesaj',
    'Destek talebinize yeni bir mesaj eklendi.',
    appUrl,
    target,
  );

/** Atanan çalışana: müşteri mesaj yazdığında. */
export const customerMessageEmail = (to: string) =>
  plain(
    to,
    'Deskly: yeni müşteri mesajı',
    'Size atanmış bir destek talebine müşteriden yeni bir mesaj geldi.',
  );

export const statusChangedEmail = (
  to: string,
  appUrl: string,
  target?: RequesterTarget,
) =>
  requesterNotice(
    to,
    'Deskly: talep durumu güncellendi',
    'Destek talebinizin durumu güncellendi.',
    appUrl,
    target,
  );
