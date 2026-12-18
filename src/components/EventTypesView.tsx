import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  HelpCircle,
  Link2,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { createId, slugifyTitle } from '../cal/engine';
import {
  LOCATION_META,
  type CustomQuestion,
  type CustomQuestionType,
  type EventType,
  type HostProfile,
  type LocationType,
} from '../cal/types';

export interface EventTypesViewProps {
  readonly host: HostProfile;
  readonly eventTypes: readonly EventType[];
  readonly onSaveEventType: (eventType: EventType) => void;
  readonly onToggleActive: (id: string) => void;
  readonly onDuplicateEventType: (id: string) => void;
  readonly onDeleteEventType: (id: string) => void;
  readonly onPreviewEventType: (id: string) => void;
}

const DURATION_PRESETS = [15, 30, 45, 60, 90] as const;
const BUFFER_PRESETS = [0, 5, 10, 15, 30] as const;

function LocationIcon({ type, className = 'h-3.5 w-3.5' }: { readonly type: LocationType; readonly className?: string }) {
  if (type === 'in_person') return <MapPin className={className} aria-hidden="true" />;
  if (type === 'phone') return <Phone className={className} aria-hidden="true" />;
  return <Video className={className} aria-hidden="true" />;
}

interface EditorDraft {
  id: string | null;
  title: string;
  slug: string;
  slugTouched: boolean;
  description: string;
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  locationType: LocationType;
  locationDetail: string;
  active: boolean;
  customQuestions: CustomQuestion[];
}

function createEmptyDraft(): EditorDraft {
  return {
    id: null,
    title: '',
    slug: '',
    slugTouched: false,
    description: '',
    durationMinutes: 30,
    bufferBeforeMinutes: 5,
    bufferAfterMinutes: 10,
    locationType: 'video',
    locationDetail: LOCATION_META.video.defaultDetail,
    active: true,
    customQuestions: [],
  };
}

function draftFromEventType(et: EventType): EditorDraft {
  return {
    id: et.id,
    title: et.title,
    slug: et.slug,
    slugTouched: true,
    description: et.description,
    durationMinutes: et.durationMinutes,
    bufferBeforeMinutes: et.bufferBeforeMinutes,
    bufferAfterMinutes: et.bufferAfterMinutes,
    locationType: et.locationType,
    locationDetail: et.locationDetail,
    active: et.active,
    customQuestions: et.customQuestions.map((q) => ({ ...q })),
  };
}

export function EventTypesView({
  host,
  eventTypes,
  onSaveEventType,
  onToggleActive,
  onDuplicateEventType,
  onDeleteEventType,
  onPreviewEventType,
}: EventTypesViewProps) {
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorDraft | null>(null);
  const [formError, setFormError] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return eventTypes;
    return eventTypes.filter(
      (et) =>
        et.title.toLowerCase().includes(q) ||
        et.slug.toLowerCase().includes(q) ||
        et.description.toLowerCase().includes(q),
    );
  }, [eventTypes, search]);

  const handleCopyLink = async (et: EventType) => {
    const shareUrl = `https://cal.diy/${host.username}/${et.slug}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
    setCopiedId(et.id);
    window.setTimeout(() => setCopiedId((prev) => (prev === et.id ? null : prev)), 1800);
  };

  const openCreate = () => {
    setFormError('');
    setEditor(createEmptyDraft());
  };

  const openEdit = (et: EventType) => {
    setFormError('');
    setEditor(draftFromEventType(et));
  };

  const handleSubmitEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    if (!editor.title.trim()) {
      setFormError('Event type title is required.');
      return;
    }
    const duration = Math.max(5, Math.min(240, Math.round(editor.durationMinutes || 30)));
    const now = new Date().toISOString();
    const existing = editor.id ? eventTypes.find((et) => et.id === editor.id) : null;
    const saved: EventType = {
      id: existing?.id ?? createId('evt'),
      title: editor.title.trim(),
      slug: slugifyTitle(editor.slug.trim() || editor.title.trim()),
      description: editor.description.trim(),
      durationMinutes: duration,
      bufferBeforeMinutes: Math.max(0, Math.min(60, Math.round(editor.bufferBeforeMinutes || 0))),
      bufferAfterMinutes: Math.max(0, Math.min(60, Math.round(editor.bufferAfterMinutes || 0))),
      locationType: editor.locationType,
      locationDetail:
        editor.locationDetail.trim() || LOCATION_META[editor.locationType].defaultDetail,
      active: editor.active,
      customQuestions: editor.customQuestions
        .filter((q) => q.label.trim().length > 0)
        .map((q) => ({
          ...q,
          label: q.label.trim(),
        })),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    onSaveEventType(saved);
    setEditor(null);
  };

  const addCustomQuestion = () => {
    setEditor((prev) =>
      prev
        ? {
            ...prev,
            customQuestions: [
              ...prev.customQuestions,
              {
                id: createId('q'),
                label: '',
                type: 'text',
                required: false,
                placeholder: '',
              },
            ],
          }
        : prev,
    );
  };

  const updateQuestion = (id: string, patch: Partial<CustomQuestion>) => {
    setEditor((prev) =>
      prev
        ? {
            ...prev,
            customQuestions: prev.customQuestions.map((q) =>
              q.id === id ? { ...q, ...patch } : q,
            ),
          }
        : prev,
    );
  };

  const removeQuestion = (id: string) => {
    setEditor((prev) =>
      prev
        ? {
            ...prev,
            customQuestions: prev.customQuestions.filter((q) => q.id !== id),
          }
        : prev,
    );
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--cal-text-emphasis)]">
            Event Types
          </h1>
          <p className="mt-1 text-sm text-[var(--cal-text-subtle)]">
            Configure bookable session templates with durations, buffer padding, locations, and intake questions.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--cal-text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search event types..."
              aria-label="Search event types"
              className="w-52 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] py-1.5 pl-8 pr-3 text-xs text-[var(--cal-text-emphasis)] placeholder:text-[var(--cal-text-muted)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
            />
          </div>
          <button
            type="button"
            data-testid="cal-new-event-type-btn"
            onClick={openCreate}
            className="cal-shadow-button inline-flex items-center gap-1.5 rounded-lg bg-[var(--cal-brand)] px-3.5 py-2 text-xs font-semibold text-[var(--cal-brand-text)] transition-colors hover:bg-[var(--cal-brand-hover)]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New</span>
          </button>
        </div>
      </div>

      {/* Event Types List */}
      {filtered.length === 0 ? (
        <div className="cal-card p-10 text-center">
          <p className="text-sm font-semibold text-[var(--cal-text-emphasis)]">
            No matching event types
          </p>
          <p className="mt-1 text-xs text-[var(--cal-text-subtle)]">
            Create a new event type or clear your search filter.
          </p>
        </div>
      ) : (
        <div className="cal-card divide-y divide-[var(--cal-border-subtle)] overflow-hidden">
          {filtered.map((et) => {
            const hasBuffers = et.bufferBeforeMinutes > 0 || et.bufferAfterMinutes > 0;
            return (
              <div
                key={et.id}
                data-testid="cal-event-type-row"
                className={`flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-[var(--cal-bg-muted)]/60 sm:flex-row sm:items-center sm:justify-between ${
                  !et.active ? 'opacity-65' : ''
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <button
                      type="button"
                      onClick={() => openEdit(et)}
                      className="text-left text-sm font-semibold text-[var(--cal-text-emphasis)] hover:underline"
                    >
                      {et.title}
                    </button>
                    <span className="font-mono text-xs text-[var(--cal-text-subtle)]">
                      /{host.username}/{et.slug}
                    </span>
                    {!et.active && (
                      <span className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--cal-text-subtle)]">
                        Hidden
                      </span>
                    )}
                  </div>

                  {et.description && (
                    <p className="line-clamp-2 text-xs text-[var(--cal-text-subtle)]">
                      {et.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--cal-bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--cal-text)]">
                      <Clock className="h-3 w-3 text-[var(--cal-text-subtle)]" aria-hidden="true" />
                      {et.durationMinutes}m
                    </span>

                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--cal-bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--cal-text)]">
                      <LocationIcon type={et.locationType} className="h-3 w-3 text-[var(--cal-text-subtle)]" />
                      {LOCATION_META[et.locationType].label}
                    </span>

                    {hasBuffers && (
                      <span className="inline-flex items-center rounded-md border border-[var(--cal-border-subtle)] px-2 py-0.5 text-[11px] text-[var(--cal-text-subtle)]">
                        Buffer: {et.bufferBeforeMinutes}m before / {et.bufferAfterMinutes}m after
                      </span>
                    )}

                    {et.customQuestions.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[var(--cal-border-subtle)] px-2 py-0.5 text-[11px] text-[var(--cal-text-subtle)]">
                        <HelpCircle className="h-3 w-3" aria-hidden="true" />
                        {et.customQuestions.length}{' '}
                        {et.customQuestions.length === 1 ? 'question' : 'questions'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Controls */}
                <div className="flex shrink-0 items-center gap-2">
                  {/* Active Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={et.active}
                    aria-label={`Toggle ${et.title} visibility`}
                    onClick={() => onToggleActive(et.id)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                      et.active
                        ? 'border-[var(--cal-brand)] bg-[var(--cal-brand)]'
                        : 'border-[var(--cal-border)] bg-[var(--cal-bg-emphasis)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                        et.active
                          ? 'translate-x-4 bg-[var(--cal-brand-text)]'
                          : 'translate-x-0.5 bg-[var(--cal-bg)]'
                      }`}
                    />
                  </button>

                  <div className="inline-flex items-center rounded-lg border border-[var(--cal-border-subtle)] bg-[var(--cal-bg)]">
                    <button
                      type="button"
                      title="Open live booking preview"
                      onClick={() => onPreviewEventType(et.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-l-lg text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
                      aria-label={`Preview ${et.title}`}
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      title="Copy booking path"
                      onClick={() => void handleCopyLink(et)}
                      className="inline-flex h-8 w-8 items-center justify-center border-l border-[var(--cal-border-subtle)] text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
                      aria-label={`Copy link for ${et.title}`}
                    >
                      {copiedId === et.id ? (
                        <Check className="h-3.5 w-3.5 text-[var(--cal-success-text)]" aria-hidden="true" />
                      ) : (
                        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      title="Edit event type"
                      onClick={() => openEdit(et)}
                      className="inline-flex h-8 w-8 items-center justify-center border-l border-[var(--cal-border-subtle)] text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
                      aria-label={`Edit ${et.title}`}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      title="Duplicate event type"
                      onClick={() => onDuplicateEventType(et.id)}
                      className="inline-flex h-8 w-8 items-center justify-center border-l border-[var(--cal-border-subtle)] text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
                      aria-label={`Duplicate ${et.title}`}
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      title="Delete event type"
                      onClick={() => onDeleteEventType(et.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-r-lg border-l border-[var(--cal-border-subtle)] text-[var(--cal-text-subtle)] hover:bg-[var(--cal-error-bg)] hover:text-[var(--cal-error-text)]"
                      aria-label={`Delete ${et.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Event Type Editor Modal */}
      {editor && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cal-event-editor-title"
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--cal-border)] bg-[var(--cal-bg)] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--cal-border-subtle)] px-5 py-4">
              <div>
                <h2 id="cal-event-editor-title" className="text-base font-bold text-[var(--cal-text-emphasis)]">
                  {editor.id ? 'Edit Event Type' : 'Add a New Event Type'}
                </h2>
                <p className="text-xs text-[var(--cal-text-subtle)]">
                  Configure timing, buffer windows, location, and booking questions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditor(null)}
                aria-label="Close event type editor"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitEditor} className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-xs">
              {formError && (
                <div className="rounded-lg border border-[var(--cal-error-border)] bg-[var(--cal-error-bg)] px-3 py-2 font-medium text-[var(--cal-error-text)]">
                  {formError}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="et-title" className="mb-1 block font-semibold text-[var(--cal-text)]">
                    Title *
                  </label>
                  <input
                    id="et-title"
                    type="text"
                    required
                    value={editor.title}
                    onChange={(e) => {
                      const nextTitle = e.target.value;
                      setEditor((prev) =>
                        prev
                          ? {
                              ...prev,
                              title: nextTitle,
                              slug: prev.slugTouched ? prev.slug : slugifyTitle(nextTitle),
                            }
                          : prev,
                      );
                    }}
                    placeholder="e.g. 30 Min Strategy Call"
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="et-slug" className="mb-1 block font-semibold text-[var(--cal-text)]">
                    URL Slug
                  </label>
                  <div className="flex items-center rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg-muted)]">
                    <span className="px-2.5 text-[11px] text-[var(--cal-text-subtle)]">
                      /{host.username}/
                    </span>
                    <input
                      id="et-slug"
                      type="text"
                      value={editor.slug}
                      onChange={(e) =>
                        setEditor((prev) =>
                          prev ? { ...prev, slug: e.target.value, slugTouched: true } : prev,
                        )
                      }
                      placeholder="30-min-strategy-call"
                      className="w-full rounded-r-lg bg-[var(--cal-bg)] px-2.5 py-2 font-mono text-xs text-[var(--cal-text-emphasis)] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="et-desc" className="mb-1 block font-semibold text-[var(--cal-text)]">
                  Description
                </label>
                <textarea
                  id="et-desc"
                  rows={2}
                  value={editor.description}
                  onChange={(e) =>
                    setEditor((prev) => (prev ? { ...prev, description: e.target.value } : prev))
                  }
                  placeholder="Describe what attendees should expect from this session..."
                  className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                />
              </div>

              {/* Duration & Buffers */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="et-duration" className="mb-1 block font-semibold text-[var(--cal-text)]">
                    Duration (minutes)
                  </label>
                  <input
                    id="et-duration"
                    type="number"
                    min={5}
                    max={240}
                    step={5}
                    value={editor.durationMinutes}
                    onChange={(e) =>
                      setEditor((prev) =>
                        prev ? { ...prev, durationMinutes: Number(e.target.value) } : prev,
                      )
                    }
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {DURATION_PRESETS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          setEditor((prev) => (prev ? { ...prev, durationMinutes: m } : prev))
                        }
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          editor.durationMinutes === m
                            ? 'bg-[var(--cal-brand)] text-[var(--cal-brand-text)]'
                            : 'bg-[var(--cal-bg-subtle)] text-[var(--cal-text-subtle)] hover:text-[var(--cal-text-emphasis)]'
                        }`}
                      >
                        {m}m
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label htmlFor="et-buf-before" className="mb-1 block font-semibold text-[var(--cal-text)]">
                    Buffer Before
                  </label>
                  <select
                    id="et-buf-before"
                    value={editor.bufferBeforeMinutes}
                    onChange={(e) =>
                      setEditor((prev) =>
                        prev ? { ...prev, bufferBeforeMinutes: Number(e.target.value) } : prev,
                      )
                    }
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                  >
                    {BUFFER_PRESETS.map((m) => (
                      <option key={m} value={m}>
                        {m === 0 ? 'No buffer' : `${m} minutes`}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="et-buf-after" className="mb-1 block font-semibold text-[var(--cal-text)]">
                    Buffer After
                  </label>
                  <select
                    id="et-buf-after"
                    value={editor.bufferAfterMinutes}
                    onChange={(e) =>
                      setEditor((prev) =>
                        prev ? { ...prev, bufferAfterMinutes: Number(e.target.value) } : prev,
                      )
                    }
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                  >
                    {BUFFER_PRESETS.map((m) => (
                      <option key={m} value={m}>
                        {m === 0 ? 'No buffer' : `${m} minutes`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Location */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="et-loc-type" className="mb-1 block font-semibold text-[var(--cal-text)]">
                    Location Type
                  </label>
                  <select
                    id="et-loc-type"
                    value={editor.locationType}
                    onChange={(e) => {
                      const nextLoc = e.target.value as LocationType;
                      setEditor((prev) =>
                        prev
                          ? {
                              ...prev,
                              locationType: nextLoc,
                              locationDetail: LOCATION_META[nextLoc].defaultDetail,
                            }
                          : prev,
                      );
                    }}
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                  >
                    <option value="video">Video Link</option>
                    <option value="in_person">In Person</option>
                    <option value="phone">Phone Call</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="et-loc-detail" className="mb-1 block font-semibold text-[var(--cal-text)]">
                    Location Details / Meeting Link
                  </label>
                  <input
                    id="et-loc-detail"
                    type="text"
                    value={editor.locationDetail}
                    onChange={(e) =>
                      setEditor((prev) => (prev ? { ...prev, locationDetail: e.target.value } : prev))
                    }
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                  />
                </div>
              </div>

              {/* Custom Booking Questions */}
              <div className="space-y-2.5 rounded-xl border border-[var(--cal-border-subtle)] bg-[var(--cal-bg-muted)] p-3.5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-semibold text-[var(--cal-text-emphasis)]">
                      Custom Booking Questions
                    </h3>
                    <p className="text-[11px] text-[var(--cal-text-subtle)]">
                      Ask invitees for helpful context before confirming their time slot.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addCustomQuestion}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--cal-text-emphasis)] hover:bg-[var(--cal-bg-subtle)]"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Add Question
                  </button>
                </div>

                {editor.customQuestions.length === 0 ? (
                  <p className="text-[11px] text-[var(--cal-text-muted)]">
                    No custom questions added. Invitees will only provide Name, Email, and optional Notes.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {editor.customQuestions.map((q) => (
                      <div
                        key={q.id}
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--cal-border-subtle)] bg-[var(--cal-bg)] p-2.5"
                      >
                        <input
                          type="text"
                          value={q.label}
                          onChange={(e) => updateQuestion(q.id, { label: e.target.value })}
                          placeholder="Question label (e.g. Company Name)"
                          className="min-w-[180px] flex-1 rounded-md border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1.5 text-xs text-[var(--cal-text-emphasis)]"
                        />
                        <select
                          value={q.type}
                          onChange={(e) =>
                            updateQuestion(q.id, { type: e.target.value as CustomQuestionType })
                          }
                          aria-label="Question input type"
                          className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2 py-1.5 text-xs text-[var(--cal-text-emphasis)]"
                        >
                          <option value="text">Short Text</option>
                          <option value="textarea">Long Text</option>
                          <option value="select">Select</option>
                        </select>
                        <label className="inline-flex items-center gap-1 text-[11px] text-[var(--cal-text-subtle)]">
                          <input
                            type="checkbox"
                            checked={q.required}
                            onChange={(e) => updateQuestion(q.id, { required: e.target.checked })}
                          />
                          Required
                        </label>
                        <button
                          type="button"
                          onClick={() => removeQuestion(q.id)}
                          aria-label="Remove question"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--cal-text-subtle)] hover:bg-[var(--cal-error-bg)] hover:text-[var(--cal-error-text)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--cal-border-subtle)] pt-4">
                <button
                  type="button"
                  onClick={() => setEditor(null)}
                  className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--cal-text)] hover:bg-[var(--cal-bg-subtle)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="cal-shadow-button rounded-lg bg-[var(--cal-brand)] px-4 py-2 text-xs font-semibold text-[var(--cal-brand-text)] hover:bg-[var(--cal-brand-hover)]"
                >
                  {editor.id ? 'Save Changes' : 'Create Event Type'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
