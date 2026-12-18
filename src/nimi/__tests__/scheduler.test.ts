import { describe, expect, it, vi } from 'vitest';
import { createStarterWorkspace } from '../../cal/starterData';
import { zonedDateTimeToUtcIso } from '../../cal/timezones';
import {
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  type RequireRuntimeFn,
} from '../runtime';
import {
  parseAiSchedulingResponse,
  SLOT_SCHEDULER,
  streamAgendaPrepBrief,
  streamParseSchedulingRequest,
} from '../scheduler';

function makeMockStreamTurn(events: readonly Record<string, unknown>[]) {
  return vi.fn(async () => ({
    cancel: vi.fn(),
    async *[Symbol.asyncIterator]() {
      for (const ev of events) {
        yield ev;
      }
    },
  }));
}

describe('Nimi AI Scheduling Assistant', () => {
  it('parses fenced booking JSON with EST timezone conversion and live conflict detection', () => {
    const nowIso = '2026-06-15T12:00:00.000Z';
    const ws = createStarterWorkspace(nowIso);
    const existingStart = ws.bookings[0].startIso;
    const conflictDate = existingStart.slice(0, 10);

    const raw = [
      '```json',
      JSON.stringify({
        kind: 'booking',
        title: 'Technical Discovery Call',
        attendeeName: 'Maya Lin',
        attendeeEmail: 'maya@horizonlabs.io',
        attendeeCompany: 'Horizon Labs',
        date: '2026-06-23',
        startTime: '2:00 pm',
        durationMinutes: 45,
        timezone: 'EST',
        locationType: 'video',
        notes: 'API integration walkthrough',
      }),
      '```',
    ].join('\n');

    const parsed = parseAiSchedulingResponse(raw, 'Set up call with Maya Lin', ws, nowIso);
    expect(parsed).not.toBeNull();
    expect(parsed?.kind).toBe('booking');
    if (parsed?.kind === 'booking') {
      expect(parsed.title).toBe('Technical Discovery Call');
      expect(parsed.attendeeName).toBe('Maya Lin');
      expect(parsed.attendeeEmail).toBe('maya@horizonlabs.io');
      expect(parsed.attendeeCompany).toBe('Horizon Labs');
      expect(parsed.timezone).toBe('America/New_York');
      expect(parsed.durationMinutes).toBe(45);
      expect(parsed.startIso).toBe(
        zonedDateTimeToUtcIso('2026-06-23', '14:00', 'America/New_York'),
      );
      expect(parsed.eventTypeId).toBe('evt_arch_review'); // Matched 45-min event type
      expect(parsed.hasConflict).toBe(false);
    }

    // Verify conflict flag turns true when scheduled right on top of existing starter booking
    const conflictingRaw = JSON.stringify({
      kind: 'booking',
      title: 'Overlapping Demo',
      attendeeName: 'Sam',
      attendeeEmail: 'sam@test.io',
      date: conflictDate,
      startTime: '10:00',
      durationMinutes: 30,
      timezone: 'America/New_York',
    });
    const conflicted = parseAiSchedulingResponse(conflictingRaw, 'conflict', ws, nowIso);
    expect(conflicted?.kind).toBe('booking');
    if (conflicted?.kind === 'booking') {
      expect(conflicted.hasConflict).toBe(true);
      expect(conflicted.conflictingBookingTitle).toContain('Elena Vance');
    }
  });

  it('parses event_type drafts with buffers and custom questions', () => {
    const ws = createStarterWorkspace('2026-06-15T12:00:00.000Z');
    const raw = JSON.stringify({
      kind: 'event_type',
      title: 'Onboarding Kickoff',
      durationMinutes: 25,
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 10,
      locationType: 'video',
      customQuestions: [{ label: 'Team Size', type: 'text', required: true }],
    });

    const parsed = parseAiSchedulingResponse(raw, 'Create onboarding event type', ws);
    expect(parsed?.kind).toBe('event_type');
    if (parsed?.kind === 'event_type') {
      expect(parsed.slug).toBe('onboarding-kickoff');
      expect(parsed.durationMinutes).toBe(25);
      expect(parsed.bufferBeforeMinutes).toBe(5);
      expect(parsed.bufferAfterMinutes).toBe(10);
      expect(parsed.customQuestions).toHaveLength(1);
      expect(parsed.customQuestions[0].label).toBe('Team Size');
    }
  });

  it('streams booking parse over the scheduler slot with action="ai"', async () => {
    const ws = createStarterWorkspace('2026-06-15T12:00:00.000Z');
    const streamTurn = makeMockStreamTurn([
      {
        type: 'delta',
        text: JSON.stringify({
          kind: 'booking',
          title: 'Technical Discovery Call',
          attendeeName: 'Maya Lin',
          attendeeEmail: 'maya@horizonlabs.io',
          attendeeCompany: 'Horizon Labs',
          date: '2026-06-23',
          startTime: '14:00',
          durationMinutes: 45,
          timezone: 'America/New_York',
          locationType: 'video',
          notes: 'API integration',
        }),
      },
      { type: 'completed' },
    ]);

    const guardMock = vi.fn<RequireRuntimeFn>(async () => ({
      ok: true,
      scope: {
        signal: new AbortController().signal,
        client: {
          ai: { text: { streamTurn } },
        },
      } as never,
    }));

    const outcome = await streamParseSchedulingRequest({
      noteText: '45-min Technical Discovery Call with Maya Lin next Tuesday at 2pm EST',
      workspace: ws,
      referenceNowIso: '2026-06-15T12:00:00.000Z',
      requireRuntimeFn: guardMock,
    });

    expect(guardMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ai', slotId: SLOT_SCHEDULER }),
    );
    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({ selection: { slotId: SLOT_SCHEDULER } }),
    );
    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed' && outcome.draft.kind === 'booking') {
      expect(outcome.draft.attendeeName).toBe('Maya Lin');
    }
  });

  it('returns connection-required cleanly when runtime is not connected', async () => {
    const ws = createStarterWorkspace('2026-06-15T12:00:00.000Z');
    const blockedGuard: RequireRuntimeFn = async () => ({
      ok: false,
      reason: 'disconnected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: true,
    });

    const outcome = await streamParseSchedulingRequest({
      noteText: 'Schedule 30m call tomorrow',
      workspace: ws,
      requireRuntimeFn: blockedGuard,
    });

    expect(outcome).toEqual({ status: 'connection-required' });
  });

  it('streams Agenda Prep & Time-Protection Brief over the scheduler slot', async () => {
    const ws = createStarterWorkspace('2026-06-15T12:00:00.000Z');
    const streamTurn = makeMockStreamTurn([
      { type: 'delta', text: '## Upcoming Meeting Prep\n- Elena Vance: verify .ics fidelity\n' },
      { type: 'delta', text: '## Time Protection\n- Block Wednesday 09:00–11:00 for deep work.' },
      { type: 'completed' },
    ]);

    const deltas: string[] = [];
    const outcome = await streamAgendaPrepBrief({
      workspace: ws,
      focusPrompt: 'Protect morning deep work',
      referenceNowIso: '2026-06-15T12:00:00.000Z',
      onDelta: (d) => deltas.push(d),
      requireRuntimeFn: async () => ({
        ok: true,
        scope: {
          signal: new AbortController().signal,
          client: { ai: { text: { streamTurn } } },
        } as never,
      }),
    });

    expect(outcome.status).toBe('completed');
    expect(deltas).toHaveLength(2);
    if (outcome.status === 'completed') {
      expect(outcome.brief).toContain('Upcoming Meeting Prep');
      expect(outcome.brief).toContain('Time Protection');
    }
  });
});
