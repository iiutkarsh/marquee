import { Calendar, MapPin, Users, X } from 'lucide-react';
import {
  formatEventDate,
  formatEventTime,
  formatPrice,
  isEventSoldOut,
  isEventStarted,
} from '../lib/api';
import type { EventItem } from '../types';
import { EventImage } from './EventImage';

interface EventDetailModalProps {
  event: EventItem | null;
  onClose: () => void;
  onBook: (event: EventItem) => void;
}

export function EventDetailModal({ event, onClose, onBook }: EventDetailModalProps) {
  if (!event) return null;

  const started = isEventStarted(event.dateTime);
  const soldOut = isEventSoldOut(event.seatsAvailable);
  const disabled = started || soldOut;
  const percentFilled = Math.round(
    ((event.totalSeats - event.seatsAvailable) / Math.max(1, event.totalSeats)) * 100
  );

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-detail-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="relative aspect-16/9 w-full overflow-hidden bg-slate-900">
          <EventImage
            src={event.imageUrl}
            alt={event.name}
            category={event.category}
            venue={event.venue}
            className="h-full w-full object-cover"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close event details"
            className="absolute top-4 right-4 rounded-lg bg-white/95 p-2 text-slate-800 shadow-sm transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
            <span className="font-mono text-slate-700">{event.eventCode}</span>
            <span aria-hidden="true">·</span>
            <span>{event.category}</span>
            <span aria-hidden="true">·</span>
            <span>{event.venue}</span>
            <span aria-hidden="true">·</span>
            <span>{event.location}</span>
          </div>

          <h2 id="event-detail-title" className="mt-2 font-display text-2xl font-bold text-slate-900 sm:text-3xl">
            {event.name}
          </h2>

          <p className="mt-4 text-base leading-relaxed text-slate-600">{event.description}</p>

          <div className="mt-6 grid grid-cols-1 gap-4 border-y border-slate-200 py-5 sm:grid-cols-3">
            <div className="flex items-start gap-2.5">
              <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <div className="text-sm">
                <p className="font-medium text-slate-900">{formatEventDate(event.dateTime)}</p>
                <p className="text-slate-500 tabular-nums">
                  {formatEventTime(event.dateTime)} – {formatEventTime(event.endsAt)}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <div className="text-sm">
                <p className="font-medium text-slate-900">{event.venue}</p>
                <p className="text-slate-500">{event.location}</p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <div className="w-full text-sm">
                <p className="font-medium text-slate-900 tabular-nums">
                  {soldOut ? 'Sold out' : `${event.seatsAvailable} seats left`}
                </p>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full ${soldOut ? 'bg-red-600' : 'bg-blue-600'}`}
                    style={{ width: `${Math.min(100, percentFilled)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500">Standard admission</p>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {formatPrice(event.priceCents)}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  onClose();
                  onBook(event);
                }}
                className="rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
              >
                {started ? 'Event Started' : soldOut ? 'Sold Out' : 'Book Tickets'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
