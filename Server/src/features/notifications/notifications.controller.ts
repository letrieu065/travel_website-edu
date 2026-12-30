import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import notificationsService from './notifications.service';
import env from '../../config/env';

// (Đã thêm)
const handleControllerError = (res: Response, error: any, defaultMessage: string = 'Đã có lỗi xảy ra') => {
    console.error(defaultMessage, error);
    return res.status(500).json({ status: 'error', message: error.message || defaultMessage });
};

// (Đã thêm)
const getParam = (param: string | string[] | undefined): string => {
    if (Array.isArray(param)) return param[0] || '';
    return param || '';
};

// (Đã thêm)
const extractUserId = (req: Request): string => {
    const reqUser = (req as any).user;
    if (reqUser?.id) return reqUser.id;
    if (reqUser?.userId) return reqUser.userId;

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        try {
            const token = authHeader.split(' ')[1];
            const secret = env.JWT_SECRET;
            const decoded: any = jwt.verify(token, secret);
            return decoded.id || decoded.userId || '';
        } catch {
            return '';
        }
    }

    return '';
};

/* ============================== CONTROLLERS ============================== */

const getMyNotifications = async (req: Request, res: Response) => {
    try {
        const userId = extractUserId(req);
        if (!userId) {
            return res.status(401).json({ status: 'error', message: 'Chưa xác thực người dùng' });
        }
        const notifications = await notificationsService.getMyNotifications(userId);
        return res.status(200).json({ status: 'success', notifications });
    } catch (error) {
        return handleControllerError(res, error, 'Lỗi khi lấy danh sách thông báo');
    }
};

// params: id
const markAsRead = async (req: Request, res: Response) => {
    try {
        const userId = extractUserId(req);
        const id = getParam(req.params.id);
        if (!userId) {
            return res.status(401).json({ status: 'error', message: 'Chưa xác thực người dùng' });
        }
        const item = await notificationsService.markAsRead(userId, id);
        if (!item) {
            return res.status(404).json({ status: 'error', message: 'Không tìm thấy thông báo' });
        }
        return res.status(200).json({ status: 'success', notification: item });
    } catch (error) {
        return handleControllerError(res, error, 'Lỗi khi đánh dấu đã đọc');
    }
};

const markAllAsRead = async (req: Request, res: Response) => {
    try {
        const userId = extractUserId(req);
        if (!userId) {
            return res.status(401).json({ status: 'error', message: 'Chưa xác thực người dùng' });
        }
        const result = await notificationsService.markAllAsRead(userId);
        return res.status(200).json({ status: 'success', ...result });
    } catch (error) {
        return handleControllerError(res, error, 'Lỗi khi đánh dấu đọc tất cả thông báo');
    }
};

// body: { to, subject, html }
const sendEmail = async (req: Request, res: Response) => {
    try {
        const { to, subject, html } = req.body;
        if (!to || !subject || !html) {
            return res.status(400).json({ status: 'error', message: 'Vui lòng cung cấp to, subject và html' });
        }
        const result = await notificationsService.sendEmailNotification({ to, subject, html });
        return res.status(200).json({ status: 'success', data: result });
    } catch (error) {
        return handleControllerError(res, error, 'Lỗi khi gửi email thông báo');
    }
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const getContactChannels = async (req: Request, res: Response) => {
    try {
        const channels = await notificationsService.getContactChannels();
        return res.status(200).json({ status: 'success', channels });
    } catch (error) {
        return handleControllerError(res, error, 'Lỗi khi lấy thông tin kênh liên hệ');
    }
};

// Public: Form gửi yêu cầu tư vấn ở trang About Us
const submitContactInquiry = async (req: Request, res: Response) => {
    try {
        const { name, phone, email, message } = req.body || {};
        if (!name || !phone || !email) {
            return res.status(400).json({ status: 'error', message: 'Vui lòng nhập đầy đủ họ tên, số điện thoại và email.' });
        }
        if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
            return res.status(400).json({ status: 'error', message: 'Địa chỉ email không hợp lệ.' });
        }

        const result = await notificationsService.sendContactInquiryEmail({
            name: String(name).trim().slice(0, 120),
            phone: String(phone).trim().slice(0, 30),
            email: email.trim().toLowerCase(),
            message: typeof message === 'string' ? message.trim().slice(0, 2000) : '',
        });

        return res.status(200).json({
            status: 'success',
            message: 'Yêu cầu tư vấn đã được gửi tới bộ phận CSKH (cskh@vanbuoc.id.vn).',
            data: result,
        });
    } catch (error) {
        return handleControllerError(res, error, 'Không thể gửi yêu cầu tư vấn qua email lúc này');
    }
};

// Public: Form đăng ký nhận bản tin cẩm nang ở Footer
const subscribeNewsletter = async (req: Request, res: Response) => {
    try {
        const { email } = req.body || {};
        if (!email || typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
            return res.status(400).json({ status: 'error', message: 'Vui lòng nhập địa chỉ email hợp lệ.' });
        }

        const result = await notificationsService.sendNewsletterWelcomeEmail(email.trim().toLowerCase());
        return res.status(200).json({
            status: 'success',
            message: 'Đăng ký nhận bản tin thành công! Vui lòng kiểm tra hộp thư của bạn.',
            data: result,
        });
    } catch (error) {
        return handleControllerError(res, error, 'Không thể gửi email xác nhận đăng ký bản tin lúc này');
    }
};

export default {
    getMyNotifications,
    markAsRead,
    markAllAsRead,
    sendEmail,
    getContactChannels,
    submitContactInquiry,
    subscribeNewsletter,
};

