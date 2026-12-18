import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { WORKSPACE_STORAGE_KEY } from '../../cal/storage';
import { setRequireRuntimeOverride } from '../runtime';

describe('Cal.diy Nimi App integration & UI workflows', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setRequireRuntimeOverride(null);
  });

  afterEach(() => {
    setRequireRuntimeOverride(null);
    document.querySelectorAll('nimi-shell').forEach((el) => el.remove());
  });

  it('mounts clean monochrome studio without <nimi-model-pill> outside the AI drawer and navigates all 4 views', () => {
    render(<App />);

    // Event Types Studio loads immediately with starter event types
    expect(screen.getByText('15 Min Quick Chat')).toBeInTheDocument();
    expect(screen.getByText('30 Min Product Demo')).toBeInTheDocument();
    expect(screen.getByText('45 Min Architecture Review')).toBeInTheDocument();
    expect(screen.getByText('60 Min Advisory Session')).toBeInTheDocument();

    // ZERO <nimi-model-pill> mounted outside the AI drawer
    expect(document.querySelector('nimi-model-pill')).toBeNull();

    // Navigate to Bookings and verify deterministic hooks
    fireEvent.click(screen.getByTestId('cal-nav-bookings'));
    const initialCount = Number(screen.getByTestId('cal-booking-count').textContent);
    expect(initialCount).toBeGreaterThanOrEqual(4);
    expect(screen.getAllByTestId('cal-booking-row').length).toBe(initialCount);

    // Navigate to Availability
    fireEvent.click(screen.getByTestId('cal-nav-availability'));
    expect(screen.getByText('Weekly Hours')).toBeInTheDocument();
    expect(screen.getByText('Date Overrides')).toBeInTheDocument();

    // Navigate to Booking Page Preview
    fireEvent.click(screen.getByTestId('cal-nav-preview'));
    expect(screen.getByText('Live Booking Page Preview')).toBeInTheDocument();
  });

  it('mounts <nimi-model-pill slot-id="scheduler"> inside AI drawer, parses booking, and saves into Bookings', async () => {
    const streamTurn = vi.fn(async () => ({
      cancel: vi.fn(),
      async *[Symbol.asyncIterator]() {
        yield {
          type: 'delta',
          text: JSON.stringify({
            kind: 'booking',
            title: 'Technical Discovery Call',
            attendeeName: 'Maya Lin',
            attendeeEmail: 'maya@horizonlabs.io',
            attendeeCompany: 'Horizon Labs',
            date: '2028-05-16',
            startTime: '14:00',
            durationMinutes: 45,
            timezone: 'America/New_York',
            locationType: 'video',
            notes: 'API integration discussion',
          }),
        };
        yield { type: 'completed' };
      },
    }));

    setRequireRuntimeOverride(async () => ({
      ok: true,
      scope: {
        signal: new AbortController().signal,
        client: { ai: { text: { streamTurn } } },
      } as never,
    }));

    render(<App />);
    const beforeCount = Number(screen.getByTestId('cal-booking-count').textContent);

    fireEvent.click(screen.getByTestId('cal-open-ai-btn'));
    const drawer = screen.getByTestId('cal-ai-drawer');
    expect(drawer).toBeInTheDocument();

    const pill = drawer.querySelector('nimi-model-pill');
    expect(pill).not.toBeNull();
    expect(pill?.getAttribute('slot-id')).toBe('scheduler');

    fireEvent.click(screen.getByTestId('cal-ai-sample-btn'));
    expect((screen.getByTestId('cal-ai-input') as HTMLTextAreaElement).value).toContain(
      'Maya Lin',
    );

    fireEvent.click(screen.getByTestId('cal-ai-parse-btn'));
    const saveBtn = await screen.findByTestId('cal-ai-save-booking-btn');
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(Number(screen.getByTestId('cal-booking-count').textContent)).toBe(beforeCount + 1);
    });
    expect(screen.getByText('Maya Lin')).toBeInTheDocument();
    expect(screen.getByText('Technical Discovery Call')).toBeInTheDocument();
  });

  it('surfaces cal-ai-error when the AI model emits a failure event', async () => {
    const streamTurn = vi.fn(async () => ({
      cancel: vi.fn(),
      async *[Symbol.asyncIterator]() {
        yield { type: 'failed', reasonCode: 'MODEL_UNAVAILABLE', actionHint: 'Check local model' };
      },
    }));

    setRequireRuntimeOverride(async () => ({
      ok: true,
      scope: {
        signal: new AbortController().signal,
        client: { ai: { text: { streamTurn } } },
      } as never,
    }));

    render(<App />);
    fireEvent.click(screen.getByTestId('cal-open-ai-btn'));
    fireEvent.click(screen.getByTestId('cal-ai-sample-btn'));
    fireEvent.click(screen.getByTestId('cal-ai-parse-btn'));

    const err = await screen.findByTestId('cal-ai-error');
    expect(err).toHaveTextContent('MODEL_UNAVAILABLE');
  });

  it('retains all local event types, availability, and bookings on transient nimi:scope-change disconnect', async () => {
    const mockShell = document.createElement('nimi-shell') as HTMLElement & { scope: unknown };
    mockShell.scope = null;
    document.body.appendChild(mockShell);

    render(<App />);
    fireEvent.click(screen.getByTestId('cal-nav-bookings'));
    const countBefore = Number(screen.getByTestId('cal-booking-count').textContent);
    const storedBefore = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    expect(storedBefore).toBeTruthy();

    act(() => {
      mockShell.dispatchEvent(
        new CustomEvent('nimi:scope-change', {
          detail: { scope: null, retained: true, reason: 'transient-disconnect' },
        }),
      );
    });

    expect(Number(screen.getByTestId('cal-booking-count').textContent)).toBe(countBefore);
    expect(screen.getAllByTestId('cal-booking-row').length).toBe(countBefore);
    expect(window.localStorage.getItem(WORKSPACE_STORAGE_KEY)).toBe(storedBefore);
  });
});
