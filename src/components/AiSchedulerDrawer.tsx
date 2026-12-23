import { useRef, useState } from 'react';
import { Sparkles, X, Square, Send } from 'lucide-react';
import type { CalLiveSnapshot } from '../cal/types';
import {
  SCHEDULER_QUICK_PROMPTS,
  SCHEDULER_SAFETY_NOTICE,
  streamSchedulerAdvice,
} from '../nimi/scheduler';

interface AiSchedulerDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly snapshot: CalLiveSnapshot | null;
  readonly serverOrigin: string | null;
}

export function AiSchedulerDrawer({
  open,
  onClose,
  snapshot,
  serverOrigin,
}: AiSchedulerDrawerProps) {
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState('');
  const [status, setStatus] = useState<'idle' | 'streaming' | 'error' | 'connection-required'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const runPrompt = async (text: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setOutput('');
    setErrorMessage(null);
    setStatus('streaming');

    const result = await streamSchedulerAdvice({
      prompt: text,
      snapshot,
      serverOrigin,
      signal: controller.signal,
      onDelta: (_chunk, fullText) => setOutput(fullText),
    });

    if (result.status === 'completed') {
      setOutput(result.text);
      setStatus('idle');
    } else if (result.status === 'canceled') {
      setStatus('idle');
    } else if (result.status === 'connection-required') {
      setStatus('connection-required');
    } else {
      setErrorMessage(result.message);
      setStatus('error');
    }
  };

  return (
    <aside className="fixed inset-y-0 right-0 z-40 w-full max-w-md bg-[var(--cal-bg)] border-l border-[var(--cal-border)] shadow-xl flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--cal-border-subtle)]">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4" />
          <h2 className="font-semibold text-sm">AI Scheduling Assistant</h2>
        </div>
        <div className="flex items-center gap-2">
          <nimi-model-pill slot-id="scheduler" />
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              onClose();
            }}
            aria-label="Close AI Scheduling Assistant"
            className="p-1 rounded hover:bg-[var(--cal-bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="px-4 py-2.5 bg-[var(--cal-bg-muted)] border-b border-[var(--cal-border-subtle)] text-xs text-[var(--cal-text-subtle)]">
        {SCHEDULER_SAFETY_NOTICE}
      </div>

      <div className="p-4 flex-1 overflow-y-auto space-y-4">
        <div className="flex flex-wrap gap-2">
          {SCHEDULER_QUICK_PROMPTS.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={status === 'streaming'}
              onClick={() => {
                setPrompt(item.prompt);
                void runPrompt(item.prompt);
              }}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-[var(--cal-border)] hover:bg-[var(--cal-bg-subtle)] text-left"
            >
              {item.label}
            </button>
          ))}
        </div>

        {status === 'connection-required' && (
          <div className="rounded-lg border border-[var(--cal-warn-border)] bg-[var(--cal-warn-bg)] p-3 text-xs text-[var(--cal-warn-text)]">
            Connect to Nimi PC in the model pill above to run the on-demand AI Scheduling Assistant.
          </div>
        )}

        {errorMessage && (
          <div className="rounded-lg border border-[var(--cal-error-border)] bg-[var(--cal-error-bg)] p-3 text-xs text-[var(--cal-error-text)]">
            {errorMessage}
          </div>
        )}

        {output && (
          <div className="rounded-lg border border-[var(--cal-border-subtle)] bg-[var(--cal-bg-muted)] p-3.5 text-sm whitespace-pre-wrap leading-relaxed">
            {output}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (prompt.trim()) void runPrompt(prompt);
        }}
        className="p-3 border-t border-[var(--cal-border-subtle)] flex items-end gap-2"
      >
        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask about your real bookings, availability, or agenda..."
          className="flex-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-sm resize-none"
        />
        {status === 'streaming' ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="p-2.5 rounded-lg bg-[var(--cal-error-text)] text-white"
            aria-label="Stop generation"
          >
            <Square className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!prompt.trim()}
            className="p-2.5 rounded-lg bg-[var(--cal-brand)] text-[var(--cal-brand-text)] disabled:opacity-50"
            aria-label="Send prompt"
          >
            <Send className="h-4 w-4" />
          </button>
        )}
      </form>
    </aside>
  );
}
