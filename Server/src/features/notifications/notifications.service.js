"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const prisma_1 = __importDefault(require("../../config/prisma"));
const mailer_1 = require("../../config/mailer");
const CONTACT_CHANNELS = {
    company_name: 'Vạn Bước Travel Vietnam',
    zalo_url: 'https://zalo.me/0900000000',
    fanpage_url: 'https://facebook.com/vanbuoctravel',
    messenger_url: 'https://m.me/vanbuoctravel',
    hotline: '1900 8888',
    email: mailer_1.MAIL_ADDRESSES.cskh,
    support_email: mailer_1.MAIL_ADDRESSES.support,
    headquarters: {
        address: 'Số 97 Man Thiện, Hiệp Phú, TP. Thủ Đức, TP. Hồ Chí Minh',
        lat: 10.8482,
        lng: 106.7867,
        google_maps_url: 'https://maps.google.com/?q=10.8482,106.7867',
    },
};
/* ============================== SERVICE METHODS ============================== */
const getMyNotifications = (userId) => __awaiter(void 0, void 0, void 0, function* () {
    return prisma_1.default.notifications.findMany({
        where: {
            OR: [{ user_id: userId }, { user_id: 'all' }],
        },
        orderBy: { created_at: 'desc' },
    });
});
const createNotification = (userId, type, title, message) => __awaiter(void 0, void 0, void 0, function* () {
    return prisma_1.default.notifications.create({
        data: {
            user_id: userId,
            type,
            title,
            message,
            is_read: false,
        },
    });
});
const markAsRead = (userId, notificationId) => __awaiter(void 0, void 0, void 0, function* () {
    const item = yield prisma_1.default.notifications.findFirst({
        where: {
            id: notificationId,
            OR: [{ user_id: userId }, { user_id: 'all' }],
        },
    });
    if (!item)
        return null;
    return prisma_1.default.notifications.update({
        where: { id: notificationId },
        data: { is_read: true },
    });
});
const markAllAsRead = (userId) => __awaiter(void 0, void 0, void 0, function* () {
    const res = yield prisma_1.default.notifications.updateMany({
        where: {
            OR: [{ user_id: userId }, { user_id: 'all' }],
            is_read: false,
        },
        data: { is_read: true },
    });
    return { updated_count: res.count };
});
/**
 * Admin gửi email thông báo tuỳ chỉnh tới người dùng.
 */
const sendEmailNotification = (input) => __awaiter(void 0, void 0, void 0, function* () {
    if (!(0, mailer_1.isMailConfigured)()) {
        return {
            sent: false,
            message: 'Chưa cấu hình SMTP hoặc Gmail trong Server/.env',
        };
    }
    yield (0, mailer_1.sendMail)({
        to: input.to,
        subject: input.subject,
        html: input.html,
    });
    return { sent: true, to: input.to };
});
/**
 * Form tư vấn từ trang About Us:
 * 1. Gửi nội dung yêu cầu tới hộp thư CSKH (`cskh@vanbuoc.id.vn`), gắn `replyTo` là email khách để CSKH bấm trả lời ngay.
 * 2. Gửi email tự động xác nhận đã tiếp nhận cho khách hàng.
 */
const sendContactInquiryEmail = (input) => __awaiter(void 0, void 0, void 0, function* () {
    if (!(0, mailer_1.isMailConfigured)()) {
        throw new Error('Hệ thống chưa cấu hình máy chủ email gửi đi.');
    }
    const safeName = (0, mailer_1.escapeHtml)(input.name);
    const safePhone = (0, mailer_1.escapeHtml)(input.phone);
    const safeEmail = (0, mailer_1.escapeHtml)(input.email);
    const safeMessage = (0, mailer_1.escapeHtml)(input.message || 'Khách hàng chưa để lại ghi chú thêm.').replace(/\n/g, '<br />');
    const submittedAt = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    // 1. Gửi thông báo nội bộ về hộp thư CSKH
    const cskhHtml = (0, mailer_1.renderEmailLayout)({
        badge: 'Yêu cầu tư vấn mới từ Website',
        bodyHtml: `
            <p style="color: #374151; font-size: 14px; line-height: 1.6;">
                Hệ thống vừa nhận được yêu cầu tư vấn mới vào lúc <strong>${(0, mailer_1.escapeHtml)(submittedAt)}</strong>:
            </p>
            <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; margin: 16px 0; font-size: 14px; color: #1f2937;">
                <p style="margin: 0 0 8px;"><strong>Họ tên:</strong> ${safeName}</p>
                <p style="margin: 0 0 8px;"><strong>Số điện thoại:</strong> ${safePhone}</p>
                <p style="margin: 0 0 8px;"><strong>Email khách hàng:</strong> ${safeEmail}</p>
                <p style="margin: 0;"><strong>Nội dung:</strong><br />${safeMessage}</p>
            </div>
            <p style="color: #4b5563; font-size: 13px;">
                Nhấn <strong>Reply (Trả lời)</strong> email này để phản hồi trực tiếp tới <strong>${safeEmail}</strong>.
            </p>
        `,
    });
    yield (0, mailer_1.sendMail)({
        to: mailer_1.MAIL_ADDRESSES.cskh,
        replyTo: input.email,
        subject: `[CSKH Website] Yêu cầu tư vấn từ ${input.name}`,
        text: `Yêu cầu tư vấn mới từ ${input.name} (${input.phone} - ${input.email}): ${input.message || ''}`,
        html: cskhHtml,
    });
    // 2. Gửi email xác nhận tự động tới khách hàng
    const customerHtml = (0, mailer_1.renderEmailLayout)({
        badge: 'Đã tiếp nhận yêu cầu tư vấn',
        bodyHtml: `
            <p style="color: #374151; font-size: 14px; line-height: 1.6;">
                Xin chào <strong>${safeName}</strong>,
            </p>
            <p style="color: #374151; font-size: 14px; line-height: 1.6;">
                Cảm ơn bạn đã liên hệ với <strong>Vạn Bước Travel</strong>. Chuyên viên Chăm sóc Khách hàng của chúng tôi đã tiếp nhận yêu cầu và sẽ liên hệ lại với bạn qua số <strong>${safePhone}</strong> hoặc email này trong thời gian sớm nhất.
            </p>
            <div style="background-color: #f9fafb; border-left: 3px solid #FACC15; padding: 12px 14px; margin: 16px 0; font-size: 13px; color: #4b5563;">
                <strong>Nội dung bạn đã gửi:</strong><br />
                ${safeMessage}
            </div>
        `,
    });
    yield (0, mailer_1.sendMail)({
        to: input.email,
        replyTo: mailer_1.MAIL_ADDRESSES.cskh,
        subject: '[Vạn Bước Travel] Cảm ơn bạn đã gửi yêu cầu tư vấn',
        text: `Xin chào ${input.name}, Vạn Bước Travel đã tiếp nhận yêu cầu tư vấn của bạn và sẽ liên hệ sớm qua SĐT ${input.phone}.`,
        html: customerHtml,
    });
    return { sent: true, forwarded_to: mailer_1.MAIL_ADDRESSES.cskh };
});
/**
 * Form đăng ký nhận cẩm nang du lịch (Newsletter) ở Footer:
 * Gửi email chào mừng & xác nhận đăng ký thành công.
 */
const sendNewsletterWelcomeEmail = (email) => __awaiter(void 0, void 0, void 0, function* () {
    if (!(0, mailer_1.isMailConfigured)()) {
        throw new Error('Hệ thống chưa cấu hình máy chủ email gửi đi.');
    }
    const html = (0, mailer_1.renderEmailLayout)({
        badge: 'Chào mừng đến với Bản tin Du lịch',
        bodyHtml: `
            <p style="color: #374151; font-size: 14px; line-height: 1.6;">
                Xin chào bạn,
            </p>
            <p style="color: #374151; font-size: 14px; line-height: 1.6;">
                Cảm ơn bạn đã đăng ký nhận cẩm nang du lịch độc quyền từ <strong>Vạn Bước Travel</strong>! Từ bây giờ bạn sẽ nhận được sớm nhất:
            </p>
            <ul style="color: #374151; font-size: 14px; line-height: 1.8; padding-left: 20px;">
                <li>Cẩm nang khám phá 63 tỉnh thành Việt Nam từ chuyên gia bản địa.</li>
                <li>Ưu đãi Combo Tour + Khách sạn + Vé máy bay tiết kiệm đến 15%.</li>
                <li>Gợi ý lịch trình theo mùa và kinh nghiệm xê dịch thực tế.</li>
            </ul>
            <p style="color: #4b5563; font-size: 13px; line-height: 1.5;">
                Nếu bạn cần tư vấn lịch trình riêng, hãy phản hồi trực tiếp email này để kết nối ngay với đội ngũ CSKH (<strong>${mailer_1.MAIL_ADDRESSES.cskh}</strong>).
            </p>
        `,
    });
    yield (0, mailer_1.sendMail)({
        to: email,
        replyTo: mailer_1.MAIL_ADDRESSES.cskh,
        subject: '[Vạn Bước Travel] Chào mừng bạn đăng ký nhận cẩm nang du lịch!',
        text: `Cảm ơn bạn đã đăng ký nhận cẩm nang du lịch từ Vạn Bước Travel. Mọi thắc mắc vui lòng liên hệ ${mailer_1.MAIL_ADDRESSES.cskh}.`,
        html,
    });
    return { sent: true, to: email };
});
const getContactChannels = () => __awaiter(void 0, void 0, void 0, function* () {
    return CONTACT_CHANNELS;
});
exports.default = {
    getMyNotifications,
    createNotification,
    markAsRead,
    markAllAsRead,
    sendEmailNotification,
    sendContactInquiryEmail,
    sendNewsletterWelcomeEmail,
    getContactChannels,
};
//# sourceMappingURL=notifications.service.js.map