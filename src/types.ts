export type UserRole = 'user' | 'admin';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
}

export interface AdminStatus {
  adminConfiguredByEnv: boolean;
  hasClaimedAdmin: boolean;
  googleOAuthConfigured?: boolean;
}

export interface EventItem {
  id: number;
  eventCode: string;
  name: string;
  category: string;
  venue: string;
  location: string;
  dateTime: string;
  endsAt: string;
  priceCents: number;
  totalSeats: number;
  seatsAvailable: number;
  description: string;
  imageUrl: string;
  createdAt: string;
}

export type BookingStatus = 'confirmed' | 'cancelled';

export interface BookingItem {
  id: number;
  bookingCode: string;
  userId: number;
  eventId: number;
  tickets: number;
  totalPriceCents: number;
  status: BookingStatus;
  bookedAt: string;
  cancelledAt: string | null;
  eventCode: string;
  eventName: string;
  eventCategory: string;
  eventVenue: string;
  eventLocation: string;
  eventDateTime: string;
  eventEndsAt: string;
  eventImageUrl: string;
  cancellable: boolean;
}

export interface EventPayload {
  eventCode: string;
  name: string;
  category: string;
  venue: string;
  location: string;
  dateTime: string;
  endsAt: string;
  priceCents: number;
  totalSeats: number;
  description: string;
  imageUrl: string;
}
