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
import crypto from 'crypto';
import axios from 'axios';
import env from '../../config/env';
import {
    escapeHtml,
    isMailConfigured,
    MAIL_ADDRESSES,
    renderEmailLayout,
    sendMail,
} from '../../config/mailer';

/**
 * Định dạng thời gian theo múi giờ Việt Nam (UTC+7) chuẩn VNPay: YYYYMMDDHHmmss
 */
const formatVnpayDate = (date: Date = new Date()): string => {
    const vnTime = new Date(date.getTime() + 7 * 60 * 60 * 1000);
    return vnTime.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
};

/**
 * Sắp xếp object theo alphabet key và tạo chuỗi ký chuẩn VNPay v2.1.0
 */
const buildVnpaySignData = (params: Record<string, string | number>): string => {
    return Object.keys(params)
        .filter((k) => params[k] !== undefined && params[k] !== null && String(params[k]) !== '')
        .sort()
        .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k])).replace(/%20/g, '+')}`)
        .join('&');
};

const signVnpayData = (signData: string, secret: string): string => {
    return crypto.createHmac('sha512', secret).update(Buffer.from(signData, 'utf-8')).digest('hex');
};

/* ============================== TYPES ============================== */

/**
 * Các phương thức thanh toán được hỗ trợ trong hệ thống Vạn Bước Travel
 */
export type PaymentMethod = 'momo' | 'bank_transfer' | 'vnpay' | 'vietqr';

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
    } else if (!payment.transaction_id) {
        payment = await prisma.payments.update({
            where: { id: payment.id },
            data: { transaction_id: transactionId },
        });
    }

    // Sinh mã QR VietQR (SePay) hoặc đường dẫn cổng thanh toán Sandbox từ biến môi trường
    let paymentUrl: string | null = null;
    if (data.payment_method === 'vnpay') {
        if (!env.VNP_TMN_CODE || !env.VNP_HASH_SECRET) {
            throw new Error('Chưa cấu hình VNP_TMN_CODE hoặc VNP_HASH_SECRET trong file .env');
        }
        const vnpParams: Record<string, string | number> = {
            vnp_Version: '2.1.0',
            vnp_Command: 'pay',
            vnp_TmnCode: env.VNP_TMN_CODE,
            vnp_Locale: 'vn',
            vnp_CurrCode: 'VND',
            vnp_TxnRef: transactionId,
            vnp_OrderInfo: `Thanh toan don dat cho ${booking.id}`,
            vnp_OrderType: 'other',
            vnp_Amount: Math.round(amount * 100),
            vnp_ReturnUrl: env.VNP_RETURN_URL,
            vnp_IpAddr: '127.0.0.1',
            vnp_CreateDate: formatVnpayDate(),
        };
        const signData = buildVnpaySignData(vnpParams);
        const secureHash = signVnpayData(signData, env.VNP_HASH_SECRET);
        paymentUrl = `${env.VNP_URL}?${signData}&vnp_SecureHash=${secureHash}`;
    } else if (data.payment_method === 'momo') {
        if (!env.MOMO_PARTNER_CODE || !env.MOMO_ACCESS_KEY || !env.MOMO_SECRET_KEY) {
            throw new Error('Chưa cấu hình MOMO_PARTNER_CODE, MOMO_ACCESS_KEY hoặc MOMO_SECRET_KEY trong file .env');
        }
        const roundedAmount = Math.round(amount);
        const orderInfo = `Thanh toan don dat cho ${booking.id.slice(0, 8)}`;
        const redirectUrl = env.MOMO_REDIRECT_URL;
        const ipnUrl = env.MOMO_IPN_URL || env.MOMO_REDIRECT_URL;
        const requestType = 'captureWallet';
        const extraData = '';

        const rawSignature =
            `accessKey=${env.MOMO_ACCESS_KEY}` +
            `&amount=${roundedAmount}` +
            `&extraData=${extraData}` +
            `&ipnUrl=${ipnUrl}` +
            `&orderId=${transactionId}` +
            `&orderInfo=${orderInfo}` +
            `&partnerCode=${env.MOMO_PARTNER_CODE}` +
            `&redirectUrl=${redirectUrl}` +
            `&requestId=${transactionId}` +
            `&requestType=${requestType}`;

        const signature = crypto
            .createHmac('sha256', env.MOMO_SECRET_KEY)
            .update(rawSignature)
            .digest('hex');

        const momoRes = await axios.post(
            env.MOMO_API_URL,
            {
                partnerCode: env.MOMO_PARTNER_CODE,
                partnerName: 'Van Buoc Travel',
                storeId: 'VanBuocStore',
                requestId: transactionId,
                amount: roundedAmount,
                orderId: transactionId,
                orderInfo,
                redirectUrl,
                ipnUrl,
                lang: 'vi',
                requestType,
                autoCapture: true,
                extraData,
                signature,
            },
            {
                headers: { 'Content-Type': 'application/json' },
                timeout: 15000,
            }
        );

        if (momoRes.data?.resultCode !== 0 || !momoRes.data?.payUrl) {
            throw new Error(`MoMo từ chối khởi tạo giao dịch: ${momoRes.data?.message || 'Không nhận được payUrl'}`);
        }
        paymentUrl = momoRes.data.payUrl;
    } else if (data.payment_method === 'bank_transfer' || data.payment_method === 'vietqr') {
        if (!env.SEPAY_BANK_CODE || !env.SEPAY_BANK_ACCOUNT) {
            throw new Error('Chưa cấu hình SEPAY_BANK_CODE hoặc SEPAY_BANK_ACCOUNT trong file .env');
        }
        const qrUrl = new URL('https://qr.sepay.vn/img');
        qrUrl.searchParams.set('acc', env.SEPAY_BANK_ACCOUNT);
        qrUrl.searchParams.set('bank', env.SEPAY_BANK_CODE);
        qrUrl.searchParams.set('amount', String(amount));
        qrUrl.searchParams.set('des', transactionId);
        paymentUrl = qrUrl.toString();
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
 * Tách mã giao dịch TXN_<timestamp>_<random> từ nội dung chuyển khoản ngân hàng
 * Hỗ trợ cả trường hợp ngân hàng bỏ dấu gạch dưới hoặc viết hoa/thường
 */
const extractTransactionIdFromContent = (rawText: string): string | null => {
    if (!rawText) return null;

    const exactMatch = rawText.match(/TXN_\d+_\d+/i);
    if (exactMatch) return exactMatch[0].toUpperCase();

    const flexibleMatch = rawText.match(/TXN[\s_-]?(\d{10,16})[\s_-]?(\d{1,6})/i);
    if (flexibleMatch) return `TXN_${flexibleMatch[1]}_${flexibleMatch[2]}`;

    return null;
};

export interface SepayWebhookPayload {
    id?: number;
    gateway?: string;
    transactionDate?: string;
    accountNumber?: string;
    code?: string | null;
    content?: string;
    transferType?: string;
    transferAmount?: number;
    referenceCode?: string;
    description?: string;
}

/**
 * Xử lý Webhook biến động số dư từ SePay (Sacombank VietQR)
 * Trả về HTTP 200 cho các giao dịch cá nhân không liên quan để tránh SePay retry
 */
const processSepayWebhook = async (payload: SepayWebhookPayload) => {
    if (payload.transferType && payload.transferType.toLowerCase() !== 'in') {
        return { ignored: true, reason: 'not_incoming_transfer' };
    }

    if (
        env.SEPAY_BANK_ACCOUNT &&
        payload.accountNumber &&
        payload.accountNumber.trim() !== env.SEPAY_BANK_ACCOUNT
    ) {
        return { ignored: true, reason: 'account_mismatch' };
    }

    const searchText = [payload.code, payload.content, payload.description]
        .filter(Boolean)
        .join(' ');
    const transactionId = extractTransactionIdFromContent(searchText);

    if (!transactionId) {
        return { ignored: true, reason: 'no_transaction_code' };
    }

    const payment = await prisma.payments.findUnique({
        where: { transaction_id: transactionId },
    });

    if (!payment) {
        return { ignored: true, reason: 'payment_not_found', transaction_id: transactionId };
    }

    if (payment.payment_status === 'paid') {
        return { already_paid: true, data: payment };
    }

    const receivedAmount = Number(payload.transferAmount || 0);
    const expectedAmount = Number(payment.amount);

    if (receivedAmount < expectedAmount) {
        console.warn(
            `[SePay] Số tiền không đủ cho ${transactionId}: nhận ${receivedAmount}, cần ${expectedAmount}`
        );
        return {
            amount_mismatch: true,
            transaction_id: transactionId,
            received: receivedAmount,
            expected: expectedAmount,
        };
    }

    const updated = await processPaymentWebhook(payment.transaction_id!, 'paid');
    return { updated: true, data: updated };
};

/**
 * Xác thực chữ ký và xử lý IPN từ cổng VNPay Sandbox v2.1.0
 * Trả về mã RspCode / Message theo đúng chuẩn VNPay
 */
const processVnpayIpn = async (rawQuery: Record<string, any>) => {
    if (!env.VNP_HASH_SECRET) {
        return { RspCode: '99', Message: 'VNP_HASH_SECRET not configured' };
    }

    const receivedHash = String(rawQuery.vnp_SecureHash || '').trim().toLowerCase();
    const params: Record<string, string> = {};
    for (const key of Object.keys(rawQuery)) {
        if (key === 'vnp_SecureHash' || key === 'vnp_SecureHashType') continue;
        if (key.startsWith('vnp_')) {
            params[key] = String(rawQuery[key] ?? '');
        }
    }

    const signData = buildVnpaySignData(params);
    const expectedHash = signVnpayData(signData, env.VNP_HASH_SECRET).toLowerCase();

    const receivedBuf = Buffer.from(receivedHash);
    const expectedBuf = Buffer.from(expectedHash);
    if (!receivedHash || receivedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(receivedBuf, expectedBuf)) {
        return { RspCode: '97', Message: 'Invalid signature' };
    }

    const transactionId = params.vnp_TxnRef;
    const payment = await prisma.payments.findUnique({
        where: { transaction_id: transactionId },
    });

    if (!payment) {
        return { RspCode: '01', Message: 'Order not found' };
    }

    const receivedAmount = Number(params.vnp_Amount || 0) / 100;
    const expectedAmount = Number(payment.amount);
    if (Math.round(receivedAmount) !== Math.round(expectedAmount)) {
        return { RspCode: '04', Message: 'Invalid amount' };
    }

    if (payment.payment_status === 'paid') {
        return { RspCode: '02', Message: 'Order already confirmed' };
    }

    const isSuccess = params.vnp_ResponseCode === '00' && params.vnp_TransactionStatus === '00';
    await processPaymentWebhook(payment.transaction_id!, isSuccess ? 'paid' : 'failed');

    return { RspCode: '00', Message: 'Confirm Success' };
};

/**
 * Xác thực chữ ký HMAC-SHA256 và xử lý IPN từ MoMo Sandbox v2
 */
const processMomoIpn = async (body: Record<string, any>) => {
    if (!env.MOMO_ACCESS_KEY || !env.MOMO_SECRET_KEY) {
        throw new Error('Chưa cấu hình MOMO_ACCESS_KEY hoặc MOMO_SECRET_KEY trong file .env');
    }

    const receivedSig = String(body.signature || '').trim().toLowerCase();
    const rawSignature =
        `accessKey=${env.MOMO_ACCESS_KEY}` +
        `&amount=${body.amount ?? ''}` +
        `&extraData=${body.extraData ?? ''}` +
        `&message=${body.message ?? ''}` +
        `&orderId=${body.orderId ?? ''}` +
        `&orderInfo=${body.orderInfo ?? ''}` +
        `&orderType=${body.orderType ?? ''}` +
        `&partnerCode=${body.partnerCode ?? ''}` +
        `&payType=${body.payType ?? ''}` +
        `&requestId=${body.requestId ?? ''}` +
        `&responseTime=${body.responseTime ?? ''}` +
        `&resultCode=${body.resultCode ?? ''}` +
        `&transId=${body.transId ?? ''}`;

    const expectedSig = crypto
        .createHmac('sha256', env.MOMO_SECRET_KEY)
        .update(rawSignature)
        .digest('hex')
        .toLowerCase();

    const receivedBuf = Buffer.from(receivedSig);
    const expectedBuf = Buffer.from(expectedSig);
    if (!receivedSig || receivedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(receivedBuf, expectedBuf)) {
        return { invalid_signature: true };
    }

    const transactionId = String(body.orderId || '');
    const payment = await prisma.payments.findUnique({
        where: { transaction_id: transactionId },
    });

    if (!payment) {
        return { ignored: true, reason: 'payment_not_found' };
    }

    if (Math.round(Number(body.amount || 0)) !== Math.round(Number(payment.amount))) {
        return { amount_mismatch: true };
    }

    if (payment.payment_status === 'paid') {
        return { already_paid: true };
    }

    const isSuccess = Number(body.resultCode) === 0;
    await processPaymentWebhook(payment.transaction_id!, isSuccess ? 'paid' : 'failed');

    return { updated: true, status: isSuccess ? 'paid' : 'failed' };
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
    processSepayWebhook,
    processVnpayIpn,
    processMomoIpn,
    getMyPayments,
    getPaymentStatus,
    requestRefund,
};
