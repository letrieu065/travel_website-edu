"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.env = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
const path_1 = __importDefault(require("path"));
// Nạp biến môi trường từ .env hiện tại hoặc Server/.env
dotenv_1.default.config();
if (!process.env.JWT_SECRET) {
    dotenv_1.default.config({ path: path_1.default.resolve(__dirname, '../../.env') });
}
const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
    console.error('❌ Lỗi bảo mật: JWT_SECRET bị thiếu hoặc có độ dài nhỏ hơn 32 ký tự.');
    process.exit(1);
}
const parseBoolean = (value, defaultValue) => {
    if (value === undefined || value === '')
        return defaultValue;
    return ['true', '1', 'yes'].includes(value.trim().toLowerCase());
};
const smtpPort = Number(process.env.SMTP_PORT || 465);
exports.env = {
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
    PAYMENT_WEBHOOK_SECRET: process.env.PAYMENT_WEBHOOK_SECRET || '',
    // === Cấu hình Google Gemini AI ===
    GEMINI_API_KEY: (process.env.GEMINI_API_KEY || '').trim(),
    GEMINI_MODEL: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
    NODE_ENV: process.env.NODE_ENV || 'development',
};
exports.default = exports.env;
//# sourceMappingURL=env.js.map