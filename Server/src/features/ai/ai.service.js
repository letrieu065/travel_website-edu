"use strict";
/**
 * ============================================================================
 * MODULE AI - SERVICE (Trợ Lý Lập Kế Hoạch Du Lịch Thông Minh & Gemini API)
 * ============================================================================
 * Nguyên tắc hoạt động chuẩn logic:
 * 1. Tra cứu dữ liệu THẬT từ PostgreSQL (Prisma) theo đúng điều kiện:
 *    - Vé máy bay: khớp ĐỒNG THỜI sân bay đi & sân bay đến (dùng AND, không ghi đè OR),
 *      đủ số ghế cho cả đoàn (`available_seats >= guests`), xử lý đúng trường hợp trùng khu vực sân bay.
 *    - Tour & Khách sạn: chỉ lấy đúng điểm đến (không đánh lận sang tỉnh khác), chấm điểm
 *      xếp hạng theo Ngân sách × Số khách × Số ngày, điểm khởi hành và Sở thích người dùng.
 * 2. Tính toán Dự toán chi phí minh bạch (phương án Tự túc vs Tour trọn gói).
 * 3. Gửi đúng dữ liệu thật đã lọc cho Google Gemini (`gemini-3.5-flash-lite`) để sinh
 *    nhận xét tối ưu chi phí, mẹo tiết kiệm và lịch trình chi tiết từng ngày (Ngày 1 → Ngày N).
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
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const prisma_1 = __importDefault(require("../../config/prisma"));
const env_1 = __importDefault(require("../../config/env"));
const flights_service_1 = require("../flights/flights.service");
const handbook_service_1 = require("../handbook/handbook.service");
/* ============================== TEXT & SCORING HELPERS ============================== */
const normalizeVN = (str) => {
    if (!str)
        return '';
    return str
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'd')
        .replace(/\s+/g, ' ')
        .trim();
};
/**
 * Tách số ngày từ chuỗi duration kiểu "3 ngày 2 đêm", "4N3Đ", "2 ngày"...
 */
const parseDurationDays = (duration) => {
    if (!duration)
        return null;
    const norm = normalizeVN(duration);
    const match = norm.match(/(\d+)\s*(ngay|n\b|day)/);
    if (match)
        return Number(match[1]);
    const firstNum = norm.match(/(\d+)/);
    return firstNum ? Number(firstNum[1]) : null;
};
/**
 * Bản đồ từ khóa cho từng nhóm Sở thích du lịch để chấm điểm Tour / Khách sạn / Cẩm nang
 */
const INTEREST_KEYWORD_MAP = {
    'bien dao & nghi duong': ['bien', 'dao', 'vinh', 'bai bien', 'resort', 'nghi duong', 'lan bien', 'du thuyen', 'ho boi', 'beach', 'pool', 'sea'],
    'am thuc ban dia': ['am thuc', 'hai san', 'dac san', 'mon ngon', 'cho dem', 'an uong', 'buffet', 'nha hang', 'street food', 'restaurant'],
    'van hoa & di san': ['van hoa', 'di san', 'co do', 'pho co', 'chua', 'den', 'lang', 'bao tang', 'lich su', 'truyen thong', 'hoi an', 'hue'],
    'kham pha thien nhien': ['thien nhien', 'sinh thai', 'vuon quoc gia', 'rung', 'thac', 'hang dong', 'cao nguyen', 'kham pha', 'eco', 'song', 'nui'],
    'check-in & nhiep anh': ['check-in', 'checkin', 'song ao', 'view', 'hoang hon', 'binh minh', 'cau', 'canh dep', 'anh', 'rooftop'],
    'trekking leo nui': ['trekking', 'leo nui', 'fansipan', 'deo', 'cao nguyen da', 'kham pha', 'mao hiem', 'trail', 'sapa', 'ha giang', 'nui'],
    'nghi duong sang trong': ['5 sao', '4 sao', 'luxury', 'cao cap', 'resort', 'villa', 'spa', 'sang trong', 'thuong hang', 'nghi duong'],
    'tiet kiem & trai nghiem': ['tiet kiem', 'gia re', 'binh dan', 'homestay', 'trai nghiem', 'tu tuc', 'khuyen mai', 'uu dai'],
};
const getInterestKeywords = (interests) => {
    const keywords = new Set();
    for (const raw of interests) {
        const norm = normalizeVN(raw);
        if (!norm)
            continue;
        const mapped = INTEREST_KEYWORD_MAP[norm];
        if (mapped) {
            mapped.forEach((kw) => keywords.add(kw));
        }
        else {
            norm.split(/[\s,&/]+/).forEach((word) => {
                if (word.length >= 3)
                    keywords.add(word);
            });
        }
    }
    return Array.from(keywords);
};
const hasInterest = (interests, targetNorm) => {
    return interests.some((i) => normalizeVN(i).includes(targetNorm));
};
const formatVND = (amount) => `${Math.round(amount).toLocaleString('vi-VN')} VND`;
/* ============================== GEMINI API CLIENT ============================== */
const GEMINI_FALLBACK_MODELS = ['gemini-2.5-flash-lite', 'gemini-2.5-flash'];
/**
 * Gọi Google Gemini REST API — ưu tiên model người dùng cấu hình (mặc định `gemini-3.5-flash-lite`).
 * Chỉ fallback sang model khác nếu API trả về 404 (model chưa bật cho key).
 */
const callGemini = (prompt, options) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e;
    var _f;
    const apiKey = (process.env.GEMINI_API_KEY || env_1.default.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
        return null;
    }
    const primaryModel = (process.env.GEMINI_MODEL || env_1.default.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
    const modelsToTry = [primaryModel, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== primaryModel)];
    for (const model of modelsToTry) {
        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const generationConfig = {
                temperature: (_f = options === null || options === void 0 ? void 0 : options.temperature) !== null && _f !== void 0 ? _f : 0.4,
            };
            if (options === null || options === void 0 ? void 0 : options.jsonMode) {
                generationConfig.responseMimeType = 'application/json';
            }
            const response = yield fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig,
                }),
            });
            if (response.ok) {
                const data = yield response.json();
                const text = (_e = (_d = (_c = (_b = (_a = data === null || data === void 0 ? void 0 : data.candidates) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.content) === null || _c === void 0 ? void 0 : _c.parts) === null || _d === void 0 ? void 0 : _d[0]) === null || _e === void 0 ? void 0 : _e.text;
                if (text && text.trim()) {
                    return { text: text.trim(), model };
                }
                console.warn(`⚠️ Gemini (${model}) trả về nội dung rỗng.`);
                return null;
            }
            const errText = yield response.text().catch(() => '');
            if (response.status === 404) {
                console.warn(`⚠️ Model Gemini "${model}" trả về 404, thử model dự phòng tiếp theo...`);
                continue;
            }
            console.warn(`⚠️ Lỗi gọi Gemini (${model}) [HTTP ${response.status}]: ${errText.slice(0, 300)}`);
            return null;
        }
        catch (err) {
            console.warn(`⚠️ Ngoại lệ khi gọi Gemini (${model}):`, (err === null || err === void 0 ? void 0 : err.message) || err);
            return null;
        }
    }
    return null;
});
const parseGeminiJson = (raw) => {
    try {
        const cleaned = raw
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();
        return JSON.parse(cleaned);
    }
    catch (_a) {
        // Thử trích khối JSON đầu tiên nếu model kèm lời dẫn
        const start = raw.indexOf('{');
        const end = raw.lastIndexOf('}');
        if (start !== -1 && end > start) {
            try {
                return JSON.parse(raw.slice(start, end + 1));
            }
            catch (_b) {
                return null;
            }
        }
        return null;
    }
};
/* ============================== RULE-BASED FALLBACK ITINERARY ============================== */
const buildFallbackPlan = (params) => {
    const { departure, destination, days, nights, guests, budget, interests, topTourTitle, topHotelName, budgetStatus, recommendedMode, } = params;
    const perPerson = Math.round(budget / guests);
    const interestLine = interests.length > 0 ? interests.join(', ') : 'tham quan & nghỉ dưỡng';
    let summary = `Hành trình ${days} ngày ${nights} đêm từ ${departure} đến ${destination} cho đoàn ${guests} khách với tổng ngân sách ${formatVND(budget)} (~${formatVND(perPerson)}/khách). `;
    if (budgetStatus === 'over_budget') {
        summary += `Ngân sách hiện tại khá sát hoặc thấp hơn tổng chi phí vé máy bay + lưu trú thực tế; bạn nên cân nhắc giảm số ngày, chọn phương tiện đường bộ hoặc tăng thêm ngân sách dự phòng.`;
    }
    else if (recommendedMode === 'tour' && topTourTitle) {
        summary += `Phương án đi theo tour trọn gói ("${topTourTitle}") đang tối ưu ngân sách và lịch trình nhất cho đoàn của bạn.`;
    }
    else {
        summary += `Ngân sách hoàn toàn khả thi để tự kết hợp vé máy bay và lưu trú${topHotelName ? ` tại ${topHotelName}` : ''}, đồng thời dư chi phí trải nghiệm ${interestLine}.`;
    }
    const budget_tips = [
        `Đặt vé máy bay trước 2–4 tuần và chọn khung giờ bay sáng sớm hoặc tối muộn để tiết kiệm 15–25% chi phí di chuyển.`,
        `Đoàn ${guests} khách nên đặt ${Math.ceil(guests / 2)} phòng đôi (hoặc phòng gia đình) để tối ưu chi phí lưu trú mỗi đêm.`,
        `Ưu tiên các gói Combo Tour + Khách sạn nếu muốn chốt trước chi phí cố định và hạn chế phát sinh.`,
    ];
    const daily_itinerary = Array.from({ length: days }, (_, idx) => {
        const dayNum = idx + 1;
        if (dayNum === 1) {
            return {
                day: 1,
                title: `Khởi hành từ ${departure} đến ${destination} & Nhận phòng`,
                morning: `Di chuyển từ ${departure} đến ${destination}. Sắp xếp hành lý và ăn trưa đặc sản địa phương.`,
                afternoon: `Nhận phòng${topHotelName ? ` tại ${topHotelName}` : ''}, nghỉ ngơi và dạo quanh khu vực trung tâm làm quen không khí.`,
                evening: `Khám phá ẩm thực bản địa buổi tối, dạo phố đêm / check-in điểm nổi bật tại ${destination}.`,
                tip: `Giữ lịch ngày đầu nhẹ nhàng để cả đoàn hồi phục sức khỏe sau chặng di chuyển.`,
            };
        }
        if (dayNum === days) {
            return {
                day: dayNum,
                title: `Mua sắm đặc sản & Trở về ${departure}`,
                morning: `Dùng bữa sáng, tận hưởng tiện ích khách sạn hoặc ghé điểm tham quan gần trung tâm.`,
                afternoon: `Trả phòng, mua quà đặc sản địa phương và di chuyển ra sân bay/bến xe về lại ${departure}.`,
                evening: `Về đến ${departure}, kết thúc hành trình ${days} ngày trọn vẹn cùng Vạn Bước Travel.`,
                tip: `Có mặt tại sân bay trước giờ khởi hành ít nhất 90 phút để làm thủ tục thoải mái.`,
            };
        }
        return {
            day: dayNum,
            title: `Khám phá trọn vẹn ${destination} — Ngày ${dayNum}`,
            morning: topTourTitle && dayNum === 2
                ? `Trải nghiệm các điểm nhấn nổi bật theo hành trình "${topTourTitle}" phù hợp sở thích ${interestLine}.`
                : `Tham quan các thắng cảnh đặc trưng tại ${destination}, ưu tiên hoạt động theo sở thích: ${interestLine}.`,
            afternoon: `Tiếp tục khám phá văn hóa bản địa, chụp ảnh check-in và thư giãn buổi chiều.`,
            evening: `Thưởng thức bữa tối đặc sản vùng miền cùng cả đoàn và tự do khám phá ${destination} về đêm.`,
            tip: `Gộp các điểm tham quan gần nhau trong cùng một buổi để tiết kiệm chi phí và thời gian di chuyển.`,
        };
    });
    return { summary, budget_tips, daily_itinerary };
};
/* ============================== SERVICE METHODS ============================== */
const generateItinerary = (input) => __awaiter(void 0, void 0, void 0, function* () {
    const days = Math.max(1, Math.min(14, Number(input.days) || 3));
    const nights = days > 1 ? days - 1 : 0;
    const budget = Math.max(500000, Number(input.budget) || 10000000);
    const guests = Math.max(1, Math.min(30, Number(input.guests) || 2));
    const roomsNeeded = Math.ceil(guests / 2);
    const budgetPerPerson = Math.round(budget / guests);
    const interests = Array.isArray(input.interests) ? input.interests.filter(Boolean) : [];
    const interestKeywords = getInterestKeywords(interests);
    const wantsLuxury = hasInterest(interests, 'sang trong');
    const wantsBudget = hasInterest(interests, 'tiet kiem');
    const destinationQuery = (input.destination || '').trim();
    const departureQuery = (input.departure_location || '').trim();
    const normDest = normalizeVN(destinationQuery);
    const normDep = normalizeVN(departureQuery);
    /* ---------------------------------------------------------------------- */
    /* 1. TÌM VÉ MÁY BAY THỰC TẾ (ĐÃ SỬA LỖI GHI ĐÈ OR + LỌC ĐỦ GHẾ & NGÂN SÁCH) */
    /* ---------------------------------------------------------------------- */
    const depCodes = departureQuery ? (0, flights_service_1.resolveAirportCodes)(departureQuery) : [];
    const arrCodes = destinationQuery ? (0, flights_service_1.resolveAirportCodes)(destinationQuery) : [];
    // Kiểm tra xem điểm đi & điểm đến có trùng nhau hoặc dùng chung sân bay không (VD: Hà Nội -> Sa Pa đều là HAN)
    const isSameCity = Boolean(normDep && normDest && (normDep === normDest || normDep.includes(normDest) || normDest.includes(normDep)));
    const isSameAirportOnly = depCodes.length > 0 &&
        arrCodes.length > 0 &&
        depCodes.every((c) => arrCodes.includes(c)) &&
        arrCodes.every((c) => depCodes.includes(c));
    let flightMatchType = 'none';
    let flightMatchNote = '';
    let rawFlights = [];
    if (isSameCity || isSameAirportOnly) {
        flightMatchType = 'same_region_no_flight';
        flightMatchNote = `Điểm xuất phát (${departureQuery}) và điểm đến (${destinationQuery}) nằm cùng khu vực sân bay — di chuyển bằng xe limousine, ô tô hoặc tàu hỏa sẽ hợp lý và tiết kiệm hơn bay nội địa.`;
    }
    else {
        const andConditions = [{ available_seats: { gte: guests } }];
        if (departureQuery) {
            if (depCodes.length > 0) {
                andConditions.push({
                    OR: [
                        { departure_airport: { in: depCodes } },
                        { departure_airport: { contains: departureQuery, mode: 'insensitive' } },
                    ],
                });
            }
            else {
                andConditions.push({
                    departure_airport: { contains: departureQuery, mode: 'insensitive' },
                });
            }
        }
        if (destinationQuery) {
            if (arrCodes.length > 0) {
                andConditions.push({
                    OR: [
                        { arrival_airport: { in: arrCodes } },
                        { arrival_airport: { contains: destinationQuery, mode: 'insensitive' } },
                    ],
                });
            }
            else {
                andConditions.push({
                    arrival_airport: { contains: destinationQuery, mode: 'insensitive' },
                });
            }
        }
        rawFlights = yield prisma_1.default.flights.findMany({
            where: { AND: andConditions },
            take: 24,
            include: { planes: true },
            orderBy: { ticket_price: 'asc' },
        });
        if (rawFlights.length > 0) {
            flightMatchType = 'exact_route';
        }
        else if (arrCodes.length > 0) {
            // Chỉ fallback chặng đến đúng sân bay đích (KHÔNG lấy chuyến bay ngẫu nhiên toàn quốc)
            rawFlights = yield prisma_1.default.flights.findMany({
                where: {
                    AND: [
                        { available_seats: { gte: guests } },
                        {
                            OR: [
                                { arrival_airport: { in: arrCodes } },
                                { arrival_airport: { contains: destinationQuery, mode: 'insensitive' } },
                            ],
                        },
                    ],
                },
                take: 16,
                include: { planes: true },
                orderBy: { ticket_price: 'asc' },
            });
            if (rawFlights.length > 0) {
                flightMatchType = 'arrival_only';
                flightMatchNote = `Chưa có chuyến bay thẳng đủ ${guests} ghế từ ${departureQuery} đến ${destinationQuery}. Dưới đây là các chuyến bay hạ cánh tại ${destinationQuery} để bạn tham khảo nối chuyến.`;
            }
            else {
                flightMatchType = 'none';
                flightMatchNote = `Hiện chưa có chuyến bay khả dụng đủ ${guests} ghế cho tuyến ${departureQuery} → ${destinationQuery}.`;
            }
        }
        else {
            flightMatchType = 'none';
            flightMatchNote = `Chưa tìm thấy mã sân bay thẳng cho tuyến ${departureQuery} → ${destinationQuery}.`;
        }
    }
    // Chấm điểm & sắp xếp vé máy bay theo độ phù hợp ngân sách (tính khứ hồi cho cả đoàn)
    const flightBudgetCap = budget * (wantsBudget ? 0.45 : 0.6);
    const scoredFlights = rawFlights
        .map((f) => {
        const unitPrice = Number(f.ticket_price) || 0;
        const roundTripGroupCost = unitPrice * 2 * guests;
        const fitsBudget = roundTripGroupCost <= budget;
        let score = 0;
        if (roundTripGroupCost <= flightBudgetCap)
            score += 40;
        else if (fitsBudget)
            score += 20;
        else
            score -= 30;
        // Ưu tiên vé giá tốt hơn
        score += Math.max(0, 20 - Math.floor(unitPrice / 500000));
        return Object.assign(Object.assign({}, f), { estimated_roundtrip_group_cost: roundTripGroupCost, fits_budget: fitsBudget, _score: score });
    })
        .sort((a, b) => b._score - a._score || Number(a.ticket_price) - Number(b.ticket_price));
    const recommendedFlights = scoredFlights.slice(0, 4).map((_a) => {
        var { _score } = _a, rest = __rest(_a, ["_score"]);
        return rest;
    });
    /* ---------------------------------------------------------------------- */
    /* 2. TÌM & CHẤM ĐIỂM TOUR DU LỊCH (KHỚP ĐIỂM ĐẾN, NGÂN SÁCH, NGÀY, SỞ THÍCH) */
    /* ---------------------------------------------------------------------- */
    const allTours = yield prisma_1.default.tours.findMany({
        where: destinationQuery
            ? {
                OR: [
                    { destination: { contains: destinationQuery, mode: 'insensitive' } },
                    { title: { contains: destinationQuery, mode: 'insensitive' } },
                    { destinations: { contains: destinationQuery, mode: 'insensitive' } },
                ],
            }
            : {},
        take: 30,
        include: {
            tour_departures: {
                orderBy: { price: 'asc' },
                take: 5,
            },
            tour_images: {
                take: 2,
                orderBy: { sort_order: 'asc' },
            },
        },
    });
    // Nếu query có dấu không ra, thử lọc mềm theo normalizeVN từ danh sách tour
    let candidateTours = allTours;
    if (candidateTours.length === 0 && normDest) {
        const fallbackScan = yield prisma_1.default.tours.findMany({
            take: 60,
            include: {
                tour_departures: { orderBy: { price: 'asc' }, take: 5 },
                tour_images: { take: 2, orderBy: { sort_order: 'asc' } },
            },
        });
        candidateTours = fallbackScan.filter((t) => {
            const haystack = normalizeVN(`${t.destination || ''} ${t.destinations || ''} ${t.title || ''}`);
            return haystack.includes(normDest);
        });
    }
    const tourMatchType = candidateTours.length > 0 ? 'exact' : 'none';
    const tourMatchNote = tourMatchType === 'none'
        ? `Hiện chưa có tour trọn gói nào đi ${destinationQuery} trong hệ thống. Bạn có thể tự ghép vé máy bay + khách sạn bên dưới.`
        : '';
    const scoredTours = candidateTours
        .map((tour) => {
        var _a;
        // Chọn đợt khởi hành đủ chỗ nếu có, nếu không lấy đợt rẻ nhất
        const enoughSeatDep = tour.tour_departures.find((d) => d.available_seats >= guests);
        const chosenDep = enoughSeatDep || tour.tour_departures[0];
        const effectivePrice = chosenDep ? Number((_a = chosenDep.discount_price) !== null && _a !== void 0 ? _a : chosenDep.price) : 0;
        const groupCost = effectivePrice * guests;
        const fitsBudget = effectivePrice > 0 ? groupCost <= budget : true;
        let score = 0;
        const matchReasons = [];
        // 1) Điểm ngân sách
        if (effectivePrice > 0) {
            if (groupCost <= budget) {
                score += 40;
                matchReasons.push('Vừa ngân sách');
            }
            else if (groupCost <= budget * 1.15) {
                score += 10;
            }
            else {
                score -= 35;
            }
        }
        // 2) Điểm số ghế đủ cho đoàn
        if (enoughSeatDep) {
            score += 15;
        }
        // 3) Điểm khởi hành khớp nơi xuất phát
        if (normDep && normalizeVN(tour.departure_location).includes(normDep)) {
            score += 20;
            matchReasons.push(`Khởi hành từ ${departureQuery}`);
        }
        // 4) Điểm số ngày khớp lịch trình
        const tourDays = parseDurationDays(tour.duration);
        if (tourDays !== null) {
            const diff = Math.abs(tourDays - days);
            if (diff === 0) {
                score += 25;
                matchReasons.push(`Đúng ${days} ngày`);
            }
            else if (diff === 1) {
                score += 12;
            }
            else {
                score -= diff * 3;
            }
        }
        // 5) Điểm khớp sở thích
        const tourText = normalizeVN(`${tour.title} ${tour.tour_type} ${tour.description || ''} ${tour.destinations || ''} ${tour.food_include || ''}`);
        const matchedKwCount = interestKeywords.filter((kw) => tourText.includes(kw)).length;
        if (matchedKwCount > 0) {
            score += Math.min(30, matchedKwCount * 8);
            matchReasons.push('Khớp sở thích');
        }
        // 6) Sở thích tiết kiệm vs sang trọng
        if (wantsBudget && effectivePrice > 0 && effectivePrice <= budgetPerPerson * 0.75) {
            score += 12;
        }
        if (wantsLuxury && (tourText.includes('cao cap') || tourText.includes('5 sao') || tourText.includes('nghi duong'))) {
            score += 12;
        }
        return Object.assign(Object.assign({}, tour), { tour_departures: chosenDep ? [chosenDep, ...tour.tour_departures.filter((d) => d.id !== chosenDep.id)] : [], effective_price: effectivePrice, estimated_group_cost: groupCost, fits_budget: fitsBudget, match_reasons: matchReasons.slice(0, 3), _score: score });
    })
        .sort((a, b) => b._score - a._score || a.estimated_group_cost - b.estimated_group_cost);
    const recommendedTours = scoredTours.slice(0, 4).map((_a) => {
        var { _score } = _a, rest = __rest(_a, ["_score"]);
        return rest;
    });
    /* ---------------------------------------------------------------------- */
    /* 3. TÌM & CHẤM ĐIỂM KHÁCH SẠN (KHỚP ĐIỂM ĐẾN, SỐ ĐÊM × SỐ PHÒNG, NGÂN SÁCH) */
    /* ---------------------------------------------------------------------- */
    let candidateHotels = yield prisma_1.default.hotels.findMany({
        where: destinationQuery
            ? {
                OR: [
                    { city: { contains: destinationQuery, mode: 'insensitive' } },
                    { address: { contains: destinationQuery, mode: 'insensitive' } },
                    { name: { contains: destinationQuery, mode: 'insensitive' } },
                ],
            }
            : {},
        take: 30,
        include: {
            hotel_images: {
                take: 2,
                orderBy: { sort_order: 'asc' },
            },
        },
        orderBy: { star_rating: 'desc' },
    });
    if (candidateHotels.length === 0 && normDest) {
        const fallbackScan = yield prisma_1.default.hotels.findMany({
            take: 60,
            include: {
                hotel_images: { take: 2, orderBy: { sort_order: 'asc' } },
            },
        });
        candidateHotels = fallbackScan.filter((h) => {
            const haystack = normalizeVN(`${h.city} ${h.address} ${h.name}`);
            return haystack.includes(normDest);
        });
    }
    const hotelMatchType = candidateHotels.length > 0 ? 'exact' : 'none';
    const hotelMatchNote = hotelMatchType === 'none'
        ? `Hiện chưa có khách sạn/resort tại ${destinationQuery} trong cơ sở dữ liệu.`
        : '';
    const cheapestFlightRoundTrip = flightMatchType === 'exact_route' && recommendedFlights.length > 0
        ? Number(recommendedFlights[0].ticket_price) * 2 * guests
        : 0;
    const hotelBudgetTarget = Math.max(budget * 0.35, budget - cheapestFlightRoundTrip);
    const scoredHotels = candidateHotels
        .map((hotel) => {
        var _a;
        const effectivePrice = Number((_a = hotel.discount_price) !== null && _a !== void 0 ? _a : hotel.price_per_night) || 0;
        const stayCost = nights > 0 ? effectivePrice * nights * roomsNeeded : 0;
        const fitsBudget = stayCost <= hotelBudgetTarget;
        const hasEnoughRooms = hotel.available_rooms >= roomsNeeded;
        let score = 0;
        const matchReasons = [];
        if (hasEnoughRooms) {
            score += 15;
        }
        else if (hotel.available_rooms <= 0) {
            score -= 40;
        }
        // 1) Ngân sách lưu trú
        if (stayCost <= hotelBudgetTarget) {
            score += 40;
            matchReasons.push('Hợp ngân sách');
        }
        else if (stayCost <= budget) {
            score += 10;
        }
        else {
            score -= 35;
        }
        // 2) Sở thích sang trọng vs tiết kiệm
        const stars = hotel.star_rating || 3;
        if (wantsLuxury) {
            score += stars * 8;
            if (stars >= 4)
                matchReasons.push(`${stars} sao cao cấp`);
        }
        else if (wantsBudget) {
            score += Math.max(0, 25 - Math.floor(effectivePrice / 300000));
            if (effectivePrice <= 1500000)
                matchReasons.push('Giá tiết kiệm');
        }
        else {
            score += stars * 4;
        }
        // 3) Khớp tiện ích / mô tả với sở thích
        const hotelText = normalizeVN(`${hotel.name} ${hotel.description || ''} ${(hotel.amenities || []).join(' ')}`);
        const matchedKwCount = interestKeywords.filter((kw) => hotelText.includes(kw)).length;
        if (matchedKwCount > 0) {
            score += Math.min(25, matchedKwCount * 7);
            matchReasons.push('Đúng tiện ích mong muốn');
        }
        return Object.assign(Object.assign({}, hotel), { effective_price: effectivePrice, estimated_stay_cost: stayCost, rooms_needed: roomsNeeded, nights, fits_budget: fitsBudget, match_reasons: matchReasons.slice(0, 3), _score: score });
    })
        .sort((a, b) => b._score - a._score || a.estimated_stay_cost - b.estimated_stay_cost);
    const recommendedHotels = scoredHotels.slice(0, 4).map((_a) => {
        var { _score } = _a, rest = __rest(_a, ["_score"]);
        return rest;
    });
    /* ---------------------------------------------------------------------- */
    /* 4. TÌM CẨM NANG DU LỊCH LIÊN QUAN (ƯU TIÊN ĐIỂM ĐẾN + SỞ THÍCH)        */
    /* ---------------------------------------------------------------------- */
    let matchingHandbooks = [];
    try {
        if (destinationQuery) {
            const hbSearchRes = yield (0, handbook_service_1.getHandbooks)({ search: destinationQuery, limit: 6 });
            if (hbSearchRes && Array.isArray(hbSearchRes.handbooks)) {
                matchingHandbooks = hbSearchRes.handbooks;
            }
        }
        if (matchingHandbooks.length < 4) {
            const fallbackHbRes = yield (0, handbook_service_1.getHandbooks)({ limit: 12 });
            if (fallbackHbRes && Array.isArray(fallbackHbRes.handbooks)) {
                const existingIds = new Set(matchingHandbooks.map((h) => String(h.id)));
                const extra = fallbackHbRes.handbooks
                    .filter((h) => !existingIds.has(String(h.id)))
                    .map((h) => {
                    const text = normalizeVN(`${h.title || ''} ${h.summary || ''} ${h.category || ''}`);
                    const kwScore = interestKeywords.filter((kw) => text.includes(kw)).length;
                    return Object.assign(Object.assign({}, h), { _kwScore: kwScore });
                })
                    .sort((a, b) => b._kwScore - a._kwScore);
                for (const h of extra) {
                    const { _kwScore } = h, clean = __rest(h, ["_kwScore"]);
                    matchingHandbooks.push(clean);
                    if (matchingHandbooks.length >= 6)
                        break;
                }
            }
        }
    }
    catch (err) {
        console.warn('Lỗi khi lấy dữ liệu handbook cho AI planner:', err);
    }
    /* ---------------------------------------------------------------------- */
    /* 5. DỰ TOÁN CHI PHÍ MINH BẠCH (TỰ TÚC VS TOUR TRỌN GÓI)                 */
    /* ---------------------------------------------------------------------- */
    const bestFlight = flightMatchType === 'exact_route' ? recommendedFlights[0] : null;
    const bestHotel = recommendedHotels[0] || null;
    const bestTour = recommendedTours[0] || null;
    const flightRoundtripTotal = bestFlight ? Number(bestFlight.ticket_price) * 2 * guests : 0;
    const hotelStayTotal = bestHotel && nights > 0 ? Number(bestHotel.effective_price) * nights * roomsNeeded : 0;
    const selfGuidedSubtotal = flightRoundtripTotal + hotelStayTotal;
    const hasSelfGuidedData = flightRoundtripTotal > 0 || hotelStayTotal > 0;
    const tourPackageTotal = bestTour ? Number(bestTour.estimated_group_cost) : 0;
    const hasTourData = tourPackageTotal > 0;
    const selfGuidedWithinBudget = hasSelfGuidedData && selfGuidedSubtotal <= budget;
    const tourWithinBudget = hasTourData && tourPackageTotal <= budget;
    let recommendedMode = 'self_guided';
    if (tourWithinBudget && (!selfGuidedWithinBudget || tourPackageTotal <= selfGuidedSubtotal)) {
        recommendedMode = 'tour';
    }
    else if (selfGuidedWithinBudget) {
        recommendedMode = 'self_guided';
    }
    else if (!hasSelfGuidedData && !hasTourData) {
        recommendedMode = 'self_guided';
    }
    else {
        recommendedMode = 'adjust_budget';
    }
    const bestCost = Math.min(hasSelfGuidedData ? selfGuidedSubtotal : Infinity, hasTourData ? tourPackageTotal : Infinity);
    let budgetStatus = 'comfortable';
    if (Number.isFinite(bestCost)) {
        if (bestCost > budget)
            budgetStatus = 'over_budget';
        else if (bestCost > budget * 0.82)
            budgetStatus = 'tight';
        else
            budgetStatus = 'comfortable';
    }
    const budgetAnalysis = {
        total_budget: budget,
        per_person_budget: budgetPerPerson,
        days,
        nights,
        guests,
        rooms_needed: roomsNeeded,
        status: budgetStatus,
        recommended_mode: recommendedMode,
        self_guided_estimate: hasSelfGuidedData
            ? {
                flight_roundtrip_total: flightRoundtripTotal,
                hotel_total: hotelStayTotal,
                subtotal: selfGuidedSubtotal,
                remaining: budget - selfGuidedSubtotal,
                within_budget: selfGuidedWithinBudget,
            }
            : null,
        tour_package_estimate: hasTourData
            ? {
                tour_title: bestTour.title,
                tour_total: tourPackageTotal,
                remaining: budget - tourPackageTotal,
                within_budget: tourWithinBudget,
            }
            : null,
    };
    /* ---------------------------------------------------------------------- */
    /* 6. GỌI GOOGLE GEMINI (gemini-3.5-flash-lite) TẠO LỜI KHUYÊN & LỊCH TRÌNH */
    /* ---------------------------------------------------------------------- */
    const contextForGemini = {
        trip: {
            departure: departureQuery || 'Hà Nội',
            destination: destinationQuery || 'Việt Nam',
            days,
            nights,
            guests,
            rooms_needed: roomsNeeded,
            total_budget_vnd: budget,
            budget_per_person_vnd: budgetPerPerson,
            interests,
        },
        budget_analysis: budgetAnalysis,
        db_flights: recommendedFlights.slice(0, 3).map((f) => { var _a; return ({
            airline: (_a = f.planes) === null || _a === void 0 ? void 0 : _a.airline,
            route: `${f.departure_airport} -> ${f.arrival_airport}`,
            one_way_price_vnd: Number(f.ticket_price),
            roundtrip_group_cost_vnd: f.estimated_roundtrip_group_cost,
            fits_budget: f.fits_budget,
        }); }),
        db_tours: recommendedTours.slice(0, 3).map((t) => ({
            title: t.title,
            duration: t.duration,
            price_per_person_vnd: t.effective_price,
            group_cost_vnd: t.estimated_group_cost,
            fits_budget: t.fits_budget,
        })),
        db_hotels: recommendedHotels.slice(0, 3).map((h) => ({
            name: h.name,
            stars: h.star_rating,
            price_per_night_vnd: h.effective_price,
            stay_cost_vnd: h.estimated_stay_cost,
            fits_budget: h.fits_budget,
        })),
        flight_note: flightMatchNote || undefined,
    };
    const geminiPrompt = `Bạn là chuyên gia lập kế hoạch du lịch AI của Vạn Bước Travel (Việt Nam).
Dưới đây là dữ liệu THẬT từ cơ sở dữ liệu đã được lọc đúng theo yêu cầu khách hàng:
${JSON.stringify(contextForGemini)}

Hãy trả về DUY NHẤT một JSON hợp lệ (không thêm markdown) theo đúng cấu trúc sau bằng tiếng Việt tự nhiên, thực tế, bám sát đúng điểm đến, số ngày (${days} ngày), ngân sách và các sản phẩm thật trong dữ liệu trên:
{
  "summary": "Đoạn nhận xét tổng quan 2-3 câu: đánh giá tính khả thi của ngân sách ${formatVND(budget)} cho ${guests} khách đi ${days} ngày, gợi ý nên chọn tự túc hay tour trọn gói (nhắc tên tour/khách sạn thật nếu có trong dữ liệu).",
  "budget_tips": [
    "Mẹo tối ưu chi phí thực tế số 1",
    "Mẹo tối ưu chi phí thực tế số 2",
    "Mẹo tối ưu chi phí thực tế số 3"
  ],
  "daily_itinerary": [
    {
      "day": 1,
      "title": "Tiêu đề ngắn gọn cho ngày 1",
      "morning": "Hoạt động buổi sáng cụ thể tại ${destinationQuery || 'điểm đến'}",
      "afternoon": "Hoạt động buổi chiều cụ thể",
      "evening": "Hoạt động buổi tối / ẩm thực đặc sản",
      "tip": "Lưu ý nhỏ hữu ích cho ngày này"
    }
  ]
}
Yêu cầu bắt buộc:
- Mảng "daily_itinerary" phải có ĐÚNG ${days} phần tử (từ day 1 đến day ${days}).
- Không bịa ra hãng bay/khách sạn ngoài dữ liệu nếu dữ liệu đã có sẵn; nếu db_flights rỗng hoặc có flight_note thì khuyên di chuyển phù hợp (xe limousine/tàu hỏa...).
- Các con số chi phí phải nhất quán với budget_analysis.`;
    let aiPlan = null;
    let usedModel = (process.env.GEMINI_MODEL || env_1.default.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
    let poweredBy = 'rule_based_fallback';
    const geminiRes = yield callGemini(geminiPrompt, { jsonMode: true, temperature: 0.45 });
    if (geminiRes) {
        const parsed = parseGeminiJson(geminiRes.text);
        if (parsed && typeof parsed.summary === 'string' && Array.isArray(parsed.daily_itinerary) && parsed.daily_itinerary.length > 0) {
            aiPlan = {
                summary: parsed.summary,
                budget_tips: Array.isArray(parsed.budget_tips) ? parsed.budget_tips.slice(0, 4) : [],
                daily_itinerary: parsed.daily_itinerary.slice(0, days).map((item, idx) => ({
                    day: Number(item.day) || idx + 1,
                    title: String(item.title || `Ngày ${idx + 1}`),
                    morning: String(item.morning || ''),
                    afternoon: String(item.afternoon || ''),
                    evening: String(item.evening || ''),
                    tip: item.tip ? String(item.tip) : undefined,
                })),
            };
            usedModel = geminiRes.model;
            poweredBy = 'gemini';
        }
        else {
            console.warn('⚠️ Không parse được JSON từ Gemini, dùng fallback thông minh.');
        }
    }
    if (!aiPlan) {
        aiPlan = buildFallbackPlan({
            departure: departureQuery || 'Hà Nội',
            destination: destinationQuery || 'Việt Nam',
            days,
            nights,
            guests,
            budget,
            interests,
            topTourTitle: bestTour === null || bestTour === void 0 ? void 0 : bestTour.title,
            topHotelName: bestHotel === null || bestHotel === void 0 ? void 0 : bestHotel.name,
            budgetStatus,
            recommendedMode,
        });
    }
    return {
        input: {
            budget,
            days,
            nights,
            guests,
            rooms_needed: roomsNeeded,
            interests,
            destination: destinationQuery || 'Điểm đến đề xuất',
            departure_location: departureQuery || 'Điểm xuất phát',
        },
        ai_meta: {
            powered_by: poweredBy,
            model: poweredBy === 'gemini' ? usedModel : 'rule-based-fallback',
        },
        ai_narrative: aiPlan.summary,
        budget_tips: aiPlan.budget_tips,
        daily_itinerary: aiPlan.daily_itinerary,
        budget_analysis: budgetAnalysis,
        match_info: {
            flights: { type: flightMatchType, note: flightMatchNote },
            tours: { type: tourMatchType, note: tourMatchNote },
            hotels: { type: hotelMatchType, note: hotelMatchNote },
        },
        recommended_flights: recommendedFlights,
        recommended_tours: recommendedTours,
        recommended_hotels: recommendedHotels,
        recommended_handbooks: matchingHandbooks,
    };
});
const compareTours = (input) => __awaiter(void 0, void 0, void 0, function* () {
    if (!input.tour_ids || input.tour_ids.length < 2 || input.tour_ids.length > 4) {
        throw new Error('Vui lòng chọn từ 2 đến 4 tour để so sánh');
    }
    const tours = yield prisma_1.default.tours.findMany({
        where: { id: { in: input.tour_ids } },
        include: {
            tour_departures: { orderBy: { price: 'asc' }, take: 1 },
            tour_images: { take: 1, orderBy: { sort_order: 'asc' } },
        },
    });
    if (tours.length < 2) {
        throw new Error('Không tìm thấy đủ ít nhất 2 tour hợp lệ để so sánh');
    }
    const reviewStats = yield prisma_1.default.reviews.groupBy({
        by: ['item_id'],
        where: {
            item_type: 'tour',
            item_id: { in: tours.map((t) => t.id) },
        },
        _avg: { rating: true },
        _count: { rating: true },
    });
    const statsMap = new Map(reviewStats.map((s) => { var _a; return [
        s.item_id,
        {
            avgRating: Number(((_a = s._avg.rating) !== null && _a !== void 0 ? _a : 0).toFixed(1)),
            reviewCount: s._count.rating,
        },
    ]; }));
    const comparisonTable = tours.map((tour) => {
        var _a, _b, _c;
        var _d, _e, _f;
        const dep = (_a = tour.tour_departures) === null || _a === void 0 ? void 0 : _a[0];
        const stat = (_d = statsMap.get(tour.id)) !== null && _d !== void 0 ? _d : { avgRating: 0, reviewCount: 0 };
        const effectivePrice = dep ? Number((_e = dep.discount_price) !== null && _e !== void 0 ? _e : dep.price) : 0;
        return {
            id: tour.id,
            title: tour.title,
            image: (_f = (_c = (_b = tour.tour_images) === null || _b === void 0 ? void 0 : _b[0]) === null || _c === void 0 ? void 0 : _c.url) !== null && _f !== void 0 ? _f : null,
            tour_type: tour.tour_type,
            destination: tour.destination || 'Đang cập nhật',
            departure_location: tour.departure_location || 'Đang cập nhật',
            duration: tour.duration || 'Đang cập nhật',
            price: dep ? Number(dep.price) : 0,
            effective_price: effectivePrice,
            vehicle: tour.vehicle || 'Đang cập nhật',
            food_include: tour.food_include || 'Đang cập nhật',
            ideal_time: tour.ideal_time || 'Quanh năm',
            destinations_detail: tour.destinations || '',
            average_rating: stat.avgRating,
            review_count: stat.reviewCount,
        };
    });
    let bestTour = comparisonTable[0];
    if (input.priority === 'rating') {
        bestTour = [...comparisonTable].sort((a, b) => b.average_rating - a.average_rating)[0];
    }
    else if (input.priority === 'duration') {
        bestTour = [...comparisonTable].sort((a, b) => (parseDurationDays(b.duration) || 0) - (parseDurationDays(a.duration) || 0))[0];
    }
    else {
        bestTour = [...comparisonTable].sort((a, b) => a.effective_price - b.effective_price)[0];
    }
    const prompt = `So sánh ngắn gọn (3-4 câu tiếng Việt) các tour sau theo tiêu chí "${input.priority || 'budget'}" và khuyên khách nên chọn tour nào: ${JSON.stringify(comparisonTable.map((t) => ({
        title: t.title,
        price: t.effective_price,
        duration: t.duration,
        rating: t.average_rating,
        vehicle: t.vehicle,
    })))}`;
    const aiVerdictRes = yield callGemini(prompt, { jsonMode: false, temperature: 0.4 });
    return {
        comparison_table: comparisonTable,
        best_recommendation: {
            tour_id: bestTour.id,
            title: bestTour.title,
            reason: (aiVerdictRes === null || aiVerdictRes === void 0 ? void 0 : aiVerdictRes.text) ||
                `Gợi ý phù hợp nhất dựa trên tiêu chí ${input.priority === 'rating'
                    ? 'đánh giá cao nhất'
                    : input.priority === 'duration'
                        ? 'thời lượng dài nhất'
                        : 'mức giá tối ưu nhất'}.`,
        },
    };
});
exports.default = {
    generateItinerary,
    compareTours,
};
//# sourceMappingURL=ai.service.js.map