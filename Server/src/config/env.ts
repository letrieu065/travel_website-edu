import dotenv from 'dotenv';
import path from 'path';

// Nạp biến môi trường từ .env hiện tại hoặc Server/.env
dotenv.config();
if (!process.env.JWT_SECRET) {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
}

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
  console.error('❌ Lỗi bảo mật: JWT_SECRET bị thiếu hoặc có độ dài nhỏ hơn 32 ký tự.');
  process.exit(1);
}

const parseBoolean = (value: string | undefined, defaultValue: boolean): boolean => {
  if (value === undefined || value === '') return defaultValue;
  return ['true', '1', 'yes'].includes(value.trim().toLowerCase());
};

const smtpPort = Number(process.env.SMTP_PORT || 465);

export const env = {
  JWT_SECRET: jwtSecret,
  DATABASE_URL: process.env.DATABASE_URL || '',
  DIRECT_URL: process.env.DIRECT_URL || '',
  PORT: process.env.PORT || '3000',
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',

  // === Cấu hình Email chuẩn (SMTP tên miền riêng: support@vanbuoc.id.vn / cskh@vanbuoc.id.vn) ===
  SMTP_HOST: (process.env.SMTP_HOST || '').trim(),
  SMTP_PORT: Number.isFinite(smtpPort) ? smtpPort : 465,
  SMTP_SECURE: parseBoolean(process.env.SMTP_SECURE, smtpPort === 465),
  SMTP_USER: (process.env.SMTP_USER || '').trim(),
  SMTP_PASS: (process.env.SMTP_PASS || '').trim(),

  // Thông tin định danh người gửi & hộp thư tiếp nhận
  MAIL_FROM_NAME: (process.env.MAIL_FROM_NAME || 'Vạn Bước Travel').trim(),
  MAIL_FROM_EMAIL: (process.env.MAIL_FROM_EMAIL || 'support@vanbuoc.id.vn').trim(),
  MAIL_SUPPORT_EMAIL: (process.env.MAIL_SUPPORT_EMAIL || 'support@vanbuoc.id.vn').trim(),
  MAIL_CSKH_EMAIL: (process.env.MAIL_CSKH_EMAIL || 'cskh@vanbuoc.id.vn').trim(),
  MAIL_REPLY_TO: (process.env.MAIL_REPLY_TO || 'cskh@vanbuoc.id.vn').trim(),

  // === Fallback Gmail SMTP (tự động dùng nếu chưa điền SMTP_HOST) ===
  MY_GMAIL: (process.env.MY_GMAIL || '').trim(),
  GMAIL_APP_PASSWORD: (process.env.GMAIL_APP_PASSWORD || '').trim(),

  PAYMENT_WEBHOOK_SECRET: (process.env.PAYMENT_WEBHOOK_SECRET || '').trim(),

  // === Cấu hình SePay / VietQR ===
  SEPAY_BANK_CODE: (process.env.SEPAY_BANK_CODE || '').trim(),
  SEPAY_BANK_ACCOUNT: (process.env.SEPAY_BANK_ACCOUNT || '').trim(),
  SEPAY_ACCOUNT_NAME: (process.env.SEPAY_ACCOUNT_NAME || '').trim(),
  SEPAY_API_KEY: (process.env.SEPAY_API_KEY || '').trim(),

  // === Cấu hình VNPay Sandbox ===
  VNP_URL: (process.env.VNP_URL || 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html').trim(),
  VNP_TMN_CODE: (process.env.VNP_TMN_CODE || '').trim(),
  VNP_HASH_SECRET: (process.env.VNP_HASH_SECRET || '').trim(),
  VNP_RETURN_URL: (process.env.VNP_RETURN_URL || 'http://localhost:5173/checkout/success').trim(),

  // === Cấu hình MoMo Sandbox ===
  MOMO_API_URL: (process.env.MOMO_API_URL || 'https://test-payment.momo.vn/v2/gateway/api/create').trim(),
  MOMO_PARTNER_CODE: (process.env.MOMO_PARTNER_CODE || '').trim(),
  MOMO_ACCESS_KEY: (process.env.MOMO_ACCESS_KEY || '').trim(),
  MOMO_SECRET_KEY: (process.env.MOMO_SECRET_KEY || '').trim(),
  MOMO_REDIRECT_URL: (process.env.MOMO_REDIRECT_URL || 'http://localhost:5173/checkout/success').trim(),
  MOMO_IPN_URL: (process.env.MOMO_IPN_URL || '').trim(),

  // === Cấu hình Google Gemini AI ===
  GEMINI_API_KEY: (process.env.GEMINI_API_KEY || '').trim(),
  GEMINI_MODEL: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),

  NODE_ENV: process.env.NODE_ENV || 'development',
};

export default env;
