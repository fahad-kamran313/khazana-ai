import { useState, type FormEvent } from 'react';
import { ExternalLink, Layers, Loader2, Send, WifiOff } from 'lucide-react';
import { ApiError, type AnalysisResult, type Site } from '../../types/contract';
import { sanitizeExternalUrl } from '../../lib/formatters';
import { useAppStore, type ChatMessageEntry } from '../../store/useAppStore';
import { ErrorBanner } from '../../components/ui/ErrorBanner';

const EMPTY_MESSAGES: ChatMessageEntry[] = [];

interface ChatTabProps {
  site: Site | null;
  isSending: boolean;
  error: unknown;
  onSendMessage: (message: string) => void;
  onActivateOverlay: (analysis: AnalysisResult) => void;
}

const STARTER_PROMPTS = [
  'Show Reko Diq clay alteration on map',
  'Compare Reko Diq and Saindak',
  'Terrain & access limits',
];

export function ChatTab({
  site,
  isSending,
  error,
  onSendMessage,
  onActivateOverlay,
}: ChatTabProps) {
  const [draft, setDraft] = useState('');
  const dataMode = useAppStore((s) => s.dataMode);
  const setDataMode = useAppStore((s) => s.setDataMode);
  const threadKey = site?.id ?? '__global__';
  const messages = useAppStore((s) => s.chatByKey[threadKey] ?? EMPTY_MESSAGES);

  const isOffline = dataMode === 'offline';
  const errorObj = error instanceof ApiError ? error : null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isOffline) return;
    const trimmed = draft.trim();
    if (!trimmed || isSending) return;
    setDraft('');
    onSendMessage(trimmed);
  };

  const handlePromptClick = (prompt: string) => {
    if (isOffline || isSending) return;
    onSendMessage(prompt);
  };

  return (
    <div className="flex h-full flex-col">
      {/* Chat Header — NEVER hardcode a model name per Contract v4 */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <span
            className={`h-2 w-2 rounded-full ${
              isOffline ? 'bg-amber-400' : 'bg-[#5DC075] shadow-[0_0_8px_#5DC075]'
            }`}
          />
          <span>Geological Assistant</span>
        </div>
        <span className="truncate text-[10px] font-medium text-zinc-400">
          {site ? site.name : 'No site selected'}
        </span>
      </div>

      {/* Messages & Offline Notice */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
        {isOffline ? (
          <div
            data-testid="offline-chat-notice"
            role="status"
            className="space-y-2.5 rounded-xl border border-amber-400/35 bg-amber-500/12 p-3.5 text-amber-100"
          >
            <div className="flex items-center gap-2 font-semibold text-amber-200">
              <WifiOff className="h-4 w-4 shrink-0 text-amber-400" />
              <span>AI Geologist requires a live connection</span>
            </div>
            <p className="text-[11px] leading-relaxed text-amber-100/90">
              Offline Demo Mode is active. The interactive Pakistan map, filters, verified site
              details, 1-page Brief export, and all 45 pre-cached 10 km satellite overlays remain
              100% functional offline.
            </p>
            <button
              type="button"
              onClick={() => setDataMode('live')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/45 bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/30"
            >
              Switch to Live API
            </button>
          </div>
        ) : messages.length === 0 ? (
          <div className="khazana-glass-card rounded-xl p-3.5 text-zinc-300">
            <p className="font-semibold text-white">
              {site
                ? `Ask about ${site.name}'s geological records or satellite screening.`
                : 'Select a mineral site on the map or ask a general question.'}
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
              Answers are grounded in stored geological records and Earth Engine screening analyses
              with clickable source citations.
            </p>
          </div>
        ) : null}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[92%] rounded-xl px-3.5 py-2.5 leading-relaxed ${
                msg.role === 'user'
                  ? 'border border-[#5DC075]/45 bg-gradient-to-b from-[#46A55B] to-[#2B783E] text-white shadow-md'
                  : 'khazana-glass-card text-zinc-100'
              }`}
            >
              {msg.role === 'assistant' ? (
                <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold text-[#5DC075]">
                  <span>Geological Assistant</span>
                  {/* Show model ONLY if returned by API, never hardcoded */}
                  {msg.model ? (
                    <span className="font-mono font-normal text-zinc-400">{msg.model}</span>
                  ) : null}
                </div>
              ) : null}

              <div className="whitespace-pre-line">{msg.content}</div>

              {/* Agent tool-call trace (transparent Gemini function calling) */}
              {msg.role === 'assistant' && msg.toolTrace && msg.toolTrace.length > 0 ? (
                <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-slate-800/80 pt-1.5">
                  <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-500">
                    Tools
                  </span>
                  {msg.toolTrace.map((step, idx) => (
                    <span
                      key={`${step.tool}-${idx}`}
                      title={step.summary}
                      className="rounded border border-slate-700/80 bg-slate-900/90 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300"
                    >
                      {step.tool}
                    </span>
                  ))}
                </div>
              ) : null}

              {/* Clickable source citations */}
              {msg.sources.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-white/10 pt-2">
                  {msg.sources.map((src, idx) => {
                    const safeUrl = sanitizeExternalUrl(src.source_url);
                    return safeUrl ? (
                      <a
                        key={`${src.source_name}-${idx}`}
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#5DC075]/40 bg-[#3E9B56]/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 hover:bg-[#3E9B56]/35"
                      >
                        <span>{src.source_name}</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    ) : (
                      <span
                        key={`${src.source_name}-${idx}`}
                        className="inline-flex items-center rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] text-zinc-200"
                      >
                        {src.source_name}
                      </span>
                    );
                  })}
                </div>
              ) : null}

              {/* Returned map overlays */}
              {msg.analyses.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {msg.analyses.map((analysis) => (
                    <button
                      key={analysis.analysis_id}
                      type="button"
                      onClick={() => onActivateOverlay(analysis)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#5DC075]/45 bg-[#3E9B56]/25 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 hover:bg-[#3E9B56]/40"
                    >
                      <Layers className="h-2.5 w-2.5" />
                      Show {analysis.analysis_type.replace('_', ' ')} overlay
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ))}

        {isSending ? (
          <div className="flex items-center gap-2 text-zinc-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#5DC075]" />
            <span>Reviewing site records...</span>
          </div>
        ) : null}

        {error && !isOffline ? (
          <ErrorBanner
            compact
            code={errorObj?.code ?? 'LLM_UNAVAILABLE'}
            message={
              errorObj?.message ??
              'AI Geologist is temporarily unavailable. Site details, filters, and map overlays remain fully functional.'
            }
          />
        ) : null}
      </div>

      {/* Starter chips + Composer */}
      <div className="border-t border-white/10 bg-black/25 p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={isOffline || isSending}
              onClick={() => handlePromptClick(prompt)}
              className="rounded-lg border border-white/12 bg-white/[0.06] px-2.5 py-1 text-[10px] font-medium text-zinc-200 hover:border-[#5DC075]/45 hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {prompt}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            disabled={isOffline}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              isOffline
                ? 'Connect to Live API to chat with AI Geologist...'
                : site
                  ? `Ask about ${site.name}...`
                  : 'Ask the Geological Assistant...'
            }
            aria-label="Ask the AI Geologist"
            className="h-9 flex-1 rounded-xl border border-white/15 bg-black/45 px-3 text-xs text-white placeholder-zinc-400 focus:border-[#48A85A] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={isOffline || !draft.trim() || isSending}
            aria-label="Send message"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#5DC075]/45 bg-gradient-to-b from-[#46A55B] to-[#2B783E] text-white shadow-sm transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
