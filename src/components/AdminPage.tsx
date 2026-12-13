import { useEffect, useState, type FormEvent } from 'react';
import { Lock, Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react';
import {
  api,
  ApiError,
  EVENT_CATEGORIES,
  formatEventDate,
  formatEventTime,
  formatPrice,
  isEventStarted,
  toLocalDateTimeInput,
  VENUE_PHOTO_PRESETS,
} from '../lib/api';
import type { AdminStatus, AuthUser, EventItem, EventPayload } from '../types';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AdminPageProps {
  user: AuthUser | null;
  token: string | null;
  events: EventItem[];
  onAuthSuccess: (token: string, user: AuthUser) => void;
  onEventCreated: (ev: EventItem) => void;
  onEventUpdated: (ev: EventItem) => void;
  onEventDeleted: (eventId: number) => void;
  onNotify: (message: string) => void;
}

interface EventFormState {
  eventCode: string;
  name: string;
  category: string;
  venue: string;
  location: string;
  dateTime: string;
  endsAt: string;
  priceDollars: string;
  totalSeats: string;
  description: string;
  imageUrl: string;
}

function getDefaultFormState(): EventFormState {
  const start = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7);
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 1000 * 60 * 60 * 2.5);
  return {
    eventCode: '',
    name: '',
    category: 'Concert',
    venue: '',
    location: '',
    dateTime: toLocalDateTimeInput(start.toISOString()),
    endsAt: toLocalDateTimeInput(end.toISOString()),
    priceDollars: '45.00',
    totalSeats: '100',
    description: '',
    imageUrl: VENUE_PHOTO_PRESETS[0].url,
  };
}

export function AdminPage({
  user,
  token,
  events,
  onAuthSuccess,
  onEventCreated,
  onEventUpdated,
  onEventDeleted,
  onNotify,
}: AdminPageProps) {
  const [adminStatus, setAdminStatus] = useState<AdminStatus | null>(null);
  const [claimName, setClaimName] = useState('');
  const [claimEmail, setClaimEmail] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginPasscode, setLoginPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [formState, setFormState] = useState<EventFormState>(getDefaultFormState());
  const [formError, setFormError] = useState<string | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);

  const [seatModalEvent, setSeatModalEvent] = useState<EventItem | null>(null);
  const [seatsToAdd, setSeatsToAdd] = useState('50');
  const [seatError, setSeatError] = useState<string | null>(null);
  const [seatSubmitting, setSeatSubmitting] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  useEffect(() => {
    if (user?.role === 'admin') return;
    api
      .getAdminStatus()
      .then(setAdminStatus)
      .catch(() => setAdminStatus(null));
  }, [user?.role]);

  async function handleAdminAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      const isFirstRun =
        adminStatus !== null && !adminStatus.adminConfiguredByEnv && !adminStatus.hasClaimedAdmin;

      if (isFirstRun) {
        const res = await api.claimAdmin({
          name: claimName,
          email: claimEmail,
          password: claimPassword,
        });
        onAuthSuccess(res.token, res.user);
        onNotify('Administrator account claimed and signed in.');
      } else if (adminStatus?.adminConfiguredByEnv) {
        const res = await api.adminLogin({ passcode: loginPasscode });
        onAuthSuccess(res.token, res.user);
        onNotify('Signed in as administrator.');
      } else {
        const res = await api.adminLogin({ email: loginEmail, password: loginPassword });
        onAuthSuccess(res.token, res.user);
        onNotify('Signed in as administrator.');
      }
    } catch (err) {
      setAuthError(err instanceof ApiError ? err.message : 'Unable to sign in as administrator.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  if (!user || !token || user.role !== 'admin') {
    const isFirstRun =
      adminStatus !== null && !adminStatus.adminConfiguredByEnv && !adminStatus.hasClaimedAdmin;

    return (
      <section className="mx-auto max-w-lg px-4 py-16 sm:px-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900">
                {isFirstRun ? 'Claim Admin Access' : 'Administrator Studio'}
              </h1>
              <p className="text-xs text-slate-500">
                {isFirstRun
                  ? 'One-time setup for event & venue seat management'
                  : 'Restricted to box office administrators'}
              </p>
            </div>
          </div>

          {user && user.role !== 'admin' && (
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
              Signed in as <span className="font-medium text-slate-900">{user.email}</span> (attendee). Sign in with administrator credentials below to switch roles.
            </div>
          )}

          {!adminStatus?.adminConfiguredByEnv && (
            <div className="mt-6">
              <GoogleSignInButton
                role="admin"
                configured={adminStatus?.googleOAuthConfigured}
                label={isFirstRun ? 'Claim admin access with Google' : 'Sign in as admin with Google'}
                onSuccess={(nextToken, nextUser) => {
                  onAuthSuccess(nextToken, nextUser);
                  onNotify('Signed in as administrator with Google.');
                }}
                onError={(msg) => setAuthError(msg || null)}
              />
              <div className="relative my-5">
                <div className="absolute inset-0 flex items-center" aria-hidden="true">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-3 text-slate-400">or use administrator email</span>
                </div>
              </div>
            </div>
          )}

          <form
            onSubmit={handleAdminAuthSubmit}
            className={`${adminStatus?.adminConfiguredByEnv ? 'mt-6' : ''} space-y-4`}
          >
            {isFirstRun ? (
              <>
                <div>
                  <label htmlFor="admin-claim-name" className="block text-sm font-medium text-slate-700">
                    Administrator name
                  </label>
                  <input
                    id="admin-claim-name"
                    type="text"
                    required
                    minLength={2}
                    value={claimName}
                    onChange={(e) => setClaimName(e.target.value)}
                    placeholder="Jordan Ellis"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
                <div>
                  <label htmlFor="admin-claim-email" className="block text-sm font-medium text-slate-700">
                    Administrator email
                  </label>
                  <input
                    id="admin-claim-email"
                    type="email"
                    required
                    value={claimEmail}
                    onChange={(e) => setClaimEmail(e.target.value)}
                    placeholder="admin@marquee.org"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
                <div>
                  <label htmlFor="admin-claim-password" className="block text-sm font-medium text-slate-700">
                    Password
                  </label>
                  <input
                    id="admin-claim-password"
                    type="password"
                    required
                    minLength={8}
                    value={claimPassword}
                    onChange={(e) => setClaimPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
              </>
            ) : adminStatus?.adminConfiguredByEnv ? (
              <div>
                <label htmlFor="admin-env-passcode" className="block text-sm font-medium text-slate-700">
                  Administrator passcode
                </label>
                <input
                  id="admin-env-passcode"
                  type="password"
                  required
                  value={loginPasscode}
                  onChange={(e) => setLoginPasscode(e.target.value)}
                  placeholder="Enter configured passcode"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor="admin-login-email" className="block text-sm font-medium text-slate-700">
                    Administrator email
                  </label>
                  <input
                    id="admin-login-email"
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="admin@marquee.org"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
                <div>
                  <label htmlFor="admin-login-password" className="block text-sm font-medium text-slate-700">
                    Password
                  </label>
                  <input
                    id="admin-login-password"
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter administrator password"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
              </>
            )}

            {authError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:bg-slate-300"
            >
              {authSubmitting
                ? 'Verifying...'
                : isFirstRun
                  ? 'Claim Administrator Role'
                  : 'Sign In to Admin Studio'}
            </button>
          </form>
        </div>
      </section>
    );
  }

  function openCreateModal() {
    setEditingEvent(null);
    setFormState(getDefaultFormState());
    setFormError(null);
    setEditorOpen(true);
  }

  function openEditModal(ev: EventItem) {
    setEditingEvent(ev);
    setFormState({
      eventCode: ev.eventCode,
      name: ev.name,
      category: ev.category,
      venue: ev.venue,
      location: ev.location,
      dateTime: toLocalDateTimeInput(ev.dateTime),
      endsAt: toLocalDateTimeInput(ev.endsAt),
      priceDollars: (ev.priceCents / 100).toFixed(2),
      totalSeats: String(ev.totalSeats),
      description: ev.description,
      imageUrl: ev.imageUrl,
    });
    setFormError(null);
    setEditorOpen(true);
  }

  async function handleEventSubmit(e: FormEvent) {
    e.preventDefault();
    if (!token) return;
    setFormError(null);

    const parsedPrice = Math.round(Number(formState.priceDollars) * 100);
    const parsedSeats = Number(formState.totalSeats);
    const startDate = new Date(formState.dateTime);
    const endDate = new Date(formState.endsAt);

    if (Number.isNaN(parsedPrice) || parsedPrice < 0) {
      setFormError('Please enter a valid non-negative ticket price.');
      return;
    }
    if (!Number.isInteger(parsedSeats) || parsedSeats < 1) {
      setFormError('Total seats must be a positive whole number.');
      return;
    }
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      setFormError('Please provide valid start and end dates.');
      return;
    }
    if (endDate <= startDate) {
      setFormError('End time must be after the start time.');
      return;
    }

    const payload: EventPayload = {
      eventCode: formState.eventCode.trim().toUpperCase(),
      name: formState.name.trim(),
      category: formState.category,
      venue: formState.venue.trim(),
      location: formState.location.trim(),
      dateTime: startDate.toISOString(),
      endsAt: endDate.toISOString(),
      priceCents: parsedPrice,
      totalSeats: parsedSeats,
      description: formState.description.trim(),
      imageUrl: formState.imageUrl.trim(),
    };

    setFormSubmitting(true);
    try {
      if (editingEvent) {
        const res = await api.updateEvent(token, editingEvent.id, payload);
        onEventUpdated(res.event);
        onNotify(`Updated "${res.event.name}".`);
      } else {
        const res = await api.createEvent(token, payload);
        onEventCreated(res.event);
        onNotify(`Published "${res.event.name}" (${res.event.eventCode}).`);
      }
      setEditorOpen(false);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Unable to save event.');
    } finally {
      setFormSubmitting(false);
    }
  }

  async function handleAddSeatsSubmit(e: FormEvent) {
    e.preventDefault();
    if (!token || !seatModalEvent) return;
    setSeatError(null);
    const amount = Number(seatsToAdd);
    if (!Number.isInteger(amount) || amount < 1) {
      setSeatError('Enter a positive whole number of seats to add.');
      return;
    }
    setSeatSubmitting(true);
    try {
      const res = await api.addSeats(token, seatModalEvent.id, amount);
      onEventUpdated(res.event);
      onNotify(`Added ${amount} seats to "${res.event.name}".`);
      setSeatModalEvent(null);
    } catch (err) {
      setSeatError(err instanceof ApiError ? err.message : 'Unable to add seats.');
    } finally {
      setSeatSubmitting(false);
    }
  }

  async function handleDelete(eventId: number) {
    if (!token) return;
    setDeletingId(eventId);
    try {
      await api.deleteEvent(token, eventId);
      setConfirmDeleteId(null);
      onEventDeleted(eventId);
      onNotify('Event deleted.');
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : 'Failed to delete event.');
    } finally {
      setDeletingId(null);
    }
  }

  const totalCapacity = events.reduce((acc, ev) => acc + ev.totalSeats, 0);
  const totalSold = events.reduce((acc, ev) => acc + (ev.totalSeats - ev.seatsAvailable), 0);
  const grossBookedCents = events.reduce(
    (acc, ev) => acc + (ev.totalSeats - ev.seatsAvailable) * ev.priceCents,
    0
  );

  const filteredEvents = events.filter((ev) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      ev.eventCode.toLowerCase().includes(q) ||
      ev.name.toLowerCase().includes(q) ||
      ev.venue.toLowerCase().includes(q) ||
      ev.location.toLowerCase().includes(q) ||
      ev.category.toLowerCase().includes(q)
    );
  });

  return (
    <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Box Office Administration <span aria-hidden="true">·</span> {user.email}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900">
            Event &amp; Seat Management
          </h1>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 self-start sm:self-auto whitespace-nowrap"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Event
        </button>
      </div>

      {/* Live Inventory Metrics Strip */}
      <div className="mt-6 grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Total Events</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {events.length}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Venue Capacity</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {totalCapacity.toLocaleString()}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Seats Booked</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {totalSold.toLocaleString()}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Ticket Value Booked</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatPrice(grossBookedCents)}
          </p>
        </div>
      </div>

      {/* Search Bar */}
      <div className="mt-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="relative w-full max-w-sm">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by code, name, venue, or city..."
            aria-label="Filter admin events"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>
        <p className="text-xs text-slate-500 tabular-nums">
          Showing {filteredEvents.length} of {events.length} events
        </p>
      </div>

      {/* Events Data Table */}
      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3.5">Code</th>
                <th className="px-4 py-3.5">Event &amp; Venue</th>
                <th className="px-4 py-3.5">Schedule</th>
                <th className="px-4 py-3.5 text-right">Price</th>
                <th className="px-4 py-3.5 text-right">Seats Available</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredEvents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                    No events match your filter.
                  </td>
                </tr>
              ) : (
                filteredEvents.map((ev) => {
                  const started = isEventStarted(ev.dateTime);
                  const soldOut = ev.seatsAvailable <= 0;
                  const statusLabel = started ? 'Started' : soldOut ? 'Sold out' : 'On sale';
                  const statusColor = started
                    ? 'text-slate-500'
                    : soldOut
                      ? 'text-red-700'
                      : 'text-emerald-700';

                  const isConfirmingDelete = confirmDeleteId === ev.id;
                  const isDeleting = deletingId === ev.id;

                  return (
                    <tr key={ev.id} className="transition-colors hover:bg-slate-50/70">
                      <td className="px-4 py-3.5 font-mono text-xs font-semibold text-slate-700 whitespace-nowrap">
                        {ev.eventCode}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-900">{ev.name}</p>
                        <p className="text-xs text-slate-500">
                          {ev.category} <span aria-hidden="true">·</span> {ev.venue}, {ev.location}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-slate-700 tabular-nums">
                        <p>{formatEventDate(ev.dateTime)}</p>
                        <p className="text-xs text-slate-500">{formatEventTime(ev.dateTime)}</p>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-medium text-slate-900 tabular-nums">
                        {formatPrice(ev.priceCents)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-slate-700 tabular-nums">
                        <span className="font-semibold text-slate-900">{ev.seatsAvailable}</span>
                        <span className="text-slate-400"> / {ev.totalSeats}</span>
                      </td>
                      <td className={`px-4 py-3.5 text-xs font-semibold whitespace-nowrap ${statusColor}`}>
                        {statusLabel}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => handleDelete(ev.id)}
                              className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700"
                            >
                              {isDeleting ? 'Deleting...' : 'Confirm'}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSeatModalEvent(ev);
                                setSeatsToAdd('50');
                                setSeatError(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                            >
                              <Users className="h-3.5 w-3.5" aria-hidden="true" />
                              Add Seats
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(ev)}
                              aria-label={`Edit ${ev.name}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(ev.id)}
                              aria-label={`Delete ${ev.name}`}
                              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Delete
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Event Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="event-editor-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="event-editor-title" className="font-display text-2xl font-bold text-slate-900">
                  {editingEvent ? 'Update Event' : 'Create New Event'}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {editingEvent
                    ? 'Modify event code, details, schedule, pricing, or total seat capacity.'
                    : 'Publish a new ticketed event with a unique event code.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Close event form"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleEventSubmit} className="mt-6 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="ev-code" className="block text-sm font-medium text-slate-700">
                    Unique event code
                  </label>
                  <input
                    id="ev-code"
                    type="text"
                    required
                    value={formState.eventCode}
                    onChange={(e) =>
                      setFormState({ ...formState, eventCode: e.target.value.toUpperCase() })
                    }
                    placeholder="CON-705"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 font-mono text-sm uppercase text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                <div>
                  <label htmlFor="ev-category" className="block text-sm font-medium text-slate-700">
                    Category
                  </label>
                  <select
                    id="ev-category"
                    value={formState.category}
                    onChange={(e) => setFormState({ ...formState, category: e.target.value })}
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  >
                    {EVENT_CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="ev-name" className="block text-sm font-medium text-slate-700">
                    Event name
                  </label>
                  <input
                    id="ev-name"
                    type="text"
                    required
                    minLength={3}
                    value={formState.name}
                    onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                    placeholder="Winter Chamber Series"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                <div>
                  <label htmlFor="ev-venue" className="block text-sm font-medium text-slate-700">
                    Venue
                  </label>
                  <input
                    id="ev-venue"
                    type="text"
                    required
                    value={formState.venue}
                    onChange={(e) => setFormState({ ...formState, venue: e.target.value })}
                    placeholder="Meridian Concert Hall"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                <div>
                  <label htmlFor="ev-location" className="block text-sm font-medium text-slate-700">
                    City / Location
                  </label>
                  <input
                    id="ev-location"
                    type="text"
                    required
                    value={formState.location}
                    onChange={(e) => setFormState({ ...formState, location: e.target.value })}
                    placeholder="San Francisco, CA"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 sm:col-span-2">
                  <div>
                    <label htmlFor="ev-price" className="block text-sm font-medium text-slate-700">
                      Ticket price (USD)
                    </label>
                    <input
                      id="ev-price"
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={formState.priceDollars}
                      onChange={(e) => setFormState({ ...formState, priceDollars: e.target.value })}
                      className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                  <div>
                    <label htmlFor="ev-seats" className="block text-sm font-medium text-slate-700">
                      Total seats
                    </label>
                    <input
                      id="ev-seats"
                      type="number"
                      min="1"
                      required
                      value={formState.totalSeats}
                      onChange={(e) => setFormState({ ...formState, totalSeats: e.target.value })}
                      className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="ev-start" className="block text-sm font-medium text-slate-700">
                    Date &amp; start time
                  </label>
                  <input
                    id="ev-start"
                    type="datetime-local"
                    required
                    value={formState.dateTime}
                    onChange={(e) => setFormState({ ...formState, dateTime: e.target.value })}
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                <div>
                  <label htmlFor="ev-end" className="block text-sm font-medium text-slate-700">
                    End time
                  </label>
                  <input
                    id="ev-end"
                    type="datetime-local"
                    required
                    value={formState.endsAt}
                    onChange={(e) => setFormState({ ...formState, endsAt: e.target.value })}
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="ev-image-preset" className="block text-sm font-medium text-slate-700">
                    Venue photography preset
                  </label>
                  <select
                    id="ev-image-preset"
                    value={
                      VENUE_PHOTO_PRESETS.some((p) => p.url === formState.imageUrl)
                        ? formState.imageUrl
                        : 'custom'
                    }
                    onChange={(e) => {
                      if (e.target.value !== 'custom') {
                        setFormState({ ...formState, imageUrl: e.target.value });
                      }
                    }}
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  >
                    {VENUE_PHOTO_PRESETS.map((preset) => (
                      <option key={preset.url} value={preset.url}>
                        {preset.label}
                      </option>
                    ))}
                    <option value="custom">Custom Image URL</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="ev-image-url" className="block text-sm font-medium text-slate-700">
                    Image URL or preset path
                  </label>
                  <input
                    id="ev-image-url"
                    type="text"
                    required
                    value={formState.imageUrl}
                    onChange={(e) => setFormState({ ...formState, imageUrl: e.target.value })}
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 font-mono text-xs text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="ev-desc" className="block text-sm font-medium text-slate-700">
                    Description
                  </label>
                  <textarea
                    id="ev-desc"
                    rows={3}
                    required
                    minLength={10}
                    value={formState.description}
                    onChange={(e) => setFormState({ ...formState, description: e.target.value })}
                    placeholder="Describe the program, featured performers or speakers, and seating notes."
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
                >
                  {formError}
                </div>
              )}

              <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300"
                >
                  {formSubmitting
                    ? 'Saving...'
                    : editingEvent
                      ? 'Save Changes'
                      : 'Publish Event'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Seats Modal */}
      {seatModalEvent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-seats-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="add-seats-title" className="font-display text-xl font-bold text-slate-900">
                  Add Venue Seats
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  <span className="font-mono text-xs text-slate-500">{seatModalEvent.eventCode}</span>{' '}
                  · {seatModalEvent.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSeatModalEvent(null)}
                aria-label="Close add seats dialog"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAddSeatsSubmit} className="mt-5 space-y-4">
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3 text-sm">
                <span className="text-slate-600">Current availability</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {seatModalEvent.seatsAvailable} / {seatModalEvent.totalSeats} seats
                </span>
              </div>

              <div>
                <label htmlFor="seats-to-add" className="block text-sm font-medium text-slate-700">
                  Additional seats to release
                </label>
                <input
                  id="seats-to-add"
                  type="number"
                  min="1"
                  max="10000"
                  required
                  value={seatsToAdd}
                  onChange={(e) => setSeatsToAdd(e.target.value)}
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <div className="mt-2 flex gap-2">
                  {[10, 25, 50, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSeatsToAdd(String(preset))}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      +{preset}
                    </button>
                  ))}
                </div>
              </div>

              {seatError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
                >
                  {seatError}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSeatModalEvent(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={seatSubmitting}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300"
                >
                  {seatSubmitting ? 'Adding...' : 'Add Seats'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
