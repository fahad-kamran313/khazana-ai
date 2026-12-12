import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { signOut, useAuthStore } from '../../lib/auth';
import { useAppStore } from '../../store/useAppStore';

/** Signed in: initial with name and sign out. In the demo: a way back to the sign-in page. */
export function AccountMenu() {
  const user = useAuthStore((s) => s.user);
  const setDataMode = useAppStore((s) => s.setDataMode);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (!containerRef.current?.contains(ev.target as Node)) setIsOpen(false);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  if (!user) return <Button onClick={() => setDataMode('live')}>Sign in</Button>;

  const label = user.name ?? user.email ?? 'Account';
  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
        aria-label={`Account: ${label}`}
        data-testid="account-menu"
        className="flex h-8 w-8 items-center justify-center rounded-full border border-line-strong bg-surface-muted text-sm font-semibold uppercase text-ink-900 hover:border-ink-400"
      >
        {label.charAt(0)}
      </button>
      {isOpen ? (
        <div className="absolute right-0 top-full z-50 mt-2 w-60 rounded-lg border border-line bg-surface p-3 text-xs shadow-pop">
          <p className="truncate text-sm font-semibold text-ink-900">{label}</p>
          {user.name && user.email ? <p className="truncate text-ink-500">{user.email}</p> : null}
          <Button onClick={() => void signOut()} className="mt-3 w-full">Sign out</Button>
        </div>
      ) : null}
    </div>
  );
}
