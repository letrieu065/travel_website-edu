"use strict";
/**
 * ============================================================================
 * MODULE AUTH - SERVICE (Nghiệp vụ Xác thực, OAuth & Gửi Email OTP)
 * ============================================================================
 * Chịu trách nhiệm:
 * - Xác thực OAuth 2.0 với Google và Facebook.
 * - Cấu hình Nodemailer gửi email OTP khôi phục mật khẩu và xác thực đăng ký tài khoản.
 * ============================================================================
 */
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
const google_auth_library_1 = require("google-auth-library");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const axios_1 = __importDefault(require("axios"));
const bcrypt_1 = __importDefault(require("bcrypt"));
const prisma_1 = __importDefault(require("../../config/prisma"));
const mailer_1 = require("../../config/mailer");
// (Đã thêm)
const googleClient = new google_auth_library_1.OAuth2Client(process.env.GOOGLE_CLIENT_ID);
// (Đã thêm)
const generateSystemToken = (user) => {
    return jsonwebtoken_1.default.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
};
// (Đã thêm)
const loginWithGoogle = (accessToken, confirmPassword) => __awaiter(void 0, void 0, void 0, function* () {
    const response = yield fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: {
            Authorization: `Bearer ${accessToken}`
        }
    });
    if (!response.ok) {
        throw new Error('Token Google không hợp lệ hoặc đã hết hạn');
    }
    const userInfo = yield response.json();
    const { email, name, sub: googleId } = userInfo;
    let user = yield prisma_1.default.users.findUnique({
        where: { email: email }
    });
    if (!user) {
        user = yield prisma_1.default.users.create({
            data: {
                full_name: name || 'Người dùng Google',
                email: email,
                google_id: googleId,
                auth_provider: 'google'
            }
        });
    }
    else if (!user.google_id) {
        // Chặn liên kết tài khoản OAuth không an toàn (Insecure Account Linking)
        // Nếu tài khoản đã tồn tại với email/mật khẩu thông thường (local), phải xác nhận mật khẩu hiện tại
        if (user.auth_provider === 'local' && user.password_hash) {
            if (!confirmPassword) {
                throw new Error('Tài khoản này đã được đăng ký bằng email và mật khẩu cục bộ. Vui lòng xác nhận mật khẩu hiện tại để liên kết tài khoản.');
            }
            const isMatch = yield bcrypt_1.default.compare(confirmPassword, user.password_hash);
            if (!isMatch) {
                throw new Error('Mật khẩu xác nhận không chính xác để liên kết tài khoản');
            }
        }
        user = yield prisma_1.default.users.update({
            where: { email: email },
            data: { google_id: googleId }
        });
    }
    const systemToken = generateSystemToken(user);
    return { user, token: systemToken };
});
// (Đã thêm)
const loginWithFacebook = (fbAccessToken, confirmPassword) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const url = `https://graph.facebook.com/me?fields=id,name,email&access_token=${fbAccessToken}`;
        const response = yield axios_1.default.get(url);
        const { id: facebookId, email, name: full_name } = response.data;
        // Kiểm tra xem user đã tồn tại trong Database (Prisma) chưa
        let user = yield prisma_1.default.users.findUnique({
            where: { email: email }
        });
        if (!user) {
            user = yield prisma_1.default.users.create({
                data: {
                    email: email,
                    full_name: full_name || 'Người dùng Facebook',
                    facebook_id: facebookId,
                    auth_provider: 'facebook',
                    role: 'user'
                }
            });
        }
        else if (!user.facebook_id) {
            // Chặn liên kết tài khoản OAuth không an toàn (Insecure Account Linking)
            if (user.auth_provider === 'local' && user.password_hash) {
                if (!confirmPassword) {
                    throw new Error('Tài khoản này đã được đăng ký bằng email và mật khẩu cục bộ. Vui lòng xác nhận mật khẩu hiện tại để liên kết tài khoản.');
                }
                const isMatch = yield bcrypt_1.default.compare(confirmPassword, user.password_hash);
                if (!isMatch) {
                    throw new Error('Mật khẩu xác nhận không chính xác để liên kết tài khoản');
                }
            }
            user = yield prisma_1.default.users.update({
                where: { email: email },
                data: { facebook_id: facebookId }
            });
        }
        // Tạo Token hệ thống trả về cho Frontend
        const token = generateSystemToken(user);
        return { user, token };
    }
    catch (error) {
        throw new Error(error.message || 'Lỗi xác thực với Facebook');
    }
});
// Gửi email OTP khôi phục mật khẩu (hạn 5 phút — đồng bộ với auth.controller.ts)
const sendOtpEmail = (toEmail, otpCode) => __awaiter(void 0, void 0, void 0, function* () {
    if (!(0, mailer_1.isMailConfigured)()) {
        throw new Error('Hệ thống chưa cấu hình máy chủ email gửi đi. Vui lòng liên hệ quản trị viên.');
    }
    const html = (0, mailer_1.renderEmailLayout)({
        badge: 'Khôi phục mật khẩu',
        bodyHtml: `
            <p style="color: #374151; font-size: 14px; line-height: 1.6;">
                Xin chào, <br />
                Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản <strong>Vạn Bước Travel</strong> của bạn. Vui lòng nhập mã OTP bên dưới để tiếp tục:
            </p>
            <div style="text-align: center; margin: 28px 0;">
                <div style="display: inline-block; font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #0f141e; background-color: #FEF08A; padding: 14px 28px; border-radius: 8px; border: 2px dashed #CA8A04;">
                    ${otpCode}
                </div>
            </div>
            <p style="color: #4b5563; font-size: 13px; line-height: 1.5;">
                Mã xác nhận này có hiệu lực trong vòng <strong>5 phút</strong>. Nếu bạn không yêu cầu khôi phục mật khẩu, vui lòng bỏ qua email này.
            </p>
        `,
    });
    yield (0, mailer_1.sendMail)({
        to: toEmail,
        subject: '[Vạn Bước Travel] Mã xác nhận khôi phục mật khẩu',
        text: `Mã OTP khôi phục mật khẩu Vạn Bước Travel của bạn là: ${otpCode}. Mã có hiệu lực trong 5 phút.`,
        html,
    });
    console.log('✅ Đã gửi mã OTP khôi phục mật khẩu tới email ' + (0, mailer_1.maskEmail)(toEmail));
});
// Gửi email OTP xác thực đăng ký tài khoản mới (hạn 5 phút — đồng bộ với auth.controller.ts)
const sendRegisterOtpEmail = (toEmail, otpCode) => __awaiter(void 0, void 0, void 0, function* () {
    if (!(0, mailer_1.isMailConfigured)()) {
        throw new Error('Hệ thống chưa cấu hình máy chủ email gửi đi. Vui lòng liên hệ quản trị viên.');
    }
    const html = (0, mailer_1.renderEmailLayout)({
        badge: 'Xác thực tài khoản mới',
        bodyHtml: `
            <p style="color: #374151; font-size: 14px; line-height: 1.6;">
                Xin chào, <br />
                Cảm ơn bạn đã đăng ký tài khoản tại <strong>Vạn Bước Travel</strong>. Để hoàn tất kích hoạt tài khoản của bạn, vui lòng nhập mã xác thực OTP dưới đây:
            </p>
            <div style="text-align: center; margin: 28px 0;">
                <div style="display: inline-block; font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #0f141e; background-color: #FEF08A; padding: 14px 28px; border-radius: 8px; border: 2px dashed #CA8A04;">
                    ${otpCode}
                </div>
            </div>
            <p style="color: #4b5563; font-size: 13px; line-height: 1.5;">
                Mã xác thực này có hiệu lực trong vòng <strong>5 phút</strong>. Vì lý do an toàn, vui lòng không chia sẻ mã này cho bất kỳ ai.
            </p>
        `,
    });
    yield (0, mailer_1.sendMail)({
        to: toEmail,
        subject: '[Vạn Bước Travel] Mã xác thực đăng ký tài khoản mới',
        text: `Mã OTP kích hoạt tài khoản Vạn Bước Travel của bạn là: ${otpCode}. Mã có hiệu lực trong 5 phút.`,
        html,
    });
    console.log('✅ Đã gửi mã OTP đăng ký tới email ' + (0, mailer_1.maskEmail)(toEmail));
});
exports.default = {
    loginWithGoogle,
    loginWithFacebook,
    sendOtpEmail,
    sendRegisterOtpEmail,
};
//# sourceMappingURL=auth.service.js.map