import type { AuthUser } from '../types';

export type AppView = 'events' | 'bookings' | 'admin';

interface NavbarProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  user: AuthUser | null;
  bookingsCount: number;
  onOpenAuth: () => void;
  onSignOut: () => void;
}

export function Navbar({
  currentView,
  onNavigate,
  user,
  bookingsCount,
  onOpenAuth,
  onSignOut,
}: NavbarProps) {
  const linkClass = (view: AppView) =>
    `text-sm font-medium whitespace-nowrap shrink-0 pb-1 border-b-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${
      currentView === view
        ? 'border-blue-600 text-slate-900'
        : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onNavigate('events')}
          className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
        >
          Marquee
        </button>

        <nav className="flex items-center gap-5 sm:gap-7 overflow-x-auto" aria-label="Primary">
          <button
            type="button"
            onClick={() => onNavigate('events')}
            className={linkClass('events')}
          >
            Events
          </button>
          <button
            type="button"
            onClick={() => onNavigate('bookings')}
            className={linkClass('bookings')}
          >
            My Bookings
            {user && bookingsCount > 0 ? (
              <span className="ml-1.5 font-mono text-xs text-slate-500 tabular-nums">
                ({bookingsCount})
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className={linkClass('admin')}
          >
            Admin
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 transition-colors duration-150 hover:bg-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
            >
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-blue-700 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
