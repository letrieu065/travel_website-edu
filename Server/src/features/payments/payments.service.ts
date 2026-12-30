/**
 * ============================================================================
 * MODULE PAYMENTS - SERVICE (Nghiệp vụ Xử lý Thanh toán & Gửi Mail Xác nhận)
 * ============================================================================
 * Chịu trách nhiệm:
 * - Khởi tạo mã giao dịch duy nhất (transaction_id).
 * - Sinh mã QR VietQR (chuẩn NAPAS 247) và link thanh toán MoMo sandbox.
 * - Xử lý Webhook IPN cập nhật trạng thái đơn sang 'paid' và kích hoạt gửi mail hóa đơn.
 * - Xử lý quy trình hoàn tiền (Refund request).
 * ============================================================================
 */

import prisma from '../../config/prisma';
import {
    escapeHtml,
    isMailConfigured,
    MAIL_ADDRESSES,
    renderEmailLayout,
    sendMail,
} from '../../config/mailer';

/* ============================== TYPES ============================== */

/**
 * Các phương thức thanh toán được hỗ trợ trong hệ thống Vạn Bước Travel
 */
export type PaymentMethod = 'momo' | 'bank_transfer' | 'vnpay' | 'f88_loan' | 'vietqr';

/**
 * Dữ liệu yêu cầu khởi tạo thanh toán
 */
export interface CreatePaymentData {
    booking_id: string;
    payment_method: PaymentMethod;
    user_id?: string;
}

/**
 * Gửi email tự động xác nhận đặt chỗ và hóa đơn thanh toán qua Mailer tập trung
 */
const sendConfirmationEmail = async (toEmail: string, bookingId: string, amount: number, method: string) => {
    if (!isMailConfigured()) {
        console.warn('⚠️  Bỏ qua gửi email xác nhận thanh toán do chưa cấu hình Mailer.');
        return;
    }

    try {
        const html = renderEmailLayout({
            badge: 'Xác nhận thanh toán thành công',
            bodyHtml: `
                <p style="color: #374151; font-size: 14px; line-height: 1.6;">
                    Cảm ơn bạn đã đặt dịch vụ tại <strong>Vạn Bước Travel</strong>. Giao dịch của bạn đã được xác nhận thành công!
                </p>
                <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 14px; color: #1f2937;">
                    <p style="margin: 0 0 8px;"><strong>Mã đơn hàng:</strong> ${escapeHtml(bookingId)}</p>
                    <p style="margin: 0 0 8px;"><strong>Số tiền thanh toán:</strong> ${amount.toLocaleString('vi-VN')} VND</p>
                    <p style="margin: 0;"><strong>Phương thức:</strong> ${escapeHtml(method)}</p>
                </div>
                <p style="color: #4b5563; font-size: 13px; line-height: 1.5;">
                    Nếu bạn cần điều chỉnh lịch trình hoặc xuất hóa đơn, vui lòng phản hồi trực tiếp email này để bộ phận CSKH (<strong>${MAIL_ADDRESSES.cskh}</strong>) hỗ trợ ngay.
                </p>
            `,
        });

        await sendMail({
            to: toEmail,
            replyTo: MAIL_ADDRESSES.cskh,
            subject: `[Vạn Bước Travel] Xác nhận thanh toán thành công đơn #${bookingId.slice(0, 8)}`,
            text: `Thanh toán thành công đơn #${bookingId} tại Vạn Bước Travel. Số tiền: ${amount.toLocaleString('vi-VN')} VND. Phương thức: ${method}.`,
            html,
        });
    } catch (err) {
        console.error('Lỗi gửi mail xác nhận thanh toán:', err);
    }
};

/* ============================== SERVICE METHODS ============================== */

/**
 * Khởi tạo giao dịch thanh toán trong cơ sở dữ liệu và sinh mã QR/URL thanh toán
 * // (Đã thêm)
 */
const createPayment = async (data: CreatePaymentData) => {
    const booking = await prisma.bookings.findUnique({
        where: { id: data.booking_id },
        include: { users: true, payments: true },
    });

    if (!booking) {
        throw new Error('Không tìm thấy đơn đặt chỗ');
    }

    if (data.user_id && booking.user_id && booking.user_id !== data.user_id) {
        throw new Error('Bạn không có quyền thanh toán cho đơn đặt chỗ này');
    }

    // Chặn thanh toán nếu đơn đặt chỗ đã có giao dịch hoàn tất thành công
    const existingPaid = booking.payments?.find((p) => p.payment_status === 'paid');
    if (existingPaid) {
        throw new Error('Đơn đặt chỗ này đã được thanh toán thành công');
    }

    // Tái sử dụng bản ghi pending cùng phương thức để tránh trùng lặp bản ghi rác
    const existingPending = booking.payments?.find(
        (p) => p.payment_status === 'pending' && p.payment_method === data.payment_method
    );

    let payment = existingPending;
    let transactionId = payment?.transaction_id || `TXN_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const amount = Number(booking.total_price);

    if (!payment) {
        payment = await prisma.payments.create({
            data: {
                booking_id: booking.id,
                amount,
                payment_method: data.payment_method,
                transaction_id: transactionId,
                payment_status: 'pending',
            },
        });
    }

    // Sinh mã QR VietQR hoặc đường dẫn cổng thanh toán Sandbox chuẩn
    let paymentUrl: string | null = null;
    if (data.payment_method === 'vnpay') {
        const vnpUrl = new URL('https://sandbox.vnpayment.vn/paymentv2/vpcpay.html');
        vnpUrl.searchParams.set('vnp_Version', '2.1.0');
        vnpUrl.searchParams.set('vnp_Command', 'pay');
        vnpUrl.searchParams.set('vnp_TmnCode', process.env.VNP_TMN_CODE || 'NATURAVN');
        vnpUrl.searchParams.set('vnp_Amount', String(amount * 100));
        vnpUrl.searchParams.set('vnp_CreateDate', new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14));
        vnpUrl.searchParams.set('vnp_CurrCode', 'VND');
        vnpUrl.searchParams.set('vnp_IpAddr', '127.0.0.1');
        vnpUrl.searchParams.set('vnp_Locale', 'vn');
        vnpUrl.searchParams.set('vnp_OrderInfo', `Thanh toan don dat cho ${booking.id}`);
        vnpUrl.searchParams.set('vnp_OrderType', 'other');
        vnpUrl.searchParams.set('vnp_ReturnUrl', process.env.VNP_RETURN_URL || 'http://localhost:3000/checkout/success');
        vnpUrl.searchParams.set('vnp_TxnRef', transactionId);
        paymentUrl = vnpUrl.toString();
    } else if (data.payment_method === 'momo') {
        paymentUrl = `https://test-payment.momo.vn/pay/${transactionId}`;
    } else if (data.payment_method === 'bank_transfer' || data.payment_method === 'vietqr') {
        paymentUrl = `https://img.vietqr.io/image/MB-0000000000-compact2.png?amount=${amount}&addInfo=${transactionId}`;
    }

    return {
        payment,
        payment_url: paymentUrl,
        transaction_id: transactionId,
    };
};

/**
 * Xử lý cập nhật trạng thái giao dịch từ Webhook cổng thanh toán
 * - Nếu trạng thái là 'paid': Cập nhật thời gian thanh toán và gửi email xác nhận cho khách hàng
 * // (Đã thêm)
 */
const processPaymentWebhook = async (transactionId: string, status: 'paid' | 'failed') => {
    const payment = await prisma.payments.findUnique({
        where: { transaction_id: transactionId },
        include: {
            bookings: {
                include: { users: true },
            },
        },
    });

    if (!payment) {
        throw new Error('Không tìm thấy mã giao dịch');
    }

    const updated = await prisma.payments.update({
        where: { id: payment.id },
        data: {
            payment_status: status,
            payment_date: status === 'paid' ? new Date() : payment.payment_date,
        },
    });

    if (status === 'paid' && payment.bookings?.users?.email) {
        await sendConfirmationEmail(
            payment.bookings.users.email,
            payment.booking_id || '',
            Number(payment.amount),
            payment.payment_method
        );
    }

    return updated;
};

/**
 * Lấy lịch sử tất cả các khoản thanh toán của một người dùng
 * // (Đã thêm)
 */
const getMyPayments = async (userId: string) => {
    return prisma.payments.findMany({
        where: {
            bookings: { user_id: userId },
        },
        orderBy: { payment_date: 'desc' },
        include: {
            bookings: {
                include: { booking_items: true },
            },
        },
    });
};

/**
 * Kiểm tra trạng thái giao dịch theo ID (bảo vệ IDOR với userId & role)
 * // (Đã thêm)
 */
const getPaymentStatus = async (paymentId: string, userId?: string, role?: string) => {
    const where: any = { id: paymentId };
    if (role !== 'admin' && userId) {
        where.bookings = { user_id: userId };
    }
    return prisma.payments.findFirst({
        where,
    });
};

/**
 * Gửi yêu cầu hoàn tiền cho giao dịch đã thanh toán
 * // (Đã thêm)
 */
const requestRefund = async (userId: string, paymentId: string) => {
    const payment = await prisma.payments.findFirst({
        where: {
            id: paymentId,
            bookings: { user_id: userId },
        },
    });

    if (!payment) {
        throw new Error('Không tìm thấy giao dịch hoặc bạn không có quyền truy cập');
    }
    if (payment.payment_status !== 'paid') {
        throw new Error('Chỉ có thể yêu cầu hoàn tiền cho giao dịch đã thanh toán');
    }

    return prisma.payments.update({
        where: { id: paymentId },
        data: { payment_status: 'refund_requested' },
    });
};

export default {
    createPayment,
    processPaymentWebhook,
    getMyPayments,
    getPaymentStatus,
    requestRefund,
};
