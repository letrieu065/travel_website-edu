'use client';

/**
 * ============================================================================
 * MODULE FLIGHTS - CLIENT PAGE (Trang Đặt Vé Máy Bay Vạn Bước Travel)
 * ============================================================================
 * Chịu trách nhiệm:
 * - Tra cứu vé máy bay các chặng nội địa và quốc tế.
 * - Bộ lọc nâng cao: Sân bay đi/đến, ngày bay, hãng hàng không, số lượng hành khách, mức giá.
 * - Hiển thị trực quan giờ cất cánh, hạ cánh, thời gian bay và số ghế trống còn lại.
 * - Kết nối trực tiếp API Backend: GET /api/v1/flights
 * ============================================================================
 */

import React, { useState, useEffect, Suspense, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import {
    Plane,
    ArrowRight,
    Filter,
    RotateCcw,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    Clock,
    Armchair,
    Luggage,
} from 'lucide-react';
import { AirlineLogoBadge, getAirlineInfo } from '@/components/common/AirlineBranding';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3600';

interface PlaneInfo {
    id: string;
    model: string;
    airline: string;
    seat_capacity: number;
}

interface FlightItem {
    id: string;
    flight_number: string;
    departure_airport: string;
    arrival_airport: string;
    departure_time: string;
    arrival_time: string;
    ticket_price: number;
    available_seats: number;
    planes?: PlaneInfo | null;
}

interface FlightFilterState {
    departureAirport: string;
    arrivalAirport: string;
    departureDate: string;
    passengers: string;
    airline: string;
    maxPrice: string;
    sort: string;
}

const DEFAULT_AIRPORTS = [
    'Hà Nội - Sân bay Nội Bài (HAN)',
    'TP. Hồ Chí Minh - Sân bay Tân Sơn Nhất (SGN)',
    'Đà Nẵng - Sân bay Đà Nẵng (DAD)',
    'Nha Trang - Sân bay Cam Ranh (CXR)',
    'Phú Quốc - Sân bay Phú Quốc (PQC)',
    'Hải Phòng - Sân bay Cát Bi (HPH)',
    'Huế - Sân bay Phú Bài (HUI)',
    'Đà Lạt - Sân bay Liên Khương (DLI)',
    'Cần Thơ - Sân bay Cần Thơ (VCA)',
    'Quy Nhơn - Sân bay Phù Cát (UIH)',
    'Vinh - Sân bay Vinh (VII)',
    'Quảng Bình - Sân bay Đồng Hới (VDH)',
    'Pleiku - Sân bay Pleiku (PXU)',
    'Buôn Ma Thuột - Sân bay Buôn Ma Thuột (BMV)',
    'Côn Đảo - Sân bay Côn Đảo (VCS)',
];

const DEFAULT_AIRLINES = [
    'Vietnam Airlines',
    'Vietjet Air',
    'Bamboo Airways',
    'Vietravel Airlines',
    'Pacific Airlines',
];

const normalizeVN = (str: string): string => {
    return str
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'd')
        .trim();
};

const AIRPORT_CODE_TO_CITY: Record<string, string> = {
    'HAN': 'Hà Nội (HAN)',
    'SGN': 'TP. Hồ Chí Minh (SGN)',
    'DAD': 'Đà Nẵng (DAD)',
    'CXR': 'Nha Trang (CXR)',
    'PQC': 'Phú Quốc (PQC)',
    'HPH': 'Hải Phòng (HPH)',
    'HUI': 'Huế (HUI)',
    'DLI': 'Đà Lạt (DLI)',
    'VCA': 'Cần Thơ (VCA)',
    'UIH': 'Quy Nhơn (UIH)',
    'VII': 'Vinh (VII)',
    'BMV': 'Buôn Ma Thuột (BMV)',
    'VCL': 'Chu Lai (VCL)',
    'PXU': 'Pleiku (PXU)',
    'VCS': 'Côn Đảo (VCS)',
    'VDH': 'Đồng Hới (VDH)',
    'VDO': 'Vân Đồn (VDO)',
};

const getAirportDisplay = (codeOrName?: string | null): string => {
    if (!codeOrName) return '';
    const upper = codeOrName.trim().toUpperCase();
    if (AIRPORT_CODE_TO_CITY[upper]) return AIRPORT_CODE_TO_CITY[upper];
    return codeOrName;
};

const matchAirportOption = (input?: string | null, options: string[] = []): string => {
    if (!input || !input.trim()) return '';
    const trimmed = input.trim();
    if (options.includes(trimmed)) return trimmed;

    // 1. Mã 3 ký tự (e.g. HAN, DAD)
    const matchCode = trimmed.match(/\(([A-Za-z]{3})\)/) || trimmed.match(/^[A-Za-z]{3}$/);
    if (matchCode) {
        const code = (matchCode[1] || matchCode[0]).toUpperCase();
        const found = options.find((opt) => opt.includes(`(${code})`) || opt.toUpperCase() === code);
        if (found) return found;
    }

    // 2. Tên thành phố không dấu hoặc có dấu
    const norm = normalizeVN(trimmed);
    const found = options.find((opt) => {
        const optNorm = normalizeVN(opt);
        return optNorm.includes(norm) || norm.includes(optNorm);
    });
    if (found) return found;

    return trimmed;
};

const initialFlightFilters: FlightFilterState = {
    departureAirport: '',
    arrivalAirport: '',
    departureDate: '',
    passengers: '1',
    airline: '',
    maxPrice: '',
    sort: 'departure_asc',
};

// (Đã thêm)
const formatCurrency = (val: number | string | null | undefined): string => {
    if (val === null || val === undefined) return '0 ₫';
    return new Intl.NumberFormat('vi-VN', {
        style: 'currency',
        currency: 'VND',
        maximumFractionDigits: 0,
    }).format(Number(val));
};

// (Đã thêm)
const formatTime = (isoString?: string | null): string => {
    if (!isoString) return '--:--';
    const date = new Date(isoString);
    return isNaN(date.getTime())
        ? '--:--'
        : date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
};

// (Đã thêm)
const formatDate = (isoString?: string | null): string => {
    if (!isoString) return 'Chưa cập nhật';
    const date = new Date(isoString);
    return isNaN(date.getTime())
        ? 'Chưa cập nhật'
        : date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

// (Đã thêm)
const calculateDuration = (startIso: string, endIso: string): string => {
    const start = new Date(startIso).getTime();
    const end = new Date(endIso).getTime();
    if (isNaN(start) || isNaN(end) || end <= start) return '2h 00m';

    const diffMinutes = Math.floor((end - start) / (1000 * 60));
    const hours = Math.floor(diffMinutes / 60);
    const minutes = diffMinutes % 60;
    return `${hours}h ${minutes < 10 ? '0' : ''}${minutes}m`;
};

function FlightsContent() {
    const searchParams = useSearchParams();
    const [flights, setFlights] = useState<FlightItem[]>([]);
    const [airports, setAirports] = useState<string[]>(DEFAULT_AIRPORTS);
    const [airlines, setAirlines] = useState<string[]>(DEFAULT_AIRLINES);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const limit = 8;
    const [isLoading, setIsLoading] = useState(true);
    const [errorMessage, setErrorMessage] = useState('');

    const initialFiltersFromUrl = useMemo((): FlightFilterState => {
        const rawDep = searchParams.get('departure_airport') || searchParams.get('departureAirport') || searchParams.get('from') || '';
        const rawArr = searchParams.get('arrival_airport') || searchParams.get('arrivalAirport') || searchParams.get('to') || '';

        return {
            departureAirport: matchAirportOption(rawDep, DEFAULT_AIRPORTS),
            arrivalAirport: matchAirportOption(rawArr, DEFAULT_AIRPORTS),
            departureDate: searchParams.get('departure_date') || searchParams.get('departureDate') || searchParams.get('date') || '',
            passengers: searchParams.get('passengers') || '1',
            airline: searchParams.get('airline') || '',
            maxPrice: searchParams.get('max_price') || searchParams.get('maxPrice') || '',
            sort: searchParams.get('sort') || 'departure_asc',
        };
    }, [searchParams]);

    const [formFilters, setFormFilters] = useState<FlightFilterState>(initialFiltersFromUrl);
    const [appliedFilters, setAppliedFilters] = useState<FlightFilterState>(initialFiltersFromUrl);

    // Đồng bộ lại bộ lọc khi URL query parameters thay đổi (click từ trang điểm đến hoặc trang chủ)
    useEffect(() => {
        // URL query parameters are an external input for these controlled form states.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setFormFilters(initialFiltersFromUrl);
        setAppliedFilters(initialFiltersFromUrl);
    }, [initialFiltersFromUrl]);

    // Tải danh sách sân bay và hãng hàng không
    useEffect(() => {
        let isCancelled = false;

        // (Đã thêm)
        const executeFetchOptions = async () => {
            try {
                const [airportsRes, airlinesRes] = await Promise.all([
                    fetch(`${API_URL}/api/v1/flights/airports`),
                    fetch(`${API_URL}/api/v1/flights/airlines`),
                ]);

                if (!isCancelled) {
                    if (airportsRes.ok) {
                        const data = await airportsRes.json();
                        if (data.status === 'success' && Array.isArray(data.airports) && data.airports.length > 0) {
                            const merged = Array.from(new Set([...data.airports, ...DEFAULT_AIRPORTS]));
                            const cleanOptions = merged.filter((ap) => ap.includes(' - ') || !merged.some((m) => m.includes(`(${ap})`)));
                            setAirports(cleanOptions);
                        }
                    }

                    if (airlinesRes.ok) {
                        const data = await airlinesRes.json();
                        if (data.status === 'success' && Array.isArray(data.airlines) && data.airlines.length > 0) {
                            setAirlines(Array.from(new Set([...data.airlines, ...DEFAULT_AIRLINES])));
                        }
                    }
                }
            } catch (err) {
                console.error('Lỗi khi tải danh sách sân bay/hãng bay:', err);
            }
        };

        executeFetchOptions();

        return () => {
            isCancelled = true;
        };
    }, []);

    // Tải danh sách chuyến bay
    useEffect(() => {
        let isCancelled = false;

        // (Đã thêm)
        const executeFetchFlights = async () => {
            try {
                const queryParams = new URLSearchParams({
                    page: String(page),
                    limit: String(limit),
                });

                if (appliedFilters.departureAirport) queryParams.set('departure_airport', appliedFilters.departureAirport);
                if (appliedFilters.arrivalAirport) queryParams.set('arrival_airport', appliedFilters.arrivalAirport);
                if (appliedFilters.departureDate) queryParams.set('departure_date', appliedFilters.departureDate);
                if (appliedFilters.passengers) queryParams.set('passengers', appliedFilters.passengers);
                if (appliedFilters.airline) queryParams.set('airline', appliedFilters.airline);
                if (appliedFilters.maxPrice) queryParams.set('max_price', appliedFilters.maxPrice);
                if (appliedFilters.sort) queryParams.set('sort', appliedFilters.sort);

                const res = await fetch(`${API_URL}/api/v1/flights?${queryParams.toString()}`);
                if (!res.ok) {
                    throw new Error(`Lỗi tải dữ liệu (${res.status})`);
                }
                const data = await res.json();
                if (!isCancelled) {
                    if (data.status === 'success') {
                        setFlights(data.flights || []);
                        setTotal(data.total || 0);
                        setErrorMessage('');
                    } else {
                        throw new Error(data.message || 'Không thể lấy danh sách chuyến bay');
                    }
                }
            } catch (err: unknown) {
                if (!isCancelled) {
                    const msg = err instanceof Error ? err.message : 'Lỗi kết nối máy chủ';
                    setErrorMessage(msg);
                    setFlights([]);
                    setTotal(0);
                }
            } finally {
                if (!isCancelled) {
                    setIsLoading(false);
                }
            }
        };

        executeFetchFlights();

        return () => {
            isCancelled = true;
        };
    }, [page, appliedFilters, limit]);

    // (Đã thêm)
    const handleFilterSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setPage(1);
        setAppliedFilters({ ...formFilters });
    };

    // (Đã thêm)
    const handleResetFilters = () => {
        setFormFilters(initialFlightFilters);
        setIsLoading(true);
        setPage(1);
        setAppliedFilters(initialFlightFilters);
    };

    const totalPages = Math.ceil(total / limit) || 1;
    const MAX_VISIBLE_PAGES = 23;

    const visiblePages = useMemo(() => {
        if (totalPages <= MAX_VISIBLE_PAGES) {
            return Array.from({ length: totalPages }, (_, i) => i + 1);
        }
        const half = Math.floor(MAX_VISIBLE_PAGES / 2);
        let start = Math.max(1, page - half);
        let end = start + MAX_VISIBLE_PAGES - 1;
        if (end > totalPages) {
            end = totalPages;
            start = Math.max(1, end - MAX_VISIBLE_PAGES + 1);
        }
        return Array.from({ length: end - start + 1 }, (_, i) => start + i);
    }, [page, totalPages]);

    const goToPage = (targetPage: number) => {
        const clamped = Math.min(totalPages, Math.max(1, targetPage));
        if (clamped === page) return;
        setIsLoading(true);
        setPage(clamped);
    };

    return (
        <div className="w-full min-h-screen bg-gray-50 pb-20">
            {/* Hero Header */}
            <section className="relative text-white pt-16 pb-32 md:pt-20 md:pb-40 px-6 overflow-hidden">
                <Image
                    src="/images/headers/flights-flipped.jpg"
                    alt="Chuyến bay trên bầu trời biển xanh"
                    fill
                    priority
                    quality={95}
                    className="object-cover object-[right_65%] opacity-100"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-black/65 via-black/25 to-transparent" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />

                <div className="max-w-7xl mx-auto relative z-10">
                    <h1 className="text-3xl md:text-5xl font-black uppercase tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)]">
                        Tìm Kiếm Vé Máy Bay Nội Địa
                    </h1>
                    <p className="mt-3 text-gray-100 text-sm md:text-base max-w-2xl drop-shadow-[0_1px_6px_rgba(0,0,0,0.8)] font-medium">
                        So sánh giá vé và lịch bay các hãng hàng không hàng đầu Việt Nam: Vietnam Airlines, Vietjet Air, Bamboo Airways, Vietravel Airlines, Pacific Airlines.
                    </p>
                </div>
            </section>

            {/* Flight Search Widget - ĐÈ LÊN ẢNH HERO */}
            <div className="max-w-7xl mx-auto px-6 -mt-14 md:-mt-16 relative z-20">
                <form
                    onSubmit={handleFilterSubmit}
                    className="bg-white p-6 border border-gray-200 shadow-2xl rounded-none flex flex-col gap-4"
                >
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                        {/* Sân bay đi */}
                        <div>
                            <label className="block text-xs font-black uppercase tracking-wider text-gray-600 mb-1">
                                Điểm khởi hành (Sân bay đi)
                            </label>
                            <select
                                value={formFilters.departureAirport}
                                onChange={(e) => setFormFilters({ ...formFilters, departureAirport: e.target.value })}
                                className="w-full px-3 py-2 text-sm border border-gray-300 focus:outline-none focus:border-black font-medium bg-white"
                            >
                                <option value="">Tất cả sân bay đi</option>
                                {airports.map((ap) => (
                                    <option key={ap} value={ap}>
                                        {ap}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Sân bay đến */}
                        <div>
                            <label className="block text-xs font-black uppercase tracking-wider text-gray-600 mb-1">
                                Điểm đến (Sân bay đến)
                            </label>
                            <select
                                value={formFilters.arrivalAirport}
                                onChange={(e) => setFormFilters({ ...formFilters, arrivalAirport: e.target.value })}
                                className="w-full px-3 py-2 text-sm border border-gray-300 focus:outline-none focus:border-black font-medium bg-white"
                            >
                                <option value="">Tất cả sân bay đến</option>
                                {airports.map((ap) => (
                                    <option key={ap} value={ap}>
                                        {ap}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Ngày bay */}
                        <div>
                            <label className="block text-xs font-black uppercase tracking-wider text-gray-600 mb-1">
                                Ngày cất cánh
                            </label>
                            <input
                                type="date"
                                value={formFilters.departureDate}
                                onChange={(e) => setFormFilters({ ...formFilters, departureDate: e.target.value })}
                                className="w-full px-3 py-2 text-sm border border-gray-300 focus:outline-none focus:border-black font-medium bg-white"
                            />
                        </div>

                        {/* Số hành khách */}
                        <div>
                            <label className="block text-xs font-black uppercase tracking-wider text-gray-600 mb-1">
                                Hành khách
                            </label>
                            <select
                                value={formFilters.passengers}
                                onChange={(e) => setFormFilters({ ...formFilters, passengers: e.target.value })}
                                className="w-full px-3 py-2 text-sm border border-gray-300 focus:outline-none focus:border-black font-medium bg-white"
                            >
                                <option value="1">1 Người lớn</option>
                                <option value="2">2 Hành khách</option>
                                <option value="3">3 Hành khách</option>
                                <option value="4">4 Hành khách</option>
                                <option value="5">5+ Hành khách</option>
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-2 border-t border-gray-100">
                        {/* Hãng hàng không */}
                        <div>
                            <label className="block text-xs font-black uppercase tracking-wider text-gray-600 mb-1">
                                Hãng hàng không
                            </label>
                            <select
                                value={formFilters.airline}
                                onChange={(e) => setFormFilters({ ...formFilters, airline: e.target.value })}
                                className="w-full px-3 py-2 text-sm border border-gray-300 focus:outline-none focus:border-black font-medium bg-white"
                            >
                                <option value="">Tất cả các hãng</option>
                                {airlines.map((al) => (
                                    <option key={al} value={al}>
                                        {al}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Sắp xếp */}
                        <div>
                            <label className="block text-xs font-black uppercase tracking-wider text-gray-600 mb-1">
                                Sắp xếp
                            </label>
                            <select
                                value={formFilters.sort}
                                onChange={(e) => setFormFilters({ ...formFilters, sort: e.target.value })}
                                className="w-full px-3 py-2 text-sm border border-gray-300 focus:outline-none focus:border-black font-medium bg-white"
                            >
                                <option value="departure_asc">Giờ cất cánh sớm nhất</option>
                                <option value="price_asc">Giá vé: Thấp đến cao</option>
                                <option value="price_desc">Giá vé: Cao đến thấp</option>
                            </select>
                        </div>

                        {/* Giá tối đa */}
                        <div>
                            <label className="block text-xs font-black uppercase tracking-wider text-gray-600 mb-1">
                                Giá vé tối đa (VNĐ)
                            </label>
                            <input
                                type="number"
                                placeholder="10.000.000"
                                value={formFilters.maxPrice}
                                onChange={(e) => setFormFilters({ ...formFilters, maxPrice: e.target.value })}
                                className="w-full px-3 py-2 text-sm border border-gray-300 focus:outline-none focus:border-black font-medium"
                            />
                        </div>

                        {/* Action buttons */}
                        <div className="flex items-end gap-2">
                            <button
                                type="submit"
                                className="flex-1 bg-black text-white hover:bg-gray-800 py-2.5 px-4 text-xs font-black uppercase tracking-wider transition-colors flex items-center justify-center gap-1.5"
                            >
                                <Filter className="w-4 h-4" />
                                Tìm Vé Bay
                            </button>
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                title="Đặt lại bộ lọc"
                                className="bg-gray-100 hover:bg-gray-200 text-gray-700 py-2.5 px-3 text-xs font-black uppercase transition-colors"
                            >
                                <RotateCcw className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                </form>
            </div>

            {/* Results Section */}
            <main className="max-w-7xl mx-auto px-6 mt-12">
                <div className="flex items-center justify-between mb-8 pb-4 border-b border-gray-200">
                    <p className="text-sm font-bold uppercase tracking-wider text-gray-700">
                        Tìm thấy <span className="text-black font-black">{total}</span> chuyến bay khả dụng
                    </p>
                    <span className="text-xs text-gray-500">Trang {page} / {totalPages}</span>
                </div>

                {errorMessage && (
                    <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 mb-8 text-sm">
                        {errorMessage}
                    </div>
                )}

                {/* Loading Skeleton */}
                {isLoading ? (
                    <div className="space-y-4">
                        {[1, 2, 3, 4].map((idx) => (
                            <div key={idx} className="bg-white border border-gray-200 p-6 animate-pulse">
                                <div className="flex justify-between items-center">
                                    <div className="h-6 bg-gray-200 w-1/4" />
                                    <div className="h-8 bg-gray-200 w-1/5" />
                                </div>
                            </div>
                        ))}
                    </div>
                ) : flights.length > 0 ? (
                    /* Flights List (Ticket Cards) */
                    <div className="space-y-4">
                        {flights.map((flight) => {
                            const airlineName = flight.planes?.airline || 'Vietnam Airlines';
                            const airlineInfo = getAirlineInfo(airlineName);
                            const planeModel = flight.planes?.model || airlineInfo.aircraftModel;
                            const durationText = calculateDuration(flight.departure_time, flight.arrival_time);

                            return (
                                <article
                                    key={flight.id}
                                    className="bg-white border border-gray-200 p-6 hover:shadow-lg transition-shadow duration-300"
                                >
                                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                                        {/* Airline & Plane Info */}
                                        <div className="flex items-center gap-4 min-w-[280px] sm:min-w-[320px]">
                                            <AirlineLogoBadge airlineName={airlineName} size="md" />
                                            <div>
                                                <h4 className="text-base font-black uppercase text-gray-900 leading-tight">
                                                    {airlineInfo.name}
                                                </h4>
                                                <div className="flex items-center gap-2 text-xs text-gray-500 font-bold mt-1">
                                                    <span>{flight.flight_number} · {planeModel}</span>
                                                    <span>·</span>
                                                    <span className="inline-flex items-center gap-1 text-gray-600 font-semibold text-[11px]">
                                                        <Luggage className="w-3.5 h-3.5 text-gray-400" /> 1 x 23 kg
                                                    </span>
                                                </div>
                                                <span className="text-[10px] font-medium text-gray-400 block mt-0.5">
                                                    {airlineInfo.slogan}
                                                </span>
                                            </div>
                                        </div>

                                        {/* Flight Timeline */}
                                        <div className="flex-1 flex items-center justify-between sm:justify-center sm:gap-12 text-center">
                                            {/* Departure */}
                                            <div className="text-left sm:text-right">
                                                <span className="text-2xl font-black text-gray-900 block">
                                                    {formatTime(flight.departure_time)}
                                                </span>
                                                <span className="text-xs font-bold text-gray-700 block uppercase">
                                                    {getAirportDisplay(flight.departure_airport)}
                                                </span>
                                                <span className="text-[10px] text-gray-400 block">
                                                    {formatDate(flight.departure_time)}
                                                </span>
                                            </div>

                                            {/* Duration & Connector */}
                                            <div className="px-4 flex flex-col items-center">
                                                <span className="text-[11px] font-bold text-gray-500 flex items-center gap-1 mb-1">
                                                    <Clock className="w-3 h-3" /> {durationText}
                                                </span>
                                                <div className="relative w-28 sm:w-36 flex items-center justify-center">
                                                    <div className="h-[2px] bg-gray-300 w-full" />
                                                    <Plane className="w-4 h-4 text-black absolute" />
                                                </div>
                                                <span className="text-[10px] font-bold uppercase text-green-700 mt-1">
                                                    Bay thẳng
                                                </span>
                                            </div>

                                            {/* Arrival */}
                                            <div className="text-right sm:text-left">
                                                <span className="text-2xl font-black text-gray-900 block">
                                                    {formatTime(flight.arrival_time)}
                                                </span>
                                                <span className="text-xs font-bold text-gray-700 block uppercase">
                                                    {getAirportDisplay(flight.arrival_airport)}
                                                </span>
                                                <span className="text-[10px] text-gray-400 block">
                                                    {formatDate(flight.arrival_time)}
                                                </span>
                                            </div>
                                        </div>

                                        {/* Price & Action */}
                                        <div className="flex lg:flex-col items-center lg:items-end justify-between border-t lg:border-t-0 border-gray-100 pt-4 lg:pt-0 min-w-[180px]">
                                            <div className="text-left lg:text-right">
                                                <span className="text-xs text-gray-400 font-bold block">Giá vé / khách</span>
                                                <span className="text-2xl font-black text-black">
                                                    {formatCurrency(flight.ticket_price)}
                                                </span>
                                                <span className="text-[11px] text-gray-500 flex items-center gap-1 mt-0.5">
                                                    <Armchair className="w-3.5 h-3.5" />
                                                    Còn {flight.available_seats} ghế
                                                </span>
                                            </div>

                                            <Link
                                                href={`/flights/${flight.id}`}
                                                className="mt-2 bg-black text-white hover:bg-gray-800 px-6 py-2.5 text-xs font-black uppercase tracking-wider transition-colors inline-flex items-center gap-1"
                                            >
                                                Chọn Vé <ArrowRight className="w-3.5 h-3.5" />
                                            </Link>
                                        </div>
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                ) : (
                    /* Empty State */
                    <div className="text-center py-20 bg-white border border-gray-200 px-4">
                        <Plane className="w-12 h-12 mx-auto text-gray-300 mb-3" />
                        <h3 className="text-lg font-black uppercase tracking-wider text-gray-800">
                            Không tìm thấy chuyến bay phù hợp
                        </h3>
                        <p className="text-sm text-gray-500 mt-1 max-w-md mx-auto">
                            Hiện không có chuyến bay nào khớp với hành trình hoặc tiêu chí lọc của bạn.
                        </p>
                        <button
                            type="button"
                            onClick={handleResetFilters}
                            className="mt-6 inline-flex items-center gap-2 bg-black text-white px-6 py-2.5 text-xs font-black uppercase tracking-wider hover:bg-gray-800 transition-colors"
                        >
                            <RotateCcw className="w-4 h-4" />
                            Xóa bộ lọc
                        </button>
                    </div>
                )}

                {/* Pagination (Giới hạn tối đa 23 ô số trang mỗi lần, trượt theo trang hiện tại & wrap gọn trên màn nhỏ) */}
                {totalPages > 1 && (
                    <div className="mt-12 flex flex-col items-center gap-3">
                        <div className="flex flex-wrap items-center justify-center gap-1 max-w-full">
                            {totalPages > MAX_VISIBLE_PAGES && (
                                <button
                                    type="button"
                                    disabled={page <= 1}
                                    onClick={() => goToPage(1)}
                                    title="Trang đầu"
                                    aria-label="Trang đầu"
                                    className="w-9 h-9 shrink-0 border border-gray-300 bg-white text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-100 transition-colors flex items-center justify-center cursor-pointer"
                                >
                                    <ChevronsLeft className="w-4 h-4" />
                                </button>
                            )}

                            <button
                                type="button"
                                disabled={page <= 1}
                                onClick={() => goToPage(page - 1)}
                                className="h-9 px-3 shrink-0 border border-gray-300 bg-white text-xs font-bold uppercase tracking-wider disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-100 transition-colors flex items-center gap-1 cursor-pointer"
                            >
                                <ChevronLeft className="w-4 h-4" /> Trước
                            </button>

                            {visiblePages.map((p) => (
                                <button
                                    key={p}
                                    type="button"
                                    onClick={() => goToPage(p)}
                                    className={`min-w-9 h-9 px-1.5 shrink-0 border text-xs font-black transition-colors cursor-pointer ${
                                        page === p
                                            ? 'bg-black text-white border-black'
                                            : 'bg-white text-gray-800 border-gray-300 hover:bg-gray-100'
                                    }`}
                                >
                                    {p}
                                </button>
                            ))}

                            <button
                                type="button"
                                disabled={page >= totalPages}
                                onClick={() => goToPage(page + 1)}
                                className="h-9 px-3 shrink-0 border border-gray-300 bg-white text-xs font-bold uppercase tracking-wider disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-100 transition-colors flex items-center gap-1 cursor-pointer"
                            >
                                Sau <ChevronRight className="w-4 h-4" />
                            </button>

                            {totalPages > MAX_VISIBLE_PAGES && (
                                <button
                                    type="button"
                                    disabled={page >= totalPages}
                                    onClick={() => goToPage(totalPages)}
                                    title={`Trang cuối (${totalPages})`}
                                    aria-label="Trang cuối"
                                    className="w-9 h-9 shrink-0 border border-gray-300 bg-white text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-100 transition-colors flex items-center justify-center cursor-pointer"
                                >
                                    <ChevronsRight className="w-4 h-4" />
                                </button>
                            )}
                        </div>

                        <span className="text-xs font-medium text-gray-500">
                            Đang xem trang <strong className="text-black">{page}</strong> / {totalPages}
                        </span>
                    </div>
                )}
            </main>
        </div>
    );
}

function FlightsContentWrapper() {
    const searchParams = useSearchParams();
    return <FlightsContent key={searchParams.toString()} />;
}

export default function FlightsPage() {
    return (
        <Suspense fallback={<div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center text-xs font-black uppercase tracking-widest text-gray-500">Đang tải danh sách chuyến bay...</div>}>
            <FlightsContentWrapper />
        </Suspense>
    );
}
