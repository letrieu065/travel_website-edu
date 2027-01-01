import express from 'express';
import rateLimit from 'express-rate-limit';
import notificationsController from './notifications.controller';
import { authenticate, requireAdmin } from '../../middleware/auth.middleware';

const router = express.Router();

// Giới hạn tần suất gửi mail công khai (chống spam): tối đa 5 lượt / 15 phút mỗi IP
const publicMailLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        status: 'error',
        message: 'Bạn gửi quá nhiều yêu cầu trong thời gian ngắn. Vui lòng thử lại sau 15 phút.',
    },
});

router.get('/contact-channels', notificationsController.getContactChannels);
router.post('/contact', publicMailLimiter, notificationsController.submitContactInquiry);
router.post('/newsletter', publicMailLimiter, notificationsController.subscribeNewsletter);

router.get('/', authenticate, notificationsController.getMyNotifications);
router.patch('/read-all', authenticate, notificationsController.markAllAsRead);
router.patch('/:id/read', authenticate, notificationsController.markAsRead);
router.post('/send-email', authenticate, requireAdmin, notificationsController.sendEmail);

export default router;
