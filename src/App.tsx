import {
  Calendar,
  Clock,
  Download,
  ExternalLink,
  Link2,
  Monitor,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { classifyBookings, createId, slugifyTitle } from './cal/engine';
import { createStarterWorkspace } from './cal/starterData';
import {
  downloadWorkspaceJson,
  loadWorkspace,
  parseImportedWorkspaceJson,
  saveWorkspace,
} from './cal/storage';
import type {
  AvailabilitySchedule,
  Booking,
  CalNavSection,
  CalWorkspace,
  EventType,
  ThemePreference,
} from './cal/types';
import { AiSchedulerDrawer } from './components/AiSchedulerDrawer';
import { AvailabilityView } from './components/AvailabilityView';
import { BookingPreviewView } from './components/BookingPreviewView';
import { BookingsView } from './components/BookingsView';
import { CalLogoMark } from './components/CalLogo';
import { EventTypesView } from './components/EventTypesView';
import { attachCalDiyBookingsProvider } from './nimi/bookings-provider';
import { startPassiveNimiLifecycleObserver } from './nimi/runtime';

function applyThemeClass(theme: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const useDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', useDark);
}

export function App() {
  const [workspace, setWorkspace] = useState<CalWorkspace>(() => loadWorkspace());
  const [activeNav, setActiveNav] = useState<CalNavSection>('event-types');
  const [previewEventTypeId, setPreviewEventTypeId] = useState<string>(
    () => workspace.eventTypes[0]?.id ?? '',
  );
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [toast, setToast] = useState<string>('');
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const workspaceRef = useRef<CalWorkspace>(workspace);
  workspaceRef.current = workspace;

  // Persist workspace to localStorage on every update
  useEffect(() => {
    saveWorkspace(workspace);
  }, [workspace]);

  // Apply light/dark/system monochrome theme
  useEffect(() => {
    applyThemeClass(workspace.preferences.theme);
    if (workspace.preferences.theme !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => applyThemeClass('system');
    mq.addEventListener?.('change', listener);
    return () => mq.removeEventListener?.('change', listener);
  }, [workspace.preferences.theme]);

  // Passively bind Nimi lifecycle & cross-app bookings provider.
  // NEVER prompts on load and NEVER clears local workspace on transient disconnect.
  useEffect(() => {
    const stopLifecycle = startPassiveNimiLifecycleObserver();
    const stopProvider = attachCalDiyBookingsProvider({
      readWorkspace: () => workspaceRef.current,
    });
    return () => {
      stopProvider();
      stopLifecycle();
    };
  }, []);

  const flashToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 2800);
  };

  const activeSchedule = useMemo(
    () =>
      workspace.schedules.find((s) => s.id === workspace.activeScheduleId) ??
      workspace.schedules[0],
    [workspace.schedules, workspace.activeScheduleId],
  );

  const classified = useMemo(() => classifyBookings(workspace.bookings), [workspace.bookings]);

  // Event Types handlers
  const handleSaveEventType = (eventType: EventType) => {
    setWorkspace((prev) => {
      const exists = prev.eventTypes.some((e) => e.id === eventType.id);
      return {
        ...prev,
        eventTypes: exists
          ? prev.eventTypes.map((e) => (e.id === eventType.id ? eventType : e))
          : [eventType, ...prev.eventTypes],
      };
    });
    flashToast(`Saved "${eventType.title}"`);
  };

  const handleToggleEventTypeActive = (id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      eventTypes: prev.eventTypes.map((e) =>
        e.id === id ? { ...e, active: !e.active, updatedAt: new Date().toISOString() } : e,
      ),
    }));
  };

  const handleDuplicateEventType = (id: string) => {
    setWorkspace((prev) => {
      const source = prev.eventTypes.find((e) => e.id === id);
      if (!source) return prev;
      const now = new Date().toISOString();
      const copyTitle = `${source.title} (Copy)`;
      const copy: EventType = {
        ...source,
        id: createId('evt'),
        title: copyTitle,
        slug: slugifyTitle(`${source.slug}-copy`),
        customQuestions: source.customQuestions.map((q) => ({ ...q, id: createId('q') })),
        createdAt: now,
        updatedAt: now,
      };
      return {
        ...prev,
        eventTypes: [...prev.eventTypes, copy],
      };
    });
    flashToast('Event type duplicated');
  };

  const handleDeleteEventType = (id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      eventTypes: prev.eventTypes.filter((e) => e.id !== id),
    }));
    flashToast('Event type removed');
  };

  const handlePreviewEventType = (id: string) => {
    setPreviewEventTypeId(id);
    setActiveNav('preview');
  };

  // Availability handlers
  const handleSelectSchedule = (id: string) => {
    setWorkspace((prev) => ({ ...prev, activeScheduleId: id }));
  };

  const handleUpdateSchedule = (schedule: AvailabilitySchedule) => {
    setWorkspace((prev) => ({
      ...prev,
      schedules: prev.schedules.map((s) => (s.id === schedule.id ? schedule : s)),
    }));
  };

  const handleCreateSchedule = (schedule: AvailabilitySchedule) => {
    setWorkspace((prev) => ({
      ...prev,
      activeScheduleId: schedule.id,
      schedules: [...prev.schedules, schedule],
    }));
    flashToast(`Created schedule "${schedule.name}"`);
  };

  const handleSetDefaultSchedule = (id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      schedules: prev.schedules.map((s) => ({ ...s, isDefault: s.id === id })),
    }));
    flashToast('Updated default schedule');
  };

  const handleDeleteSchedule = (id: string) => {
    setWorkspace((prev) => {
      if (prev.schedules.length <= 1) return prev;
      const remaining = prev.schedules.filter((s) => s.id !== id);
      const hasDefault = remaining.some((s) => s.isDefault);
      const normalized = hasDefault
        ? remaining
        : remaining.map((s, idx) => ({ ...s, isDefault: idx === 0 }));
      return {
        ...prev,
        activeScheduleId:
          prev.activeScheduleId === id ? normalized[0].id : prev.activeScheduleId,
        schedules: normalized,
      };
    });
    flashToast('Schedule deleted');
  };

  // Bookings handlers
  const handleAddBooking = (booking: Booking) => {
    setWorkspace((prev) => ({
      ...prev,
      bookings: [booking, ...prev.bookings],
    }));
    flashToast(`Booked "${booking.eventTypeTitle}" with ${booking.attendeeName}`);
  };

  const handleCancelBooking = (bookingId: string, reason: string) => {
    setWorkspace((prev) => ({
      ...prev,
      bookings: prev.bookings.map((b) =>
        b.id === bookingId
          ? {
              ...b,
              status: 'cancelled',
              cancellationReason: reason || undefined,
              updatedAt: new Date().toISOString(),
            }
          : b,
      ),
    }));
    flashToast('Booking cancelled');
  };

  const handleRestoreBooking = (bookingId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      bookings: prev.bookings.map((b) =>
        b.id === bookingId
          ? {
              ...b,
              status: 'confirmed',
              cancellationReason: undefined,
              updatedAt: new Date().toISOString(),
            }
          : b,
      ),
    }));
    flashToast('Booking restored');
  };

  const handleRescheduleBooking = (bookingId: string, startIso: string, endIso: string) => {
    setWorkspace((prev) => ({
      ...prev,
      bookings: prev.bookings.map((b) =>
        b.id === bookingId
          ? {
              ...b,
              startIso,
              endIso,
              updatedAt: new Date().toISOString(),
            }
          : b,
      ),
    }));
    flashToast('Booking rescheduled');
  };

  // Preferences & Workspace Backup
  const handleChangeViewerTimezone = (tz: string) => {
    setWorkspace((prev) => ({
      ...prev,
      preferences: { ...prev.preferences, viewerTimezone: tz },
    }));
  };

  const handleToggleTimeFormat = () => {
    setWorkspace((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        timeFormat: prev.preferences.timeFormat === '12h' ? '24h' : '12h',
      },
    }));
  };

  const handleCycleTheme = () => {
    setWorkspace((prev) => {
      const order: readonly ThemePreference[] = ['system', 'light', 'dark'];
      const next = order[(order.indexOf(prev.preferences.theme) + 1) % order.length];
      return {
        ...prev,
        preferences: { ...prev.preferences, theme: next },
      };
    });
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseImportedWorkspaceJson(text);
      if (!parsed.ok) {
        flashToast(parsed.error);
        return;
      }
      setWorkspace(parsed.workspace);
      flashToast('Workspace imported cleanly');
    } catch {
      flashToast('Failed to read workspace file');
    }
  };

  const handleResetDemo = () => {
    const starter = createStarterWorkspace();
    setWorkspace(starter);
    setPreviewEventTypeId(starter.eventTypes[0]?.id ?? '');
    flashToast('Starter schedule restored');
  };

  const navItems: readonly {
    readonly id: CalNavSection;
    readonly testId: string;
    readonly label: string;
    readonly icon: typeof Link2;
  }[] = [
    { id: 'event-types', testId: 'cal-nav-event-types', label: 'Event Types', icon: Link2 },
    { id: 'bookings', testId: 'cal-nav-bookings', label: 'Bookings', icon: Calendar },
    { id: 'availability', testId: 'cal-nav-availability', label: 'Availability', icon: Clock },
    { id: 'preview', testId: 'cal-nav-preview', label: 'Booking Page', icon: ExternalLink },
  ];

  const themeIcon =
    workspace.preferences.theme === 'dark' ? (
      <Moon className="h-3.5 w-3.5" aria-hidden="true" />
    ) : workspace.preferences.theme === 'light' ? (
      <Sun className="h-3.5 w-3.5" aria-hidden="true" />
    ) : (
      <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
    );

  return (
    <div className="flex h-full min-h-screen flex-col bg-[var(--cal-bg-muted)] text-[var(--cal-text-emphasis)] md:flex-row">
      {/* Authentic Cal.diy Monochrome Sidebar */}
      <aside className="flex w-full shrink-0 flex-col border-b border-[var(--cal-border-subtle)] bg-[var(--cal-bg)] md:w-60 md:border-b-0 md:border-r">
        {/* Brand Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-4">
          <div className="flex items-center gap-2.5">
            <CalLogoMark className="h-7 w-7 shrink-0" />
            <div>
              <div className="text-sm font-bold tracking-tight text-[var(--cal-text-emphasis)]">
                Cal.diy
              </div>
              <div className="font-mono text-[10px] text-[var(--cal-text-subtle)]">
                /{workspace.host.username} · {workspace.host.name}
              </div>
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Main scheduling navigation" className="flex-1 space-y-1 px-2.5 py-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                onClick={() => setActiveNav(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--cal-bg-subtle)] text-[var(--cal-text-emphasis)]'
                    : 'text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-muted)] hover:text-[var(--cal-text-emphasis)]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'bookings' && (
                  <span
                    data-testid="cal-booking-count"
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                      active
                        ? 'bg-[var(--cal-brand)] text-[var(--cal-brand-text)]'
                        : 'bg-[var(--cal-bg-emphasis)] text-[var(--cal-text)]'
                    }`}
                  >
                    {classified.upcoming.length}
                  </span>
                )}
              </button>
            );
          })}

          {/* On-demand AI Scheduling Assistant Trigger */}
          <div className="pt-3">
            <button
              type="button"
              data-testid="cal-open-ai-btn"
              onClick={() => setAiDrawerOpen(true)}
              className="cal-shadow-button flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--cal-brand)] px-3 py-2 text-xs font-semibold text-[var(--cal-brand-text)] transition-colors hover:bg-[var(--cal-brand-hover)]"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>AI Assistant</span>
            </button>
          </div>
        </nav>

        {/* Bottom Workspace Utilities */}
        <div className="space-y-1.5 border-t border-[var(--cal-border-subtle)] p-3 text-[11px]">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                downloadWorkspaceJson(workspace);
                flashToast('Exported workspace JSON');
              }}
              className="inline-flex items-center justify-center gap-1 rounded-md border border-[var(--cal-border-subtle)] bg-[var(--cal-bg)] px-2 py-1.5 font-medium text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              Export
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1 rounded-md border border-[var(--cal-border-subtle)] bg-[var(--cal-bg)] px-2 py-1.5 font-medium text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
            >
              <Upload className="h-3 w-3" aria-hidden="true" />
              Import
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
              aria-label="Import workspace JSON"
            />
          </div>

          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={handleCycleTheme}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-[var(--cal-border-subtle)] bg-[var(--cal-bg)] px-2 py-1.5 font-medium capitalize text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
            >
              {themeIcon}
              <span>{workspace.preferences.theme}</span>
            </button>
            <button
              type="button"
              onClick={handleResetDemo}
              title="Reset starter schedule"
              aria-label="Reset starter schedule"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--cal-border-subtle)] bg-[var(--cal-bg)] text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <main className="relative flex-1 overflow-y-auto px-5 py-6 sm:px-8">
        {toast && (
          <div
            role="status"
            className="fixed bottom-5 right-5 z-30 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-brand)] px-4 py-2 text-xs font-semibold text-[var(--cal-brand-text)] shadow-lg"
          >
            {toast}
          </div>
        )}

        {activeNav === 'event-types' && (
          <EventTypesView
            host={workspace.host}
            eventTypes={workspace.eventTypes}
            onSaveEventType={handleSaveEventType}
            onToggleActive={handleToggleEventTypeActive}
            onDuplicateEventType={handleDuplicateEventType}
            onDeleteEventType={handleDeleteEventType}
            onPreviewEventType={handlePreviewEventType}
          />
        )}

        {activeNav === 'bookings' && (
          <BookingsView
            host={workspace.host}
            bookings={workspace.bookings}
            eventTypes={workspace.eventTypes}
            activeSchedule={activeSchedule}
            viewerTimezone={workspace.preferences.viewerTimezone}
            timeFormat={workspace.preferences.timeFormat}
            onChangeViewerTimezone={handleChangeViewerTimezone}
            onToggleTimeFormat={handleToggleTimeFormat}
            onCancelBooking={handleCancelBooking}
            onRestoreBooking={handleRestoreBooking}
            onRescheduleBooking={handleRescheduleBooking}
          />
        )}

        {activeNav === 'availability' && (
          <AvailabilityView
            schedules={workspace.schedules}
            activeScheduleId={activeSchedule.id}
            onSelectSchedule={handleSelectSchedule}
            onUpdateSchedule={handleUpdateSchedule}
            onCreateSchedule={handleCreateSchedule}
            onSetDefaultSchedule={handleSetDefaultSchedule}
            onDeleteSchedule={handleDeleteSchedule}
          />
        )}

        {activeNav === 'preview' && (
          <BookingPreviewView
            host={workspace.host}
            eventTypes={workspace.eventTypes}
            selectedEventTypeId={previewEventTypeId}
            activeSchedule={activeSchedule}
            bookings={workspace.bookings}
            viewerTimezone={workspace.preferences.viewerTimezone}
            timeFormat={workspace.preferences.timeFormat}
            onSelectEventType={setPreviewEventTypeId}
            onChangeViewerTimezone={handleChangeViewerTimezone}
            onToggleTimeFormat={handleToggleTimeFormat}
            onConfirmBooking={handleAddBooking}
            onOpenBookings={() => setActiveNav('bookings')}
          />
        )}
      </main>

      {/* On-Demand AI Scheduling Assistant Drawer */}
      <AiSchedulerDrawer
        open={aiDrawerOpen}
        workspace={workspace}
        onClose={() => setAiDrawerOpen(false)}
        onAddBooking={(booking) => {
          handleAddBooking(booking);
          setActiveNav('bookings');
        }}
        onAddEventType={(eventType) => {
          handleSaveEventType(eventType);
          setActiveNav('event-types');
        }}
      />
    </div>
  );
}

export default App;
