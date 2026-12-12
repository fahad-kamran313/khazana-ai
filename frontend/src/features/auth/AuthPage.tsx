import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import terrainUrl from '../../assets/koh-e-sultan-terrain.webp';
import { KhazanaMark } from '../../components/ui/KhazanaLogo';
import {
  createAccount,
  describeAuthError,
  isAuthConfigured,
  requestPasswordReset,
  signInWithGoogle,
  signInWithPassword,
} from '../../lib/auth';
import { useAppStore } from '../../store/useAppStore';

type Mode = 'signin' | 'create' | 'reset';

const COPY: Record<Mode, { title: string; intro: string; submit: string }> = {
  signin: { title: 'Sign in', intro: 'Pakistan’s mineral sites, satellite layers and an AI geologist on one map.', submit: 'Sign in' },
  create: { title: 'Create your account', intro: 'You need one to ask the AI geologist and run new analyses.', submit: 'Create account' },
  reset: { title: 'Reset your password', intro: 'Enter your email and we will send you a link to choose a new one.', submit: 'Send reset link' },
};
const MIN_PASSWORD = 8;

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="h-[18px] w-[18px]" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.5 13.7 17.8 9.5 24 9.5z" />
      <path fill="#4285F4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.2 5.5-4.8 7.2l7.7 6C44.4 38 47 31.8 47 24.6z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.2.8-4.6l-8-6.2C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.2z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

interface FieldProps {
  id: string;
  label: string;
  type: string;
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  minLength?: number;
  hint?: string;
}

function Field({ id, label, onChange, hint, ...input }: FieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink-700">{label}</label>
      <input
        id={id}
        required
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className="h-[46px] w-full rounded-lg border border-line-strong bg-surface px-3.5 text-base text-ink-900 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand-ring"
        {...input}
      />
      {hint ? <p id={`${id}-hint`} className="text-[13px] text-ink-500">{hint}</p> : null}
    </div>
  );
}

const LINK = 'inline-flex min-h-[44px] items-center text-sm font-medium text-brand-text hover:underline disabled:opacity-50';

export function AuthPage() {
  const setDataMode = useAppStore((s) => s.setDataMode);
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'form' | 'google' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const focusedMode = useRef<Mode>(mode);

  // Move keyboard focus into the new form when the user switches between forms. Not on first
  // load, which would open the keyboard over the page on phones.
  useEffect(() => {
    if (focusedMode.current === mode) return;
    focusedMode.current = mode;
    formRef.current?.querySelector('input')?.focus();
  }, [mode]);

  const goTo = (next: Mode) => {
    setMode(next);
    setPassword('');
    setError(null);
    setResetSent(false);
  };

  const run = async (kind: 'form' | 'google', action: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(describeAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !isAuthConfigured) return;
    const address = email.trim();
    void run('form', async () => {
      if (mode === 'signin') await signInWithPassword(address, password);
      else if (mode === 'create') await createAccount(name.trim(), address, password);
      else {
        await requestPasswordReset(address);
        setResetSent(true);
      }
    });
  };

  const copy = COPY[mode];
  const disabled = busy !== null || !isAuthConfigured;
  const link = (label: string, next: Mode): ReactNode => (
    <button type="button" onClick={() => goTo(next)} disabled={busy !== null} className={LINK}>{label}</button>
  );

  return (
    <div className="h-full overflow-y-auto bg-surface-app text-ink-900" data-testid="auth-page">
      <div className="flex min-h-full flex-col lg:flex-row">
        <div className="relative h-56 shrink-0 overflow-hidden sm:h-64 lg:h-auto lg:flex-[1.35]">
          <div className="absolute left-1/2 top-1/2 h-[640px] w-[640px] -translate-x-[62%] -translate-y-[44%] rounded-full border-2 border-brand p-2.5 lg:left-[-320px] lg:h-[1060px] lg:w-[1060px] lg:translate-x-0 lg:-translate-y-1/2 lg:p-3.5">
            <img src={terrainUrl} alt="Terrain of the Koh-e-Sultan volcano, with its crater near the centre" className="h-full w-full" />
          </div>
          <p className="absolute bottom-4 left-4 rounded-lg bg-surface-app px-3.5 py-2.5 text-sm leading-snug text-ink-500 lg:bottom-6 lg:left-6">
            <span className="font-semibold text-ink-900">Koh-e-Sultan, Balochistan</span>
            <br />
            Terrain within 10 km of the site
          </p>
        </div>

        <div className="flex flex-1 items-center justify-center px-6 py-10 lg:py-12">
          <div className="flex w-full max-w-[380px] flex-col gap-[18px]">
            <div className="mb-3 flex items-center gap-2.5 lg:mb-[18px]">
              <KhazanaMark className="h-7 w-7" />
              <span className="text-[17px] font-semibold">Khazana AI</span>
            </div>

            <div>
              <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.02em]">{copy.title}</h1>
              <p className="mt-2 text-[15px] leading-normal text-ink-500">{copy.intro}</p>
            </div>

            {!isAuthConfigured ? (
              <p role="status" className="rounded-lg border border-warn-line bg-warn-bg px-3.5 py-2.5 text-sm text-warn-text">
                Sign-in is not set up on this copy yet. You can still open the demo map.
              </p>
            ) : null}

            {mode !== 'reset' ? (
              <>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => void run('google', signInWithGoogle)}
                  className="flex h-[46px] items-center justify-center gap-2.5 rounded-lg border border-line-strong bg-surface-muted text-[15px] font-medium hover:border-ink-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy === 'google' ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <GoogleIcon />}
                  Continue with Google
                </button>
                <div className="flex items-center gap-3 text-[13px] text-ink-500">
                  <span className="h-px flex-1 bg-line" />
                  or
                  <span className="h-px flex-1 bg-line" />
                </div>
              </>
            ) : null}

            <form ref={formRef} onSubmit={handleSubmit} className="flex flex-col gap-[18px]">
              {mode === 'create' ? <Field id="auth-name" label="Name" type="text" autoComplete="name" value={name} onChange={setName} /> : null}
              <Field id="auth-email" label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} />
              {mode !== 'reset' ? (
                <Field
                  key={mode}
                  id="auth-password"
                  label="Password"
                  type="password"
                  autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={setPassword}
                  {...(mode === 'create' ? { minLength: MIN_PASSWORD, hint: `At least ${MIN_PASSWORD} characters` } : {})}
                />
              ) : null}

              {error ? (
                <p role="alert" className="rounded-lg border border-danger-line bg-danger-bg px-3.5 py-2.5 text-sm text-danger-text">{error}</p>
              ) : null}
              {resetSent ? (
                <p role="status" className="rounded-lg border border-brand-ring bg-brand-soft px-3.5 py-2.5 text-sm">
                  If {email.trim()} has an account, a reset link is on its way. Check your spam folder too.
                </p>
              ) : null}

              <button
                type="submit"
                disabled={disabled}
                className="flex h-[46px] items-center justify-center gap-2 rounded-lg bg-brand text-[15px] font-semibold text-brand-fg hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy === 'form' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {copy.submit}
              </button>
            </form>

            <div className="-mt-2 flex flex-wrap justify-between gap-x-4">
              {mode === 'signin' ? (
                <>
                  {link('Create an account', 'create')}
                  {link('Forgot password?', 'reset')}
                </>
              ) : (
                link(mode === 'create' ? 'I already have an account' : 'Back to sign in', 'signin')
              )}
            </div>

            <div className="border-t border-line pt-2">
              <button type="button" onClick={() => setDataMode('offline')} data-testid="open-demo" className={`${LINK} underline underline-offset-2`}>
                Open the demo map without an account
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
