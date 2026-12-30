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
import { Transporter, SentMessageInfo } from 'nodemailer';
export declare const MAIL_ADDRESSES: {
    fromName: string;
    support: string;
    cskh: string;
    replyTo: string;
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
/**
 * Xác định chế độ cấu hình mail hiện tại từ biến môi trường.
 */
export declare const getMailMode: () => 'smtp' | 'gmail' | 'unconfigured';
/**
 * Kiểm tra hệ thống đã sẵn sàng gửi email hay chưa.
 */
export declare const isMailConfigured: () => boolean;
/**
 * Tạo (hoặc tái sử dụng) Nodemailer Transporter chuẩn.
 * - Dùng `pool: true` để tái sử dụng kết nối SMTP, gửi nhanh và ổn định hơn.
 */
export declare const getMailTransporter: () => Transporter;
/**
 * Hàm gửi email dùng chung cho toàn bộ Backend.
 */
export declare const sendMail: (options: SendMailOptions) => Promise<SentMessageInfo>;
/**
 * Kiểm tra kết nối SMTP khi khởi động server (không làm crash server nếu lỗi, chỉ in log hướng dẫn).
 */
export declare const verifyMailConnection: () => Promise<boolean>;
/**
 * Escape ký tự HTML đặc biệt để chống XSS khi chèn dữ liệu người dùng vào template email.
 */
export declare const escapeHtml: (value: string) => string;
/**
 * Ẩn bớt địa chỉ email khi ghi log bảo mật (VD: ab***@gmail.com).
 */
export declare const maskEmail: (email: string) => string;
/**
 * Khung HTML Email dùng chung đồng bộ nhận diện thương hiệu Vạn Bước Travel.
 */
export declare const renderEmailLayout: ({ badge, bodyHtml, footerNote }: EmailLayoutOptions) => string;
declare const _default: {
    MAIL_ADDRESSES: {
        fromName: string;
        support: string;
        cskh: string;
        replyTo: string;
    };
    getMailMode: typeof getMailMode;
    isMailConfigured: typeof isMailConfigured;
    getMailTransporter: typeof getMailTransporter;
    sendMail: typeof sendMail;
    verifyMailConnection: typeof verifyMailConnection;
    escapeHtml: typeof escapeHtml;
    maskEmail: typeof maskEmail;
    renderEmailLayout: typeof renderEmailLayout;
};
export default _default;
