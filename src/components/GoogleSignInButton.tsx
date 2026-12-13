import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api';
import type { AuthUser, UserRole } from '../types';

interface GoogleSignInButtonProps {
  role: UserRole;
  configured?: boolean;
  label?: string;
  onSuccess: (token: string, user: AuthUser) => void;
  onError?: (message: string) => void;
}

export function GoogleSignInButton({
  role,
  configured,
  label = 'Continue with Google',
  onSuccess,
  onError,
}: GoogleSignInButtonProps) {
  const [connecting, setConnecting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const onSuccessRef = useRef(onSuccess);
  const onErrorRef = useRef(onError);

  onSuccessRef.current = onSuccess;
  onErrorRef.current = onError;

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const reportError = useCallback((message: string) => {
    setLocalError(message);
    onErrorRef.current?.(message);
  }, []);

  const completeFromSession = useCallback(async () => {
    const session = await api.getOAuthSession();
    if (session.authenticated && session.token && session.user) {
      setLocalError(null);
      onSuccessRef.current(session.token, session.user);
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        try {
          const ok = await completeFromSession();
          if (!ok) {
            reportError('Google sign-in completed, but session verification failed. Please try again.');
          }
        } catch (err) {
          reportError(
            err instanceof ApiError ? err.message : 'Unable to verify Google sign-in session.'
          );
        } finally {
          setConnecting(false);
        }
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        reportError(
          typeof event.data.error === 'string' && event.data.error
            ? event.data.error
            : 'Google authentication failed.'
        );
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [completeFromSession, reportError, stopPolling]);

  async function handleGoogleClick() {
    setLocalError(null);
    onErrorRef.current?.('');
    setConnecting(true);

    try {
      const { url } = await api.getGoogleAuthUrl(role);
      const popup = window.open(url, 'oauth_popup', 'width=600,height=700');
      if (!popup) {
        setConnecting(false);
        reportError('Please allow popups for this site to continue with Google.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        try {
          await completeFromSession();
        } catch {
          // Ignore transient check failure if user closed the popup manually
        } finally {
          setConnecting(false);
        }
      }, 500);
    } catch (err) {
      setConnecting(false);
      reportError(
        err instanceof ApiError
          ? err.message
          : 'Unable to start Google authentication.'
      );
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={handleGoogleClick}
        disabled={connecting}
        className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition-colors duration-150 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
      >
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.55-5.17 3.55-8.65Z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.96-1.07 7.95-2.9l-3.88-3c-1.07.72-2.44 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.26v3.1A12 12 0 0 0 12 24Z"
          />
          <path
            fill="#FBBC05"
            d="M5.27 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.37-2.29v-3.1H1.26A12 12 0 0 0 0 12c0 1.94.46 3.77 1.26 5.39l4.01-3.1Z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0A12 12 0 0 0 1.26 6.61l4.01 3.1C6.22 6.86 8.87 4.75 12 4.75Z"
          />
        </svg>
        <span>{connecting ? 'Connecting to Google...' : label}</span>
      </button>

      {configured === false && !localError && (
        <p className="mt-2 text-xs leading-relaxed text-slate-500">
          Add <span className="font-mono text-slate-700">GOOGLE_CLIENT_ID</span> and{' '}
          <span className="font-mono text-slate-700">GOOGLE_CLIENT_SECRET</span> in Secrets with callback{' '}
          <span className="font-mono text-slate-700 break-all">{window.location.origin}/auth/callback</span>.
        </p>
      )}

      {localError && !onError && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {localError}
        </p>
      )}
    </div>
  );
}
