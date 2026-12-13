import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Calendar, Search, SlidersHorizontal } from 'lucide-react';
import { AdminPage } from './components/AdminPage';
import { AuthModal, type AuthTab } from './components/AuthModal';
import { BookingModal } from './components/BookingModal';
import { EventDetailModal } from './components/EventDetailModal';
import { EventImage } from './components/EventImage';
import { MyBookingsPage } from './components/MyBookingsPage';
import { Navbar, type AppView } from './components/Navbar';
import {
  api,
  ApiError,
  EVENT_CATEGORIES,
  formatEventDate,
  formatEventTime,
  formatPrice,
  isEventSoldOut,
  isEventStarted,
} from './lib/api';
import type { AuthUser, BookingItem, EventItem } from './types';

export default function App() {
  const [view, setView] = useState<AppView>('events');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);

  const [allEvents, setAllEvents] = useState<EventItem[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [eventsError, setEventsError] = useState<string | null>(null);

  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [venueFilter, setVenueFilter] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [timingFilter, setTimingFilter] = useState<'upcoming' | 'all' | 'past'>('upcoming');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [availableOnly, setAvailableOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'soonest' | 'price_asc' | 'price_desc' | 'seats_desc'>('soonest');

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<AuthTab>('login');
  const [authContextMsg, setAuthContextMsg] = useState<string | null>(null);

  const [detailEvent, setDetailEvent] = useState<EventItem | null>(null);
  const [bookingEvent, setBookingEvent] = useState<EventItem | null>(null);
  const [pendingBookAfterAuth, setPendingBookAfterAuth] = useState<EventItem | null>(null);

  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const loadAllEvents = useCallback(async () => {
    try {
      const res = await api.getEvents();
      setAllEvents(res.events);
    } catch {
      // handled by search loader
    }
  }, []);

  const loadFilteredEvents = useCallback(async () => {
    setEventsLoading(true);
    setEventsError(null);
    try {
      const res = await api.searchEvents({
        q: searchQuery,
        venue: venueFilter,
        category: selectedCategory,
        startDate,
        endDate,
        minPrice,
        maxPrice,
        timing: timingFilter,
        availableOnly,
        sort: sortBy,
      });
      setEvents(res.events);
    } catch (err) {
      setEventsError(err instanceof ApiError ? err.message : 'Unable to load events.');
    } finally {
      setEventsLoading(false);
    }
  }, [
    searchQuery,
    venueFilter,
    selectedCategory,
    startDate,
    endDate,
    minPrice,
    maxPrice,
    timingFilter,
    availableOnly,
    sortBy,
  ]);

  const loadBookings = useCallback(async (activeToken: string) => {
    setBookingsLoading(true);
    try {
      const res = await api.getMyBookings(activeToken);
      setBookings(res.bookings);
    } catch {
      setBookings([]);
    } finally {
      setBookingsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAllEvents();
  }, [loadAllEvents]);

  useEffect(() => {
    let active = true;
    api
      .getOAuthSession()
      .then((session) => {
        if (!active) return;
        if (session.authenticated && session.token && session.user) {
          setToken(session.token);
          setUser(session.user);
        }
      })
      .catch(() => {
        // Ignore session check failure when unauthenticated
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadFilteredEvents();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [loadFilteredEvents]);

  useEffect(() => {
    if (token && user && user.id !== 0) {
      loadBookings(token);
    } else {
      setBookings([]);
    }
  }, [token, user, loadBookings]);

  function handleAuthSuccess(nextToken: string, nextUser: AuthUser) {
    setToken(nextToken);
    setUser(nextUser);
    setAuthModalOpen(false);
    setAuthContextMsg(null);
    showToast(`Signed in as ${nextUser.name}.`);
    if (pendingBookAfterAuth) {
      setBookingEvent(pendingBookAfterAuth);
      setPendingBookAfterAuth(null);
    }
  }

  function handleSignOut() {
    api.logoutSession().catch(() => {
      // Ignore logout errors
    });
    setToken(null);
    setUser(null);
    setBookings([]);
    showToast('Signed out.');
    if (view === 'bookings' || view === 'admin') {
      setView('events');
    }
  }

  function handleBookAction(ev: EventItem) {
    if (!user || !token) {
      setPendingBookAfterAuth(ev);
      setAuthModalTab('login');
      setAuthContextMsg(`Sign in or register to reserve tickets for "${ev.name}".`);
      setAuthModalOpen(true);
      return;
    }
    setBookingEvent(ev);
  }

  function syncUpdatedEvent(updatedEvent: EventItem) {
    setAllEvents((prev) => prev.map((ev) => (ev.id === updatedEvent.id ? updatedEvent : ev)));
    setEvents((prev) => prev.map((ev) => (ev.id === updatedEvent.id ? updatedEvent : ev)));
  }

  function handleBooked(newBooking: BookingItem, updatedEvent: EventItem) {
    setBookings((prev) => [newBooking, ...prev]);
    syncUpdatedEvent(updatedEvent);
  }

  function handleCancelled(updatedBooking: BookingItem, updatedEvent: EventItem) {
    setBookings((prev) => prev.map((b) => (b.id === updatedBooking.id ? updatedBooking : b)));
    syncUpdatedEvent(updatedEvent);
    showToast(`Booking ${updatedBooking.bookingCode} cancelled and seats restored.`);
  }

  function handleEventCreated(newEv: EventItem) {
    setAllEvents((prev) => [...prev, newEv].sort((a, b) => a.dateTime.localeCompare(b.dateTime)));
    loadFilteredEvents();
  }

  function handleEventUpdated(updatedEv: EventItem) {
    syncUpdatedEvent(updatedEv);
    loadFilteredEvents();
  }

  function handleEventDeleted(eventId: number) {
    setAllEvents((prev) => prev.filter((ev) => ev.id !== eventId));
    setEvents((prev) => prev.filter((ev) => ev.id !== eventId));
    setBookings((prev) => prev.filter((b) => b.eventId !== eventId));
  }

  const upcomingAll = useMemo(
    () => allEvents.filter((ev) => !isEventStarted(ev.dateTime)),
    [allEvents]
  );

  const openSeatsTotal = useMemo(
    () => upcomingAll.reduce((sum, ev) => sum + ev.seatsAvailable, 0),
    [upcomingAll]
  );

  const soldOutUpcomingCount = useMemo(
    () => upcomingAll.filter((ev) => ev.seatsAvailable <= 0).length,
    [upcomingAll]
  );

  const activeCategoryCount = useMemo(
    () => new Set(upcomingAll.map((ev) => ev.category)).size,
    [upcomingAll]
  );

  const activeBookingsCount = useMemo(
    () => bookings.filter((b) => b.status === 'confirmed' && !isEventStarted(b.eventDateTime)).length,
    [bookings]
  );

  const hasAdvancedFilter = Boolean(venueFilter || startDate || endDate || minPrice || maxPrice);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <Navbar
        currentView={view}
        onNavigate={setView}
        user={user}
        bookingsCount={activeBookingsCount}
        onOpenAuth={() => {
          setPendingBookAfterAuth(null);
          setAuthContextMsg(null);
          setAuthModalTab('login');
          setAuthModalOpen(true);
        }}
        onSignOut={handleSignOut}
      />

      <main className="flex-1">
        {view === 'events' && (
          <>
            {/* Editorial Split Hero */}
            <section className="border-b border-slate-200 bg-white">
              <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
                <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
                  <div className="flex flex-col justify-between lg:col-span-6">
                    <div>
                      <p className="text-xs font-medium text-slate-500">
                        Curated Live Program <span aria-hidden="true">·</span> Direct Box Office
                      </p>
                      <h1 className="mt-4 font-display text-4xl font-bold tracking-tight text-slate-900 text-balance sm:text-5xl">
                        Reserve seats for concerts, theatre, sports, and conferences.
                      </h1>
                      <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">
                        Browse upcoming performances, filter by venue, date, or price range, and manage your reservations in one place with instant cancellation before doors open.
                      </p>
                    </div>

                    <div className="mt-8 flex flex-wrap items-center gap-4">
                      <a
                        href="#events-catalog"
                        className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors duration-150 hover:bg-blue-700"
                      >
                        Browse Upcoming Events
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </a>
                      <button
                        type="button"
                        onClick={() => setView('bookings')}
                        className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition-colors duration-150 hover:bg-slate-50"
                      >
                        View My Bookings
                      </button>
                    </div>
                  </div>

                  <div className="lg:col-span-6">
                    <div className="h-64 overflow-hidden rounded-xl border border-slate-200 bg-slate-900 sm:h-80 lg:h-full lg:min-h-[340px]">
                      <EventImage
                        src="/src/assets/images/hero_auditorium_hall_1797103669617.jpg"
                        alt="Grand fluted oak concert hall auditorium"
                        className="h-full w-full object-cover"
                      />
                    </div>
                  </div>
                </div>

                {/* Full-Width 4-Column Live Program Strip */}
                <div className="mt-10 grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50/70 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                  <div className="px-5 py-4">
                    <p className="text-xs font-medium text-slate-500">Upcoming Events</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {upcomingAll.length}
                    </p>
                  </div>
                  <div className="px-5 py-4">
                    <p className="text-xs font-medium text-slate-500">Seats Available</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {openSeatsTotal.toLocaleString()}
                    </p>
                  </div>
                  <div className="px-5 py-4">
                    <p className="text-xs font-medium text-slate-500">Program Categories</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {activeCategoryCount}
                    </p>
                  </div>
                  <div className="px-5 py-4">
                    <p className="text-xs font-medium text-slate-500">Sold Out Shows</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {soldOutUpcomingCount}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Event Discovery, Search & Filter Grid */}
            <section id="events-catalog" className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div>
                  <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                    Event Schedule
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Search by name, code, venue, category, date range, or ticket price range.
                  </p>
                </div>
                {user && (
                  <p className="text-xs text-slate-500">
                    Signed in as <span className="font-semibold text-slate-900">{user.name}</span>{' '}
                    <span aria-hidden="true">·</span> {user.role === 'admin' ? 'Administrator' : 'Attendee'}
                  </p>
                )}
              </div>

              {/* Filter Toolbar */}
              <div className="mt-6 space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="relative flex-1 lg:max-w-md">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search by event name, code, venue, or city..."
                      aria-label="Search events"
                      className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex rounded-lg bg-slate-100 p-1">
                      {(
                        [
                          { id: 'upcoming', label: 'Upcoming' },
                          { id: 'all', label: 'All Dates' },
                          { id: 'past', label: 'Past' },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTimingFilter(t.id)}
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                            timingFilter === t.id
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      aria-pressed={availableOnly}
                      onClick={() => setAvailableOnly((v) => !v)}
                      className={`rounded-lg border px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                        availableOnly
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Open Seats Only
                    </button>

                    <button
                      type="button"
                      aria-expanded={showAdvancedFilters}
                      onClick={() => setShowAdvancedFilters((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                        showAdvancedFilters || hasAdvancedFilter
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                      Date &amp; Price
                    </button>

                    <select
                      aria-label="Sort events"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-blue-600 focus:outline-none"
                    >
                      <option value="soonest">Sort: Soonest</option>
                      <option value="price_asc">Price: Low to High</option>
                      <option value="price_desc">Price: High to Low</option>
                      <option value="seats_desc">Most Seats Left</option>
                    </select>
                  </div>
                </div>

                {showAdvancedFilters && (
                  <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-5">
                    <div>
                      <label htmlFor="filter-venue" className="block text-xs font-medium text-slate-600">
                        Venue
                      </label>
                      <input
                        id="filter-venue"
                        type="text"
                        value={venueFilter}
                        onChange={(e) => setVenueFilter(e.target.value)}
                        placeholder="Any venue or city"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="filter-start-date" className="block text-xs font-medium text-slate-600">
                        From date
                      </label>
                      <input
                        id="filter-start-date"
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="filter-end-date" className="block text-xs font-medium text-slate-600">
                        To date
                      </label>
                      <input
                        id="filter-end-date"
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="filter-min-price" className="block text-xs font-medium text-slate-600">
                        Min price ($)
                      </label>
                      <input
                        id="filter-min-price"
                        type="number"
                        min="0"
                        value={minPrice}
                        onChange={(e) => setMinPrice(e.target.value)}
                        placeholder="0"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="filter-max-price" className="block text-xs font-medium text-slate-600">
                        Max price ($)
                      </label>
                      <input
                        id="filter-max-price"
                        type="number"
                        min="0"
                        value={maxPrice}
                        onChange={(e) => setMaxPrice(e.target.value)}
                        placeholder="500"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {/* Category Filter Tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 pt-3">
                  {EVENT_CATEGORIES.map((category) => (
                    <button
                      key={category}
                      type="button"
                      onClick={() => setSelectedCategory(category)}
                      className={`rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        selectedCategory === category
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                      }`}
                    >
                      {category}
                    </button>
                  ))}
                </div>
              </div>

              {/* Event Cards Grid */}
              {eventsError ? (
                <div
                  role="alert"
                  className="mt-8 rounded-xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-800"
                >
                  <p>{eventsError}</p>
                  <button
                    type="button"
                    onClick={loadFilteredEvents}
                    className="mt-3 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
                  >
                    Retry
                  </button>
                </div>
              ) : eventsLoading ? (
                <div className="mt-8 grid grid-cols-1 gap-7 md:grid-cols-2 lg:grid-cols-3">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div
                      key={n}
                      className="h-96 animate-pulse rounded-xl border border-slate-200 bg-white"
                    />
                  ))}
                </div>
              ) : events.length === 0 ? (
                <div className="mt-8 rounded-xl border border-slate-200 bg-white p-12 text-center">
                  <Calendar className="mx-auto h-9 w-9 text-slate-400" aria-hidden="true" />
                  <h3 className="mt-4 font-display text-xl font-semibold text-slate-900">
                    No matching events
                  </h3>
                  <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
                    Adjust your search keywords, category selection, date range, or price filter to see more shows.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setVenueFilter('');
                      setSelectedCategory('All');
                      setTimingFilter('all');
                      setStartDate('');
                      setEndDate('');
                      setMinPrice('');
                      setMaxPrice('');
                      setAvailableOnly(false);
                    }}
                    className="mt-5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50"
                  >
                    Reset Filters
                  </button>
                </div>
              ) : (
                <div className="mt-8 grid grid-cols-1 gap-7 md:grid-cols-2 lg:grid-cols-3">
                  {events.map((ev) => {
                    const started = isEventStarted(ev.dateTime);
                    const soldOut = isEventSoldOut(ev.seatsAvailable);
                    const bookDisabled = started || soldOut;

                    return (
                      <article
                        key={ev.id}
                        className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-md"
                      >
                        <button
                          type="button"
                          onClick={() => setDetailEvent(ev)}
                          className="relative aspect-4/3 w-full overflow-hidden bg-slate-900 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                        >
                          <EventImage
                            src={ev.imageUrl}
                            alt={ev.name}
                            category={ev.category}
                            venue={ev.venue}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          />
                        </button>

                        <div className="flex flex-1 flex-col justify-between p-5">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-500">
                              <span className="font-mono text-slate-700">{ev.eventCode}</span>
                              <span aria-hidden="true">·</span>
                              <span>{ev.category}</span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{ev.venue}</span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{ev.location}</span>
                            </div>

                            <button
                              type="button"
                              onClick={() => setDetailEvent(ev)}
                              className="mt-2 block text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                            >
                              <h3 className="font-display text-lg font-bold leading-snug text-slate-900 group-hover:text-blue-700">
                                {ev.name}
                              </h3>
                            </button>

                            <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-slate-600">
                              {ev.description}
                            </p>
                          </div>

                          <div className="mt-5 border-t border-slate-100 pt-4">
                            <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
                              <span>
                                {formatEventDate(ev.dateTime)} <span aria-hidden="true">·</span>{' '}
                                {formatEventTime(ev.dateTime)}
                              </span>
                              <span
                                className={
                                  started
                                    ? 'font-medium text-slate-500'
                                    : soldOut
                                      ? 'font-semibold text-red-700'
                                      : 'font-medium text-slate-700'
                                }
                              >
                                {started
                                  ? 'Started'
                                  : soldOut
                                    ? 'Sold out'
                                    : `${ev.seatsAvailable} seats left`}
                              </span>
                            </div>

                            <div className="mt-4 flex items-center justify-between gap-3">
                              <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                                {formatPrice(ev.priceCents)}
                              </span>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setDetailEvent(ev)}
                                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                                >
                                  Details
                                </button>
                                <button
                                  type="button"
                                  disabled={bookDisabled}
                                  onClick={() => handleBookAction(ev)}
                                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap"
                                >
                                  {started ? 'Started' : soldOut ? 'Sold Out' : 'Book'}
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {view === 'bookings' && (
          <MyBookingsPage
            user={user}
            token={token}
            bookings={bookings}
            loading={bookingsLoading}
            onOpenAuth={() => {
              setPendingBookAfterAuth(null);
              setAuthContextMsg(null);
              setAuthModalTab('login');
              setAuthModalOpen(true);
            }}
            onBrowseEvents={() => setView('events')}
            onCancelled={handleCancelled}
          />
        )}

        {view === 'admin' && (
          <AdminPage
            user={user}
            token={token}
            events={allEvents}
            onAuthSuccess={handleAuthSuccess}
            onEventCreated={handleEventCreated}
            onEventUpdated={handleEventUpdated}
            onEventDeleted={handleEventDeleted}
            onNotify={showToast}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <p className="font-medium text-slate-700">Marquee Box Office</p>
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setView('events')}
              className="hover:text-slate-900"
            >
              Events
            </button>
            <button
              type="button"
              onClick={() => setView('bookings')}
              className="hover:text-slate-900"
            >
              My Bookings
            </button>
            <button
              type="button"
              onClick={() => setView('admin')}
              className="hover:text-slate-900"
            >
              Admin
            </button>
          </div>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        initialTab={authModalTab}
        contextMessage={authContextMsg}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingBookAfterAuth(null);
        }}
        onSuccess={handleAuthSuccess}
      />

      <EventDetailModal
        event={detailEvent}
        onClose={() => setDetailEvent(null)}
        onBook={handleBookAction}
      />

      <BookingModal
        event={bookingEvent}
        token={token}
        user={user}
        onClose={() => setBookingEvent(null)}
        onRequireAuth={() => {
          if (bookingEvent) setPendingBookAfterAuth(bookingEvent);
          setBookingEvent(null);
          setAuthModalTab('login');
          setAuthModalOpen(true);
        }}
        onBooked={handleBooked}
        onViewBookings={() => setView('bookings')}
      />

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 bottom-4 z-50 rounded-lg border border-slate-800 bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-lg"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
