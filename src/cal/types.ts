export type LocationType = 'video' | 'in_person' | 'phone';

export type CustomQuestionType = 'text' | 'textarea' | 'select';

export interface CustomQuestion {
  readonly id: string;
  readonly label: string;
  readonly type: CustomQuestionType;
  readonly required: boolean;
  readonly placeholder?: string;
  readonly options?: readonly string[];
}

export interface EventType {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly description: string;
  readonly durationMinutes: number;
  readonly bufferBeforeMinutes: number;
  readonly bufferAfterMinutes: number;
  readonly locationType: LocationType;
  readonly locationDetail: string;
  readonly active: boolean;
  readonly customQuestions: readonly CustomQuestion[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** 0 = Sunday, 1 = Monday, ..., 6 = Saturday */
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface TimeInterval {
  /** 24-hour HH:MM string (e.g. "09:00") */
  readonly start: string;
  /** 24-hour HH:MM string (e.g. "17:00") */
  readonly end: string;
}

export interface DayAvailability {
  readonly enabled: boolean;
  readonly intervals: readonly TimeInterval[];
}

export type WeeklyAvailability = Record<DayOfWeek, DayAvailability>;

export interface DateOverride {
  readonly id: string;
  /** Calendar date in YYYY-MM-DD format (in schedule timezone) */
  readonly date: string;
  readonly unavailable: boolean;
  readonly intervals: readonly TimeInterval[];
  readonly label?: string;
}

export interface AvailabilitySchedule {
  readonly id: string;
  readonly name: string;
  /** Valid IANA timezone identifier (e.g. "America/New_York") */
  readonly timezone: string;
  readonly isDefault: boolean;
  readonly weekly: WeeklyAvailability;
  readonly overrides: readonly DateOverride[];
}

export type BookingStatus = 'confirmed' | 'cancelled';

export type RecurrenceRule = 'none' | 'weekly' | 'biweekly' | 'monthly';

export interface Booking {
  readonly id: string;
  readonly uid: string;
  readonly eventTypeId: string;
  readonly eventTypeTitle: string;
  readonly durationMinutes: number;
  readonly bufferBeforeMinutes: number;
  readonly bufferAfterMinutes: number;
  /** UTC ISO-8601 timestamp */
  readonly startIso: string;
  /** UTC ISO-8601 timestamp */
  readonly endIso: string;
  /** Attendee/booking IANA timezone */
  readonly timezone: string;
  readonly locationType: LocationType;
  readonly locationDetail: string;
  readonly attendeeName: string;
  readonly attendeeEmail: string;
  readonly attendeeCompany?: string;
  readonly notes?: string;
  readonly customAnswers?: Readonly<Record<string, string>>;
  readonly status: BookingStatus;
  readonly cancellationReason?: string;
  readonly recurrence: RecurrenceRule;
  readonly recurrenceCount?: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface HostProfile {
  readonly name: string;
  readonly username: string;
  readonly email: string;
  readonly title: string;
  readonly bio: string;
}

export type ThemePreference = 'system' | 'light' | 'dark';

export interface WorkspacePreferences {
  readonly timeFormat: '12h' | '24h';
  readonly viewerTimezone: string;
  readonly theme: ThemePreference;
}

export interface CalWorkspace {
  readonly version: 1;
  readonly host: HostProfile;
  readonly activeScheduleId: string;
  readonly eventTypes: readonly EventType[];
  readonly schedules: readonly AvailabilitySchedule[];
  readonly bookings: readonly Booking[];
  readonly preferences: WorkspacePreferences;
}

export type CalNavSection = 'event-types' | 'bookings' | 'availability' | 'preview';

export const LOCATION_META: Readonly<
  Record<LocationType, { readonly label: string; readonly defaultDetail: string }>
> = {
  video: {
    label: 'Video Link',
    defaultDetail: 'https://cal.diy/video/room',
  },
  in_person: {
    label: 'In Person',
    defaultDetail: 'Studio Conference Room A',
  },
  phone: {
    label: 'Phone Call',
    defaultDetail: 'Host will dial attendee number',
  },
};

export const DAY_ORDER: readonly DayOfWeek[] = [1, 2, 3, 4, 5, 6, 0];

export const DAY_LABELS: Readonly<Record<DayOfWeek, { readonly full: string; readonly short: string }>> = {
  0: { full: 'Sunday', short: 'Sun' },
  1: { full: 'Monday', short: 'Mon' },
  2: { full: 'Tuesday', short: 'Tue' },
  3: { full: 'Wednesday', short: 'Wed' },
  4: { full: 'Thursday', short: 'Thu' },
  5: { full: 'Friday', short: 'Fri' },
  6: { full: 'Saturday', short: 'Sat' },
};
