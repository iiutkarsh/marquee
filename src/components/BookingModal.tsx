import { useEffect, useState } from 'react';
import { CheckCircle2, Minus, Plus, X } from 'lucide-react';
import {
  api,
  ApiError,
  formatEventDate,
  formatEventTime,
  formatPrice,
  isEventSoldOut,
  isEventStarted,
} from '../lib/api';
import type { AuthUser, BookingItem, EventItem } from '../types';

interface BookingModalProps {
  event: EventItem | null;
  token: string | null;
  user: AuthUser | null;
  onClose: () => void;
  onRequireAuth: () => void;
  onBooked: (booking: BookingItem, updatedEvent: EventItem) => void;
  onViewBookings: () => void;
}

export function BookingModal({
  event,
  token,
  user,
  onClose,
  onRequireAuth,
  onBooked,
  onViewBookings,
}: BookingModalProps) {
  const [tickets, setTickets] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<BookingItem | null>(null);

  useEffect(() => {
    setTickets(1);
    setError(null);
    setConfirmedBooking(null);
  }, [event?.id]);

  if (!event) return null;

  const started = isEventStarted(event.dateTime);
  const soldOut = isEventSoldOut(event.seatsAvailable);
  const maxTickets = Math.max(1, Math.min(20, event.seatsAvailable));
  const unavailable = started || soldOut;

  async function handleConfirm() {
    if (!event) return;
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.bookTickets(token, event.id, tickets);
      setConfirmedBooking(res.booking);
      onBooked(res.booking, res.event);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to complete your booking.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">
              <span className="font-mono text-slate-700">{event.eventCode}</span>{' '}
              <span aria-hidden="true">·</span> {event.category}{' '}
              <span aria-hidden="true">·</span> {event.venue}
            </p>
            <h2 id="booking-modal-title" className="mt-1 font-display text-2xl font-bold text-slate-900">
              {confirmedBooking ? 'Reservation confirmed' : event.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking dialog"
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {confirmedBooking ? (
          <div className="mt-6 space-y-6">
            <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 text-emerald-950">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
              <div className="text-sm">
                <p className="font-semibold">
                  Booking {confirmedBooking.bookingCode} is confirmed
                </p>
                <p className="mt-1 text-emerald-800">
                  Reserved {confirmedBooking.tickets}{' '}
                  {confirmedBooking.tickets === 1 ? 'ticket' : 'tickets'} for {event.name}.
                </p>
              </div>
            </div>

            <dl className="divide-y divide-slate-200 border-y border-slate-200 text-sm">
              <div className="flex items-center justify-between py-3">
                <dt className="text-slate-500">Booking reference</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {confirmedBooking.bookingCode}
                </dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-slate-500">Event code</dt>
                <dd className="font-mono font-medium text-slate-900">{event.eventCode}</dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-slate-500">Date &amp; time</dt>
                <dd className="text-slate-900 tabular-nums">
                  {formatEventDate(event.dateTime)} · {formatEventTime(event.dateTime)}
                </dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-slate-500">Total paid</dt>
                <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatPrice(confirmedBooking.totalPriceCents)}
                </dd>
              </div>
            </dl>

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50"
              >
                Continue Browsing
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewBookings();
                }}
                className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
              >
                View My Bookings
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            <div className="border-y border-slate-200 py-4 text-sm text-slate-600">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {formatEventDate(event.dateTime)} <span aria-hidden="true">·</span>{' '}
                  {formatEventTime(event.dateTime)}
                </span>
                <span className="font-mono text-xs text-slate-700 tabular-nums">
                  {soldOut
                    ? '0 seats remaining'
                    : `${event.seatsAvailable} of ${event.totalSeats} seats left`}
                </span>
              </div>
              <p className="mt-1 text-slate-500">{event.location}</p>
            </div>

            {user?.id === 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                You are signed in with a passcode-only admin session. Register or sign in with an attendee account to place personal ticket bookings.
              </div>
            )}

            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">Ticket quantity</p>
                <p className="text-xs text-slate-500 tabular-nums">
                  {formatPrice(event.priceCents)} per ticket · Max {maxTickets} per order
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={unavailable || tickets <= 1}
                  onClick={() => setTickets((q) => Math.max(1, q - 1))}
                  aria-label="Decrease ticket quantity"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-900 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={maxTickets}
                  disabled={unavailable}
                  value={tickets}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!Number.isNaN(val)) {
                      setTickets(Math.min(maxTickets, Math.max(1, val)));
                    }
                  }}
                  aria-label="Number of tickets"
                  className="h-10 w-16 rounded-lg border border-slate-300 bg-white text-center font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <button
                  type="button"
                  disabled={unavailable || tickets >= maxTickets}
                  onClick={() => setTickets((q) => Math.min(maxTickets, q + 1))}
                  aria-label="Increase ticket quantity"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-900 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3.5">
              <span className="text-sm font-medium text-slate-700">Order total</span>
              <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatPrice(event.priceCents * tickets)}
              </span>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                {error}
              </div>
            )}

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={unavailable || submitting || user?.id === 0}
                onClick={handleConfirm}
                className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
              >
                {started
                  ? 'Event Has Started'
                  : soldOut
                    ? 'Sold Out'
                    : !user
                      ? 'Sign In to Book'
                      : submitting
                        ? 'Booking...'
                        : `Confirm ${tickets} ${tickets === 1 ? 'Ticket' : 'Tickets'}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
