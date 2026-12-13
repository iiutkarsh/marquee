import { useState } from 'react';
import { Calendar, Ticket } from 'lucide-react';
import {
  api,
  ApiError,
  formatEventDate,
  formatEventTime,
  formatPrice,
  isEventStarted,
} from '../lib/api';
import type { AuthUser, BookingItem, EventItem } from '../types';
import { EventImage } from './EventImage';

interface MyBookingsPageProps {
  user: AuthUser | null;
  token: string | null;
  bookings: BookingItem[];
  loading: boolean;
  onOpenAuth: () => void;
  onBrowseEvents: () => void;
  onCancelled: (booking: BookingItem, updatedEvent: EventItem) => void;
}

type BookingFilter = 'all' | 'upcoming' | 'cancelled' | 'past';

export function MyBookingsPage({
  user,
  token,
  bookings,
  loading,
  onOpenAuth,
  onBrowseEvents,
  onCancelled,
}: MyBookingsPageProps) {
  const [filter, setFilter] = useState<BookingFilter>('all');
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!user || !token) {
    return (
      <section className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <Ticket className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
          <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">
            Sign in to view your bookings
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Your confirmed tickets, reference codes, and cancellation options are tied to your attendee account.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
            >
              Sign In or Register
            </button>
            <button
              type="button"
              onClick={onBrowseEvents}
              className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50"
            >
              Browse Events
            </button>
          </div>
        </div>
      </section>
    );
  }

  const filteredBookings = bookings.filter((b) => {
    const started = isEventStarted(b.eventDateTime);
    if (filter === 'upcoming') return b.status === 'confirmed' && !started;
    if (filter === 'cancelled') return b.status === 'cancelled';
    if (filter === 'past') return b.status === 'confirmed' && started;
    return true;
  });

  async function handleCancel(bookingId: number) {
    if (!token) return;
    setError(null);
    setCancellingId(bookingId);
    try {
      const res = await api.cancelBooking(token, bookingId);
      setConfirmCancelId(null);
      onCancelled(res.booking, res.event);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to cancel booking.');
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Attendee account <span aria-hidden="true">·</span> {user.email}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900">
            My Bookings
          </h1>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'upcoming', label: 'Upcoming' },
              { id: 'past', label: 'Past' },
              { id: 'cancelled', label: 'Cancelled' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-8 space-y-4">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white"
            />
          ))}
        </div>
      ) : filteredBookings.length === 0 ? (
        <div className="mt-8 rounded-xl border border-slate-200 bg-white p-12 text-center">
          <Calendar className="mx-auto h-9 w-9 text-slate-400" aria-hidden="true" />
          <h2 className="mt-4 font-display text-xl font-semibold text-slate-900">
            {bookings.length === 0 ? 'No bookings yet' : 'No bookings match this filter'}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            {bookings.length === 0
              ? 'Explore upcoming concerts, conferences, sports, and theatre shows to reserve your seats.'
              : 'Try switching filters to view your other reservations.'}
          </p>
          {bookings.length === 0 && (
            <button
              type="button"
              onClick={onBrowseEvents}
              className="mt-6 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
            >
              Explore Upcoming Events
            </button>
          )}
        </div>
      ) : (
        <div className="mt-8 space-y-4">
          {filteredBookings.map((booking) => {
            const started = isEventStarted(booking.eventDateTime);
            const statusText =
              booking.status === 'cancelled'
                ? 'Cancelled'
                : started
                  ? 'Event started'
                  : 'Confirmed';

            const statusColorClass =
              booking.status === 'cancelled'
                ? 'text-slate-500'
                : started
                  ? 'text-slate-600'
                  : 'text-emerald-700';

            const isConfirming = confirmCancelId === booking.id;
            const isBusy = cancellingId === booking.id;

            return (
              <article
                key={booking.id}
                className="flex flex-col justify-between gap-5 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="h-24 w-full shrink-0 overflow-hidden rounded-lg bg-slate-100 sm:w-36">
                    <EventImage
                      src={booking.eventImageUrl}
                      alt={booking.eventName}
                      category={booking.eventCategory}
                      venue={booking.eventVenue}
                      className="h-full w-full object-cover"
                    />
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-medium text-slate-700 tabular-nums">
                        {booking.bookingCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{booking.eventCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{booking.eventCategory}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${statusColorClass}`}>{statusText}</span>
                    </div>

                    <h2 className="mt-1 font-display text-lg font-bold text-slate-900">
                      {booking.eventName}
                    </h2>

                    <p className="mt-1 text-sm text-slate-600">
                      {formatEventDate(booking.eventDateTime)} at{' '}
                      {formatEventTime(booking.eventDateTime)} <span aria-hidden="true">·</span>{' '}
                      {booking.eventVenue}, {booking.eventLocation}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                  <div className="text-left sm:text-right">
                    <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
                      {formatPrice(booking.totalPriceCents)}
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'}
                    </p>
                  </div>

                  {booking.cancellable ? (
                    isConfirming ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmCancelId(null)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Keep
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleCancel(booking.id)}
                          className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {isBusy ? 'Cancelling...' : 'Confirm Cancel'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmCancelId(booking.id)}
                        className="rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    )
                  ) : (
                    <span className="text-xs font-medium text-slate-400 whitespace-nowrap">
                      {booking.status === 'cancelled'
                        ? 'Seats released'
                        : 'Cancellation closed'}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
