import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { AdminStatus, AuthUser } from '../types';
import { GoogleSignInButton } from './GoogleSignInButton';

export type AuthTab = 'login' | 'register' | 'admin';

interface AuthModalProps {
  open: boolean;
  initialTab?: AuthTab;
  contextMessage?: string | null;
  onClose: () => void;
  onSuccess: (token: string, user: AuthUser) => void;
}

export function AuthModal({
  open,
  initialTab = 'login',
  contextMessage,
  onClose,
  onSuccess,
}: AuthModalProps) {
  const [tab, setTab] = useState<AuthTab>(initialTab);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [adminStatus, setAdminStatus] = useState<AdminStatus | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setError(null);
    setPassword('');
    setPasscode('');
    api
      .getAdminStatus()
      .then(setAdminStatus)
      .catch(() => setAdminStatus(null));
  }, [open, initialTab]);

  if (!open) return null;

  const isFirstRunAdminClaim =
    tab === 'admin' &&
    adminStatus !== null &&
    !adminStatus.adminConfiguredByEnv &&
    !adminStatus.hasClaimedAdmin;

  const isEnvAdminPasscode = tab === 'admin' && adminStatus?.adminConfiguredByEnv === true;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (tab === 'register') {
        const res = await api.register({ name, email, password });
        onSuccess(res.token, res.user);
      } else if (tab === 'login') {
        const res = await api.login({ email, password });
        onSuccess(res.token, res.user);
      } else if (isFirstRunAdminClaim) {
        const res = await api.claimAdmin({ name, email, password });
        onSuccess(res.token, res.user);
      } else if (isEnvAdminPasscode) {
        const res = await api.adminLogin({ passcode });
        onSuccess(res.token, res.user);
      } else {
        const res = await api.adminLogin({ email, password });
        onSuccess(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to complete authentication.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="auth-modal-title" className="font-display text-2xl font-bold text-slate-900">
              {tab === 'register'
                ? 'Create an account'
                : tab === 'admin'
                  ? isFirstRunAdminClaim
                    ? 'Claim administrator access'
                    : 'Administrator sign in'
                  : 'Sign in to Marquee'}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {contextMessage ||
                (tab === 'register'
                  ? 'Book tickets and manage your upcoming passes.'
                  : tab === 'admin'
                    ? isFirstRunAdminClaim
                      ? 'Set up the primary administrator account for this box office.'
                      : 'Sign in to manage events, schedules, and venue capacity.'
                    : 'Access your tickets, bookings, and reservations.')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-6 flex rounded-lg bg-slate-100 p-1" role="tablist">
          {(
            [
              { id: 'login', label: 'Sign In' },
              { id: 'register', label: 'Register' },
              { id: 'admin', label: 'Admin Access' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => {
                setTab(item.id);
                setError(null);
              }}
              className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {!isEnvAdminPasscode && (
          <div className="mt-6">
            <GoogleSignInButton
              role={tab === 'admin' ? 'admin' : 'user'}
              configured={adminStatus?.googleOAuthConfigured}
              label={
                tab === 'admin'
                  ? isFirstRunAdminClaim
                    ? 'Claim admin access with Google'
                    : 'Sign in as admin with Google'
                  : 'Continue with Google'
              }
              onSuccess={onSuccess}
              onError={(msg) => setError(msg || null)}
            />
            <div className="relative my-5">
              <div className="absolute inset-0 flex items-center" aria-hidden="true">
                <div className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white px-3 text-slate-400">or continue with email</span>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className={`${isEnvAdminPasscode ? 'mt-6' : ''} space-y-4`}>
          {(tab === 'register' || isFirstRunAdminClaim) && (
            <div>
              <label htmlFor="auth-name" className="block text-sm font-medium text-slate-700">
                Full name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Morgan"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          )}

          {isEnvAdminPasscode ? (
            <div>
              <label htmlFor="auth-passcode" className="block text-sm font-medium text-slate-700">
                Administrator passcode
              </label>
              <input
                id="auth-passcode"
                type="password"
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter server admin passcode"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="auth-email" className="block text-sm font-medium text-slate-700">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={isFirstRunAdminClaim ? 'admin@venue.org' : 'you@example.com'}
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={tab === 'register' || isFirstRunAdminClaim ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    tab === 'register' || isFirstRunAdminClaim
                      ? 'Minimum 8 characters'
                      : 'Enter your password'
                  }
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            </>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            {submitting
              ? 'Please wait...'
              : tab === 'register'
                ? 'Create Account'
                : tab === 'admin'
                  ? isFirstRunAdminClaim
                    ? 'Claim Admin Account'
                    : 'Sign In as Admin'
                  : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
