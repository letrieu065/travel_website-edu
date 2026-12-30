"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const notifications_controller_1 = __importDefault(require("./notifications.controller"));
const auth_middleware_1 = require("../../middleware/auth.middleware");
const router = express_1.default.Router();
// Giới hạn tần suất gửi mail công khai (chống spam): tối đa 5 lượt / 15 phút mỗi IP
const publicMailLimiter = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        status: 'error',
        message: 'Bạn gửi quá nhiều yêu cầu trong thời gian ngắn. Vui lòng thử lại sau 15 phút.',
    },
});
router.get('/contact-channels', notifications_controller_1.default.getContactChannels);
router.post('/contact', publicMailLimiter, notifications_controller_1.default.submitContactInquiry);
router.post('/newsletter', publicMailLimiter, notifications_controller_1.default.subscribeNewsletter);
router.get('/', auth_middleware_1.authenticate, notifications_controller_1.default.getMyNotifications);
router.patch('/read-all', auth_middleware_1.authenticate, notifications_controller_1.default.markAllAsRead);
router.patch('/:id/read', auth_middleware_1.authenticate, notifications_controller_1.default.markAsRead);
router.post('/send-email', auth_middleware_1.authenticate, auth_middleware_1.requireAdmin, notifications_controller_1.default.sendEmail);
exports.default = router;
//# sourceMappingURL=notifications.route.js.map