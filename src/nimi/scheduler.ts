import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import type { CalLiveSnapshot } from '../cal/types';
import {
  CALDIY_AI_MAX_TOKENS,
  getAccountEpoch,
  getRequireRuntimeFn,
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  SLOT_SCHEDULER,
  type RequireRuntimeFn,
} from './runtime';

export const SCHEDULER_SAFETY_NOTICE =
  'Advisory only — AI Scheduling Assistant reads your live Cal.diy schedule and drafts agendas or reschedule replies, but never creates, reschedules, or cancels bookings automatically.';

export const SCHEDULER_QUICK_PROMPTS = [
  {
    id: 'agenda-brief',
    label: 'Daily briefing & priorities',
    prompt:
      'Summarize my upcoming confirmed and pending bookings, highlight tight back-to-back windows, and propose concise preparation bullets.',
  },
  {
    id: 'reschedule-note',
    label: 'Draft polite reschedule note',
    prompt:
      'Draft a courteous reschedule email referencing my current availability windows without changing any booking automatically.',
  },
  {
    id: 'event-type-audit',
    label: 'Audit event types & buffers',
    prompt:
      'Review my active event types and availability schedules and recommend clearer descriptions or focus-time protection.',
  },
] as const;

export type SchedulerStreamResult =
  | { readonly status: 'completed'; readonly text: string }
  | { readonly status: 'canceled'; readonly text: string }
  | { readonly status: 'connection-required' }
  | { readonly status: 'failed'; readonly message: string; readonly text: string };

export interface StreamSchedulerOptions {
  readonly prompt: string;
  readonly snapshot: CalLiveSnapshot | null;
  readonly serverOrigin?: string | null;
  readonly signal?: AbortSignal;
  readonly onDelta?: (chunk: string, fullText: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

export function buildSchedulerMessages(
  prompt: string,
  snapshot: CalLiveSnapshot | null,
  serverOrigin?: string | null,
): readonly NimiLocalAppTextMessage[] {
  const context = snapshot
    ? {
        connected: true,
        serverOrigin: serverOrigin ?? null,
        fetchedAt: snapshot.fetchedAt,
        host: {
          name: snapshot.me.name,
          timeZone: snapshot.me.timeZone,
        },
        eventTypes: snapshot.eventTypes.slice(0, 15).map((et) => ({
          id: et.id,
          title: et.title,
          slug: et.slug,
          lengthInMinutes: et.lengthInMinutes,
          hidden: et.hidden ?? false,
        })),
        bookings: snapshot.bookings.slice(0, 20).map((b) => ({
          uid: b.uid,
          title: b.title,
          status: b.status,
          start: b.start,
          end: b.end,
          attendees: b.attendees.map((a) => ({ name: a.name, timeZone: a.timeZone })),
        })),
        schedules: snapshot.schedules.slice(0, 6).map((s) => ({
          id: s.id,
          name: s.name,
          timeZone: s.timeZone,
          isDefault: s.isDefault,
          availability: s.availability,
        })),
      }
    : {
        connected: false,
        note: 'No live Cal.com / Cal.diy server is currently connected. Do not invent bookings or attendees.',
      };

  return [
    {
      role: 'system',
      text: [
        'You are the Cal.diy AI Scheduling Assistant for a real Cal.com / self-hosted Cal.diy API v2 companion.',
        'STRICT BOUNDARY: You are strictly advisory. Never claim that you modified, created, confirmed, or cancelled a booking.',
        'Ground all observations in the live schedule JSON provided below (API keys and attendee emails are intentionally excluded).',
      ].join('\n'),
    },
    {
      role: 'user',
      text: [
        `Request: ${prompt.trim() || 'Summarize my upcoming bookings and open scheduling risks.'}`,
        '',
        'Live Cal.diy API v2 Context:',
        JSON.stringify(context, null, 2),
      ].join('\n'),
    },
  ];
}

export async function streamSchedulerAdvice(
  options: StreamSchedulerOptions,
): Promise<SchedulerStreamResult> {
  const startEpoch = getAccountEpoch();
  const requireFn = getRequireRuntimeFn(options.requireRuntimeFn);
  const runtime = await requireFn({
    feature: 'AI Scheduling Assistant',
    action: 'ai',
    slotId: SLOT_SCHEDULER,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (startEpoch !== getAccountEpoch()) {
    return { status: 'canceled', text: '' };
  }
  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required' };
  }

  const { scope } = runtime;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { status: 'canceled', text: '' };
  }

  const turnInput: NimiLocalAppTextTurnInput = {
    selection: { slotId: SLOT_SCHEDULER },
    messages: buildSchedulerMessages(options.prompt, options.snapshot, options.serverOrigin),
    maxTokens: CALDIY_AI_MAX_TOKENS,
    temperature: 0.35,
  };

  let fullText = '';
  let aborted = false;
  let cancelStreamFn: (() => Promise<void>) | null = null;

  const cancelStream = () => {
    if (aborted) return;
    aborted = true;
    void cancelStreamFn?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(cancelStream);
  options.signal?.addEventListener('abort', cancelStream, { once: true });
  scope.signal.addEventListener('abort', cancelStream, { once: true });

  try {
    const stream = await scope.client.ai.text.streamTurn(turnInput);
    cancelStreamFn = () => Promise.resolve(stream.cancel());

    if (aborted || startEpoch !== getAccountEpoch() || options.signal?.aborted || scope.signal.aborted) {
      await Promise.resolve(stream.cancel()).catch(() => undefined);
      return { status: 'canceled', text: fullText };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (aborted || startEpoch !== getAccountEpoch() || options.signal?.aborted || scope.signal.aborted) {
        await Promise.resolve(stream.cancel()).catch(() => undefined);
        return { status: 'canceled', text: fullText };
      }
      if (event.type === 'delta' && event.text) {
        fullText += event.text;
        options.onDelta?.(event.text, fullText);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'AI Scheduling Assistant failed'}${hint}`,
          text: fullText,
        };
      } else if (event.type === 'completed') {
        return startEpoch !== getAccountEpoch()
          ? { status: 'canceled', text: '' }
          : { status: 'completed', text: fullText };
      }
    }
    return aborted || startEpoch !== getAccountEpoch()
      ? { status: 'canceled', text: '' }
      : { status: 'completed', text: fullText };
  } catch (error) {
    if (aborted || startEpoch !== getAccountEpoch() || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: fullText };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      text: fullText,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal.removeEventListener('abort', cancelStream);
  }
}
