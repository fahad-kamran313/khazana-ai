export function KhazanaMark({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 text-brand ${className}`} aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="5" fill="currentColor" />
      <path d="M7 6.5h2.6v4.2L13.9 6.5H17l-5 5.4 5.3 5.6h-3.2L9.6 12.7v4.8H7z" fill="#07201C" />
    </svg>
  );
}

export function KhazanaLogo() {
  return (
    <div className="inline-flex select-none items-center gap-2.5">
      <KhazanaMark className="h-6 w-6" />
      <div className="leading-none">
        <div className="text-[15px] font-semibold tracking-tight text-ink-900">Khazana AI</div>
        <div className="mt-0.5 text-[10px] text-ink-500">Pakistan mineral sites</div>
      </div>
    </div>
  );
}
