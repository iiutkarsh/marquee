import type { AdminStatus, AuthUser, BookingItem, EventItem, EventPayload } from '../types';

export const EVENT_CATEGORIES = [
  'All',
  'Concert',
  'Conference',
  'Sports',
  'Theatre',
  'Exhibition',
] as const;

export const VENUE_PHOTO_PRESETS = [
  {
    label: 'Acoustic Concert Hall',
    url: '/src/assets/images/hero_auditorium_hall_1797103669617.jpg',
  },
  {
    label: 'Chamber Jazz Stage',
    url: '/src/assets/images/event_chamber_music_1797103669659.jpg',
  },
  {
    label: 'Architectural Symposium Theater',
    url: '/src/assets/images/event_design_summit_1797103669730.jpg',
  },
  {
    label: 'Contemporary Gallery Atrium',
    url: '/src/assets/images/event_gallery_night_1797103670434.jpg',
  },
  {
    label: 'Art-House Cinema Room',
    url: '/src/assets/images/event_film_premiere_1797103670404.jpg',
  },
  {
    label: 'Culinary Tasting Table',
    url: '/src/assets/images/event_culinary_table_1797103670303.jpg',
  },
  {
    label: 'Architectural Typographic Poster',
    url: 'poster:stagecraft',
  },
] as const;

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string; detail?: string } & T;
  if (!res.ok) {
    throw new ApiError(data.error || data.detail || `Request failed (${res.status})`, res.status);
  }
  return data;
}

export const api = {
  getAdminStatus: () => request<AdminStatus>('/api/auth/admin-status'),

  getGoogleAuthUrl: (role: 'user' | 'admin' = 'user') =>
    request<{ url: string }>(`/api/auth/google/url?role=${encodeURIComponent(role)}`),

  getOAuthSession: () =>
    request<{ authenticated: boolean; token?: string; user?: AuthUser }>('/api/auth/session'),

  logoutSession: () =>
    request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  register: (payload: { name: string; email: string; password: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: payload,
    }),

  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: payload,
    }),

  claimAdmin: (payload: { name: string; email: string; password: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/claim-admin', {
      method: 'POST',
      body: payload,
    }),

  adminLogin: (payload: { email?: string; password?: string; passcode?: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/admin-login', {
      method: 'POST',
      body: payload,
    }),

  getEvents: () => request<{ events: EventItem[] }>('/api/events'),

  searchEvents: (params: {
    q?: string;
    venue?: string;
    category?: string;
    startDate?: string;
    endDate?: string;
    minPrice?: string;
    maxPrice?: string;
    timing?: 'upcoming' | 'past' | 'all';
    availableOnly?: boolean;
    sort?: string;
  }) => {
    const searchParams = new URLSearchParams();
    if (params.q) searchParams.set('q', params.q);
    if (params.venue) searchParams.set('venue', params.venue);
    if (params.category && params.category !== 'All') searchParams.set('category', params.category);
    if (params.startDate) searchParams.set('startDate', params.startDate);
    if (params.endDate) searchParams.set('endDate', params.endDate);
    if (params.minPrice) searchParams.set('minPrice', params.minPrice);
    if (params.maxPrice) searchParams.set('maxPrice', params.maxPrice);
    if (params.timing) searchParams.set('timing', params.timing);
    if (params.availableOnly) searchParams.set('availableOnly', 'true');
    if (params.sort) searchParams.set('sort', params.sort);
    const qs = searchParams.toString();
    return request<{ events: EventItem[] }>(`/api/events/search${qs ? `?${qs}` : ''}`);
  },

  createEvent: (token: string, payload: EventPayload) =>
    request<{ event: EventItem }>('/api/events', {
      method: 'POST',
      token,
      body: payload,
    }),

  updateEvent: (token: string, eventId: number, payload: EventPayload) =>
    request<{ event: EventItem }>(`/api/events/${eventId}`, {
      method: 'PUT',
      token,
      body: payload,
    }),

  deleteEvent: (token: string, eventId: number) =>
    request<{ deletedId: number }>(`/api/events/${eventId}`, {
      method: 'DELETE',
      token,
    }),

  addSeats: (token: string, eventId: number, seats: number) =>
    request<{ event: EventItem }>(`/api/events/${eventId}/add-seats`, {
      method: 'POST',
      token,
      body: { seats },
    }),

  getMyBookings: (token: string) =>
    request<{ bookings: BookingItem[] }>('/api/bookings/me', {
      token,
    }),

  bookTickets: (token: string, eventId: number, tickets: number) =>
    request<{ booking: BookingItem; event: EventItem }>(`/api/events/${eventId}/book`, {
      method: 'POST',
      token,
      body: { tickets },
    }),

  cancelBooking: (token: string, bookingId: number) =>
    request<{ booking: BookingItem; event: EventItem }>(`/api/bookings/${bookingId}/cancel`, {
      method: 'POST',
      token,
    }),
};

export function formatPrice(cents: number): string {
  if (cents === 0) return 'Free';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatEventDate(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatEventTime(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function isEventStarted(dateTime: string): boolean {
  return new Date(dateTime).getTime() <= Date.now();
}

export function isEventSoldOut(seatsAvailable: number): boolean {
  return seatsAvailable <= 0;
}

export function toLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
