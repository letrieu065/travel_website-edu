/**
 * ============================================================================
 * MODULE MAILER - TRUNG TÂM GỬI EMAIL TẬP TRUNG (VẠN BƯỚC TRAVEL)
 * ============================================================================
 * Nguyên tắc thiết kế chuẩn & dễ học:
 * 1. Tập trung 1 chỗ duy nhất (Single Source of Truth):
 *    Mọi tính năng (Auth OTP, Admin Reset Password, Payment, Contact, Newsletter)
 *    đều gọi chung hàm `sendMail(...)` ở file này thay vì copy-paste Nodemailer ở nhiều nơi.
 *
 * 2. Hỗ trợ 2 chế độ gửi mail tự động:
 *    - Chế độ 1 (Khuyên dùng - Chuẩn tên miền riêng):
 *      Khi có `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` trong `.env` (VD: Zoho Mail,
 *      Google Workspace, Brevo, Resend, cPanel Mail cho `support@vanbuoc.id.vn`).
 *    - Chế độ 2 (Fallback - Gmail cá nhân):
 *      Khi chưa điền `SMTP_HOST`, hệ thống tự động dùng `MY_GMAIL` + `GMAIL_APP_PASSWORD`.
 *
 * 3. Phân vai 2 hộp thư rõ ràng:
 *    - `support@vanbuoc.id.vn`: Gửi email tự động từ hệ thống (OTP, thanh toán, bảo mật).
 *    - `cskh@vanbuoc.id.vn`: Nhận phản hồi từ khách hàng (`replyTo`) và form tư vấn CSKH.
 * ============================================================================
 */

import nodemailer, { Transporter, SentMessageInfo } from 'nodemailer';
import env from './env';

export const MAIL_ADDRESSES = {
  fromName: env.MAIL_FROM_NAME || 'Vạn Bước Travel',
  support: env.MAIL_SUPPORT_EMAIL || 'support@vanbuoc.id.vn',
  cskh: env.MAIL_CSKH_EMAIL || 'cskh@vanbuoc.id.vn',
  replyTo: env.MAIL_REPLY_TO || env.MAIL_CSKH_EMAIL || 'cskh@vanbuoc.id.vn',
};

export interface SendMailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  fromName?: string;
}

export interface EmailLayoutOptions {
  badge: string;
  bodyHtml: string;
  footerNote?: string;
}

let cachedTransporter: Transporter | null = null;
let cachedMode: 'smtp' | 'gmail' | 'unconfigured' = 'unconfigured';

/**
 * Xác định chế độ cấu hình mail hiện tại từ biến môi trường.
 */
export const getMailMode = (): 'smtp' | 'gmail' | 'unconfigured' => {
  const smtpHost = (process.env.SMTP_HOST || env.SMTP_HOST || '').trim();
  const smtpUser = (process.env.SMTP_USER || env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || env.SMTP_PASS || '').trim();

  if (smtpHost && smtpUser && smtpPass) {
    return 'smtp';
  }

  const gmailUser = (process.env.MY_GMAIL || env.MY_GMAIL || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || env.GMAIL_APP_PASSWORD || '').trim();
  if (gmailUser && gmailPass) {
    return 'gmail';
  }

  return 'unconfigured';
};

/**
 * Kiểm tra hệ thống đã sẵn sàng gửi email hay chưa.
 */
export const isMailConfigured = (): boolean => {
  return getMailMode() !== 'unconfigured';
};

/**
 * Tạo (hoặc tái sử dụng) Nodemailer Transporter chuẩn.
 * - Dùng `pool: true` để tái sử dụng kết nối SMTP, gửi nhanh và ổn định hơn.
 */
export const getMailTransporter = (): Transporter => {
  const mode = getMailMode();

  if (mode === 'unconfigured') {
    throw new Error(
      'Hệ thống chưa cấu hình email gửi đi. Vui lòng thiết lập SMTP_HOST/SMTP_USER/SMTP_PASS (hoặc MY_GMAIL/GMAIL_APP_PASSWORD) trong Server/.env'
    );
  }

  if (cachedTransporter && cachedMode === mode) {
    return cachedTransporter;
  }

  if (mode === 'smtp') {
    const host = (process.env.SMTP_HOST || env.SMTP_HOST).trim();
    const port = Number(process.env.SMTP_PORT || env.SMTP_PORT || 465);
    const secure =
      process.env.SMTP_SECURE !== undefined
        ? ['true', '1', 'yes'].includes(process.env.SMTP_SECURE.trim().toLowerCase())
        : port === 465;

    cachedTransporter = nodemailer.createTransport({
      host,
      port,
      secure, // true cho port 465 (SSL/TLS), false cho port 587 (STARTTLS)
      pool: true,
      maxConnections: 5,
      auth: {
        user: (process.env.SMTP_USER || env.SMTP_USER).trim(),
        pass: (process.env.SMTP_PASS || env.SMTP_PASS).trim(),
      },
    });
  } else {
    cachedTransporter = nodemailer.createTransport({
      service: 'gmail',
      pool: true,
      maxConnections: 5,
      auth: {
        user: (process.env.MY_GMAIL || env.MY_GMAIL).trim(),
        pass: (process.env.GMAIL_APP_PASSWORD || env.GMAIL_APP_PASSWORD).trim(),
      },
    });
  }

  cachedMode = mode;
  return cachedTransporter;
};

/**
 * Lấy địa chỉ email gửi đi thực tế cho header `From`:
 * - Ở chế độ Custom SMTP: dùng MAIL_FROM_EMAIL (mặc định support@vanbuoc.id.vn) hoặc SMTP_USER.
 * - Ở chế độ Gmail fallback: bắt buộc dùng chính tài khoản MY_GMAIL để tránh bị chặn/đánh dấu Spam,
 *   nhưng vẫn gắn `replyTo` về `cskh@vanbuoc.id.vn`.
 */
const resolveSenderAddress = (): string => {
  const mode = getMailMode();
  if (mode === 'smtp') {
    return (
      process.env.MAIL_FROM_EMAIL ||
      env.MAIL_FROM_EMAIL ||
      process.env.SMTP_USER ||
      env.SMTP_USER ||
      MAIL_ADDRESSES.support
    ).trim();
  }
  return (process.env.MY_GMAIL || env.MY_GMAIL || MAIL_ADDRESSES.support).trim();
};

/**
 * Hàm gửi email dùng chung cho toàn bộ Backend.
 */
export const sendMail = async (options: SendMailOptions): Promise<SentMessageInfo> => {
  const transporter = getMailTransporter();
  const senderEmail = resolveSenderAddress();
  const senderName = options.fromName || MAIL_ADDRESSES.fromName;

  return transporter.sendMail({
    from: `"${senderName}" <${senderEmail}>`,
    to: options.to,
    replyTo: options.replyTo || MAIL_ADDRESSES.replyTo,
    subject: options.subject,
    text: options.text,
    html: options.html,
  });
};

/**
 * Kiểm tra kết nối SMTP khi khởi động server (không làm crash server nếu lỗi, chỉ in log hướng dẫn).
 */
export const verifyMailConnection = async (): Promise<boolean> => {
  const mode = getMailMode();
  if (mode === 'unconfigured') {
    console.warn('⚠️  Mailer chưa cấu hình SMTP hoặc Gmail trong Server/.env (tính năng gửi mail đang tạm tắt).');
    return false;
  }

  try {
    const transporter = getMailTransporter();
    await transporter.verify();
    const sender = resolveSenderAddress();
    const modeLabel =
      mode === 'smtp'
        ? `Custom SMTP (${env.SMTP_HOST}:${env.SMTP_PORT})`
        : 'Gmail SMTP (Fallback)';
    console.log(`✅ Mailer sẵn sàng [${modeLabel}] — From: ${sender} | Reply-To: ${MAIL_ADDRESSES.replyTo}`);
    return true;
  } catch (error: any) {
    console.warn(`⚠️  Không thể kết nối máy chủ Mail (${mode}): ${error?.message || error}`);
    return false;
  }
};

/**
 * Escape ký tự HTML đặc biệt để chống XSS khi chèn dữ liệu người dùng vào template email.
 */
export const escapeHtml = (value: string): string => {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

/**
 * Ẩn bớt địa chỉ email khi ghi log bảo mật (VD: ab***@gmail.com).
 */
export const maskEmail = (email: string): string => {
  return String(email).replace(/(^.{2})(.*)(?=@)/, (_, a, b) => a + '*'.repeat(Math.max(b.length, 3)));
};

/**
 * Khung HTML Email dùng chung đồng bộ nhận diện thương hiệu Vạn Bước Travel.
 */
export const renderEmailLayout = ({ badge, bodyHtml, footerNote }: EmailLayoutOptions): string => {
  const year = new Date().getFullYear();
  return `
    <div style="font-family: Arial, Helvetica, sans-serif; max-width: 580px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 10px; background-color: #ffffff;">
      <div style="text-align: center; margin-bottom: 20px; padding-bottom: 16px; border-bottom: 2px solid #FACC15;">
        <h2 style="color: #0f141e; font-size: 24px; font-weight: 900; letter-spacing: -0.5px; text-transform: uppercase; margin: 0;">VẠN BƯỚC TRAVEL</h2>
        <span style="font-size: 11px; font-weight: bold; letter-spacing: 2px; text-transform: uppercase; color: #b45309;">${escapeHtml(badge)}</span>
      </div>

      ${bodyHtml}

      <hr style="border: none; border-top: 1px solid #f3f4f6; margin: 24px 0 16px;" />
      <p style="color: #6b7280; font-size: 12px; text-align: center; margin: 0 0 6px;">
        Cần hỗ trợ? Liên hệ CSKH: <a href="mailto:${MAIL_ADDRESSES.cskh}" style="color: #0f141e; font-weight: bold; text-decoration: none;">${MAIL_ADDRESSES.cskh}</a>
        &nbsp;|&nbsp;
        Hỗ trợ kỹ thuật: <a href="mailto:${MAIL_ADDRESSES.support}" style="color: #0f141e; font-weight: bold; text-decoration: none;">${MAIL_ADDRESSES.support}</a>
      </p>
      <p style="color: #9ca3af; font-size: 11px; text-align: center; margin: 0;">
        ${escapeHtml(footerNote || `Đây là email tự động từ hệ thống Vạn Bước Travel. © ${year} Vạn Bước Travel.`)}
      </p>
    </div>
  `;
};

export default {
  MAIL_ADDRESSES,
  getMailMode,
  isMailConfigured,
  getMailTransporter,
  sendMail,
  verifyMailConnection,
  escapeHtml,
  maskEmail,
  renderEmailLayout,
};
