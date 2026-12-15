import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  LogIn,
  Mail,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth, useLanguage } from '@/lib/auth';
import { useA11y } from '@/lib/a11y';
import { usePrefersReducedMotion } from '@/lib/motion';
import { translate, type TranslationKey } from '@/lib/i18n';
import type { SignUpErrorCode } from '@/lib/signupResult';
import { DigiConLogo } from '@/components/brand/DigiConLogo';
import { AccountUnavailable } from '@/components/layout/AccountUnavailable';
import {
  GlassButton,
  GlassCard,
  GlassInput,
  GlassLabel,
  Spinner,
} from '@/components/ui/GlassCard';

type Mode = 'signin' | 'signup' | 'reset';

const MIN_PASSWORD_LENGTH = 8;

const ERROR_KEYS: Record<SignUpErrorCode, TranslationKey> = {
  account_exists: 'auth.errorAccountExists',
  email_rate_limit: 'auth.errorEmailRateLimit',
  email_send_failed: 'auth.errorEmailSendFailed',
};

/** Google's "G" mark, as Google's sign-in branding guidelines require. */
function GoogleMark() {
  return (
    <svg className="mr-2 h-4 w-4" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/** Only same-origin, non-protocol-relative paths are accepted. */
function safeReturnTo(value: string | null): string {
  if (!value) return '/dashboard';
  if (!value.startsWith('/') || value.startsWith('//')) return '/dashboard';
  return value;
}

export function AuthPage({ defaultMode = 'signin' }: { defaultMode?: Mode }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const {
    user,
    session,
    accountError,
    loading,
    signIn,
    signUp,
    resendConfirmation,
    sendPasswordReset,
    signInWithGoogle,
  } = useAuth();
  const [lang] = useLanguage();
  const { settings } = useA11y();
  const reducedMotion = usePrefersReducedMotion();
  const calm = settings.calm || reducedMotion;
  const headingRef = useRef<HTMLHeadingElement>(null);

  const t = (key: TranslationKey) => translate(key, lang);
  const errorText = (code: SignUpErrorCode | null, fallback: string | null) =>
    code ? t(ERROR_KEYS[code]) : fallback;

  const initialMode = useMemo<Mode>(() => {
    const raw = params.get('mode');
    if (raw === 'signup' || raw === 'reset' || raw === 'signin') return raw;
    return defaultMode;
  }, [params, defaultMode]);

  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Address that still needs its confirmation email; shows the resend control.
  const [pendingConfirmation, setPendingConfirmation] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  useEffect(() => setMode(initialMode), [initialMode]);

  const returnTo = safeReturnTo(params.get('returnTo'));

  // Google (via Supabase) reports a failed sign-in as ?error_description=… on /login.
  const oauthFailed = Boolean(params.get('error_description'));
  useEffect(() => {
    if (oauthFailed) setError(translate('auth.errorGoogle', lang));
  }, [oauthFailed, lang]);

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setGoogleBusy(true);
    const { error: googleError } = await signInWithGoogle(returnTo);
    // On success the page is already navigating to Google; only a failure lands here.
    if (googleError) {
      setError(t('auth.errorGoogle'));
      setGoogleBusy(false);
    }
  };

  useEffect(() => {
    if (!loading && user) navigate(returnTo, { replace: true });
  }, [loading, user, navigate, returnTo]);

  // Move focus to the heading on mode switch so screen-reader users are
  // informed they are looking at a different form.
  useEffect(() => {
    if (headingRef.current) {
      headingRef.current.focus({ preventScroll: true });
    }
  }, [mode]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    setPendingConfirmation(null);
  };

  const handleResend = async () => {
    if (!pendingConfirmation) return;
    setResending(true);
    setError(null);
    try {
      const { error: resendError, errorCode } = await resendConfirmation(pendingConfirmation);
      const message = errorText(errorCode, resendError);
      if (message) setError(message);
      else setNotice(t('auth.confirmationResent'));
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setPendingConfirmation(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(t('auth.errorRequiredEmail'));
      return;
    }

    if (mode !== 'reset' && password.length < MIN_PASSWORD_LENGTH) {
      setError(
        t('auth.errorPasswordLength').replace(
          '{0}',
          String(MIN_PASSWORD_LENGTH),
        ),
      );
      return;
    }

    if (mode === 'signup' && !fullName.trim()) {
      setError(t('auth.errorRequiredName'));
      return;
    }

    setSubmitting(true);

    try {
      if (mode === 'reset') {
        const { error: resetError, errorCode } = await sendPasswordReset(trimmedEmail);
        const message = errorText(errorCode, resetError);
        if (message) throw new Error(message);
        setNotice(t('auth.resetSent'));
        return;
      }

      if (mode === 'signin') {
        const { error: signInError } = await signIn(trimmedEmail, password);
        // An unconfirmed account usually means the confirmation email never arrived:
        // offer to send it again instead of leaving the person stuck.
        if (signInError && /email not confirmed/i.test(signInError)) {
          setPendingConfirmation(trimmedEmail);
        }
        if (signInError) throw new Error(signInError);
        return;
      }

      const { error: signUpError, errorCode, needsEmailConfirmation } = await signUp(
        trimmedEmail,
        password,
        fullName,
        companyName,
      );
      const signUpMessage = errorText(errorCode, signUpError);
      if (signUpMessage) throw new Error(signUpMessage);

      if (needsEmailConfirmation) {
        setNotice(t('auth.confirmEmail'));
        setPendingConfirmation(trimmedEmail);
        setPassword('');
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'We could not complete that request. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main
        className="flex min-h-screen items-center justify-center bg-black"
        role="status"
        aria-live="polite"
      >
        <Spinner className="h-8 w-8" />
        <span className="sr-only">{t('common.loading')}</span>
      </main>
    );
  }

  // Signed in with Supabase but the DigiCon account could not be loaded: without this the
  // form would stay on screen with no feedback and no way forward.
  if (session && accountError) {
    return <AccountUnavailable />;
  }

  const heading =
    mode === 'signup'
      ? t('auth.signUpTitle')
      : mode === 'reset'
        ? t('auth.resetTitle')
        : t('auth.signInTitle');

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-8">
      {/* Ambient background — suppressed when visitor prefers reduced motion */}
      {!calm && (
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="absolute left-1/4 top-1/4 h-96 w-96 rounded-full bg-digicon-primary/15 blur-[120px]" />
          <div className="absolute bottom-1/4 right-1/4 h-96 w-96 rounded-full bg-digicon-secondary/15 blur-[120px]" />
        </div>
      )}

      <div className="relative w-full max-w-md">
        <div className="mb-8 text-center">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="mb-4 inline-flex"
            aria-label="Back to the DigiCon home page"
          >
            <DigiConLogo size="lg" showText={false} />
          </button>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl font-bold text-white outline-none"
          >
            {heading}
          </h1>
          <p className="mt-2 text-sm text-white/50">
            {mode === 'reset'
              ? t('auth.resetDesc')
              : 'Digital business cards and CRM for SMEs and startups.'}
          </p>
        </div>

        <GlassCard variant="thick" className="p-8">
          {mode !== 'reset' && (
            <>
              <GlassButton
                type="button"
                variant="secondary"
                className="w-full"
                onClick={handleGoogle}
                disabled={googleBusy || submitting}
                data-testid="auth-google"
              >
                {googleBusy ? <Spinner className="mr-2 h-4 w-4" /> : <GoogleMark />}
                {t('auth.continueWithGoogle')}
              </GlassButton>
              <div className="my-5 flex items-center gap-3 text-xs text-white/40" aria-hidden="true">
                <span className="h-px flex-1 bg-white/15" />
                {t('auth.orWithEmail')}
                <span className="h-px flex-1 bg-white/15" />
              </div>
            </>
          )}
          <form
            onSubmit={handleSubmit}
            className="space-y-5"
            noValidate
            aria-describedby={error ? 'auth-error' : undefined}
          >
            {mode === 'signup' && (
              <>
                <div>
                  <GlassLabel htmlFor="auth-full-name">
                    {t('auth.fullName')} *
                  </GlassLabel>
                  <GlassInput
                    id="auth-full-name"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Juan Dela Cruz"
                  />
                </div>
                <div>
                  <GlassLabel htmlFor="auth-company">
                    {t('auth.companyName')}
                  </GlassLabel>
                  <GlassInput
                    id="auth-company"
                    autoComplete="organization"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Your company"
                  />
                </div>
              </>
            )}

            <div>
              <GlassLabel htmlFor="auth-email">
                {t('auth.email')} *
              </GlassLabel>
              <GlassInput
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            {mode !== 'reset' && (
              <div>
                <GlassLabel htmlFor="auth-password">
                  {t('auth.password')} *
                </GlassLabel>
                <div className="relative">
                  <GlassInput
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={
                      mode === 'signup' ? 'new-password' : 'current-password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('auth.password')}
                    className="pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-white/50 hover:text-white"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div
                id="auth-error"
                className="flex gap-2 rounded-glass-sm bg-digicon-error/10 p-3 text-sm text-digicon-error"
                role="alert"
                aria-live="assertive"
              >
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div
                className="flex gap-2 rounded-glass-sm bg-emerald-500/10 p-3 text-sm text-emerald-300"
                role="status"
                aria-live="polite"
              >
                <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {pendingConfirmation && (
              <div className="space-y-2 text-sm text-white/70" data-testid="auth-resend">
                <p>{t('auth.noEmailYet')}</p>
                <button
                  type="button"
                  onClick={() => void handleResend()}
                  disabled={resending}
                  className="inline-flex items-center gap-2 text-white underline underline-offset-4 hover:text-white/80 disabled:opacity-60"
                >
                  {resending ? <Spinner className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
                  {resending ? t('auth.resendingConfirmation') : t('auth.resendConfirmation')}
                </button>
              </div>
            )}

            <GlassButton type="submit" className="w-full" disabled={submitting}>
              {submitting ? (
                <Spinner className="mr-2 h-4 w-4" />
              ) : mode === 'signup' ? (
                <UserPlus className="mr-2 h-4 w-4" />
              ) : mode === 'reset' ? (
                <Mail className="mr-2 h-4 w-4" />
              ) : (
                <LogIn className="mr-2 h-4 w-4" />
              )}
              {mode === 'signup'
                ? t('auth.signUp')
                : mode === 'reset'
                  ? t('auth.sendResetLink')
                  : t('auth.signIn')}
            </GlassButton>
          </form>

          <div className="mt-6 space-y-2 text-center text-sm">
            {mode !== 'signin' && (
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="text-white/60 underline underline-offset-4 hover:text-white"
              >
                {t('auth.haveAccount')} Sign in
              </button>
            )}
            {mode !== 'signup' && (
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className="block w-full text-white/60 underline underline-offset-4 hover:text-white"
              >
                {t('auth.noAccount')} Create an account
              </button>
            )}
            {mode === 'signin' && (
              <button
                type="button"
                onClick={() => switchMode('reset')}
                className="block w-full text-white/40 underline underline-offset-4 hover:text-white"
              >
                {t('auth.forgotPassword')}
              </button>
            )}
          </div>

          <div className="mt-6 flex items-start gap-3 rounded-glass-sm border border-line/40 bg-surface-2/50 p-4">
            <ShieldCheck className="h-5 w-5 flex-shrink-0 text-digicon-eco" aria-hidden="true" />
            <p className="text-xs leading-relaxed text-ink-3">
              Your network belongs to you. You decide what each card shows, who
              can see it, and you can export or delete everything at any time.
            </p>
          </div>
        </GlassCard>
      </div>
    </main>
  );
}
