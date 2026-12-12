import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ExternalLink, Loader2, Send } from 'lucide-react';
import { ApiError, type AnalysisResult, type Site } from '../../types/contract';
import { ANALYSIS_TYPE_META, sanitizeExternalUrl } from '../../lib/formatters';
import { resetSession } from '../../lib/session';
import { useAppStore } from '../../store/useAppStore';
import { Button } from '../../components/ui/Button';
import { ErrorBanner } from '../../components/ui/ErrorBanner';

interface ChatTabProps {
  site: Site | null;
  isSending: boolean;
  error: unknown;
  onSendMessage: (message: string) => void;
  onActivateOverlay: (analysis: AnalysisResult) => void;
}

function starterPrompts(site: Site | null): string[] {
  if (site) {
    return [
      `Show ${site.name} clay alteration on the map`,
      `What do the reports say about ${site.name}?`,
      `Compare ${site.name} with Saindak`,
    ];
  }
  return ['Show copper sites in Balochistan', 'Which sites have cached analyses?', 'Terrain at 29.5 N, 63.2 E'];
}

export function ChatTab({ site, isSending, error, onSendMessage, onActivateOverlay }: ChatTabProps) {
  const [draft, setDraft] = useState('');
  const dataMode = useAppStore((s) => s.dataMode);
  const setDataMode = useAppStore((s) => s.setDataMode);
  const messages = useAppStore((s) => s.chatMessages);
  const startNewChat = useAppStore((s) => s.startNewChat);
  const listRef = useRef<HTMLDivElement | null>(null);

  const isOffline = dataMode === 'offline';
  const errorObj = error instanceof ApiError ? error : null;

  useEffect(() => {
    const el = listRef.current;
    if (el && typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight });
  }, [messages.length, isSending]);

  const submit = (text: string) => {
    const trimmed = text.trim();
    if (isOffline || !trimmed || isSending) return;
    setDraft('');
    onSendMessage(trimmed);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(draft);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line px-4 py-2 text-xs">
        <span className="font-medium text-ink-900">AI geologist</span>
        <span className="flex min-w-0 items-center gap-3 text-ink-500">
          <span className="truncate">{site ? site.name : 'All sites'}</span>
          {messages.length > 0 && !isOffline ? (
            <button
              type="button"
              disabled={isSending}
              onClick={() => {
                resetSession();
                startNewChat();
              }}
              className="shrink-0 font-medium text-brand-text hover:underline disabled:opacity-50"
            >
              New chat
            </button>
          ) : null}
        </span>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
        {isOffline ? (
          <div data-testid="offline-chat-notice" role="status" className="rounded-md border border-line bg-surface-muted p-3 text-ink-700">
            <p className="font-medium text-ink-900">AI geologist requires a live connection</p>
            <p className="mt-1 text-[11px] text-ink-500">Offline mode serves stored site records and pre-computed analyses only.</p>
            <Button className="mt-2" onClick={() => setDataMode('live')}>
              Switch to live mode
            </Button>
          </div>
        ) : messages.length === 0 ? (
          <p className="text-ink-500">
            {site ? `Ask about ${site.name}: records, reports, or satellite screening.` : 'Ask about any site, or ask the assistant to find, compare or analyse sites.'}{' '}
            Answers are grounded in stored records and analyses, with source citations.
          </p>
        ) : null}

        {messages.map((msg) => (
          <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[92%] rounded-md px-3 py-2 ${msg.role === 'user' ? 'bg-brand text-brand-fg' : 'border border-line bg-surface text-ink-900'}`}>
              {msg.role === 'assistant' ? (
                <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-ink-500">
                  <span>AI geologist</span>
                  {msg.model ? <span className="font-mono">{msg.model}</span> : null}
                </div>
              ) : null}
              <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>

              {msg.role === 'assistant' && msg.toolTrace && msg.toolTrace.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1">
                  {msg.toolTrace.map((step, idx) => (
                    <span
                      key={`${step.tool}-${idx}`}
                      title={step.summary}
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${step.status === 'ok' ? 'border-line text-ink-500' : 'border-danger-line text-danger-text'}`}
                    >
                      {step.tool}
                    </span>
                  ))}
                </div>
              ) : null}

              {msg.sources.length > 0 ? (
                <div className="mt-2 border-t border-line pt-2">
                  <p className="label mb-1">Sources</p>
                  <ul className="space-y-0.5">
                    {msg.sources.map((src, idx) => {
                      const safeUrl = sanitizeExternalUrl(src.source_url);
                      return (
                        <li key={`${src.source_name}-${idx}`} className="text-[11px]">
                          {safeUrl ? (
                            <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand underline underline-offset-2">
                              {src.source_name}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-ink-700">{src.source_name}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {msg.analyses.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1">
                  {msg.analyses.map((analysis) => (
                    <Button key={analysis.analysis_id} variant="secondary" className="px-2 py-1 text-[11px]" onClick={() => onActivateOverlay(analysis)}>
                      Show {ANALYSIS_TYPE_META[analysis.analysis_type].shortLabel.toLowerCase()} ({analysis.radius_km} km)
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ))}

        {isSending ? (
          <p className="flex items-center gap-2 text-ink-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Working...
          </p>
        ) : null}

        {error && !isOffline ? (
          <ErrorBanner compact code={errorObj?.code ?? 'LLM_UNAVAILABLE'} message={errorObj?.message ?? 'The assistant is temporarily unavailable.'} />
        ) : null}
      </div>

      <div className="border-t border-line p-3">
        {!isOffline && messages.length === 0 ? (
          <div className="mb-2 flex flex-wrap gap-1">
            {starterPrompts(site).map((prompt) => (
              <button key={prompt} type="button" disabled={isSending} onClick={() => submit(prompt)} className="chip">
                {prompt}
              </button>
            ))}
          </div>
        ) : null}
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            disabled={isOffline}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={isOffline ? 'Switch to live mode to chat' : site ? `Ask about ${site.name}` : 'Ask the geologist'}
            aria-label="Ask the AI geologist"
            className="input"
          />
          <button type="submit" disabled={isOffline || !draft.trim() || isSending} aria-label="Send message" className="btn-primary h-8 w-8 px-0">
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
}
