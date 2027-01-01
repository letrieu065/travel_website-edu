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
export interface GenerateItineraryInput {
    budget: number;
    days: number;
    interests: string[];
    destination?: string;
    departure_location?: string;
    guests?: number;
}
export interface CompareToursInput {
    tour_ids: string[];
    priority?: 'budget' | 'rating' | 'duration';
}
export interface DailyItineraryItem {
    day: number;
    title: string;
    morning: string;
    afternoon: string;
    evening: string;
    tip?: string;
}
type FlightMatchType = 'exact_route' | 'arrival_only' | 'same_region_no_flight' | 'none';
type ResourceMatchType = 'exact' | 'none';
declare const generateItinerary: (input: GenerateItineraryInput) => Promise<{
    input: {
        budget: number;
        days: number;
        nights: number;
        guests: number;
        rooms_needed: number;
        interests: string[];
        destination: string;
        departure_location: string;
    };
    ai_meta: {
        powered_by: "gemini" | "rule_based_fallback";
        model: string;
    };
    ai_narrative: string;
    budget_tips: string[];
    daily_itinerary: DailyItineraryItem[];
    budget_analysis: {
        total_budget: number;
        per_person_budget: number;
        days: number;
        nights: number;
        guests: number;
        rooms_needed: number;
        status: "comfortable" | "over_budget" | "tight";
        recommended_mode: "adjust_budget" | "self_guided" | "tour";
        self_guided_estimate: {
            flight_roundtrip_total: number;
            hotel_total: number;
            subtotal: number;
            remaining: number;
            within_budget: boolean;
        } | null;
        tour_package_estimate: {
            tour_title: string;
            tour_total: number;
            remaining: number;
            within_budget: boolean;
        } | null;
    };
    match_info: {
        flights: {
            type: FlightMatchType;
            note: string;
        };
        tours: {
            type: ResourceMatchType;
            note: string;
        };
        hotels: {
            type: ResourceMatchType;
            note: string;
        };
    };
    recommended_flights: any[];
    recommended_tours: {
        id: string;
        title: string;
        description: string | null;
        tour_type: string;
        duration: string | null;
        departure_location: string | null;
        destination: string | null;
        is_trending: boolean | null;
        created_at: Date | null;
        destinations: string | null;
        food_include: string | null;
        ideal_time: string | null;
        vehicle: string | null;
        tour_departures: {
            id: string;
            tour_id: string;
            start_date: Date;
            price: import("@prisma/client-runtime-utils").Decimal;
            discount_price: import("@prisma/client-runtime-utils").Decimal | null;
            available_seats: number;
        }[];
        effective_price: number;
        estimated_group_cost: number;
        fits_budget: boolean;
        match_reasons: string[];
        tour_images: {
            id: string;
            tour_id: string;
            url: string;
            sort_order: number;
            created_at: Date | null;
        }[];
    }[];
    recommended_hotels: {
        id: string;
        name: string;
        description: string | null;
        city: string;
        address: string;
        star_rating: number | null;
        price_per_night: import("@prisma/client-runtime-utils").Decimal;
        discount_price: import("@prisma/client-runtime-utils").Decimal | null;
        amenities: string[];
        available_rooms: number;
        is_trending: boolean | null;
        created_at: Date | null;
        effective_price: number;
        estimated_stay_cost: number;
        rooms_needed: number;
        nights: number;
        fits_budget: boolean;
        match_reasons: string[];
        hotel_images: {
            id: string;
            hotel_id: string;
            url: string;
            sort_order: number;
            created_at: Date | null;
        }[];
    }[];
    recommended_handbooks: any[];
}>;
declare const compareTours: (input: CompareToursInput) => Promise<{
    comparison_table: {
        id: string;
        title: string;
        image: string;
        tour_type: string;
        destination: string;
        departure_location: string;
        duration: string;
        price: number;
        effective_price: number;
        vehicle: string;
        food_include: string;
        ideal_time: string;
        destinations_detail: string;
        average_rating: number;
        review_count: number;
    }[];
    best_recommendation: {
        tour_id: string;
        title: string;
        reason: string;
    };
}>;
declare const _default: {
    generateItinerary: typeof generateItinerary;
    compareTours: typeof compareTours;
};
export default _default;
