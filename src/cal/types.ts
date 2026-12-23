export interface CalConnectionInfo {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly label: string;
  readonly hasApiKey: true;
  readonly updatedAt: string;
  readonly sessionOnly: boolean;
  readonly proxyBaseUrl: string;
}

export interface CalReconnectHint {
  readonly serverUrl: string;
  readonly label: string;
  readonly reason: 'legacy-plaintext-purged' | 'encryption-unavailable' | 'session-only-reconnect';
}

export interface CalMeProfile {
  readonly id: number;
  readonly username: string | null;
  readonly email: string;
  readonly name: string;
  readonly timeZone: string;
  readonly defaultScheduleId: number | null;
}

export interface CalConnectionTestResult {
  readonly ok: boolean;
  readonly statusCode: number;
  readonly serverUrl?: string;
  readonly serverOrigin?: string;
  readonly profile?: CalMeProfile;
  readonly error?: string;
}

export interface CalDiyHostBridge {
  readonly getConnection: () => Promise<CalConnectionInfo | null>;
  readonly getReconnectHint: () => Promise<CalReconnectHint | null>;
  readonly testConnection: (input: {
    serverUrl: string;
    apiKey: string;
  }) => Promise<CalConnectionTestResult>;
  readonly saveConnection: (input: {
    serverUrl: string;
    apiKey: string;
    label?: string;
  }) => Promise<CalConnectionInfo>;
  readonly disconnect: () => Promise<{ ok: boolean }>;
}

export interface CalEventType {
  readonly id: number;
  readonly title: string;
  readonly slug: string;
  readonly description: string;
  readonly lengthInMinutes: number;
  readonly hidden?: boolean;
  readonly scheduleId?: number | null;
  readonly locations?: readonly { readonly type: string; readonly address?: string; readonly link?: string }[];
}

export interface CalBookingAttendee {
  readonly name: string;
  readonly email: string;
  readonly timeZone?: string;
}

export type CalBookingStatus = 'accepted' | 'pending' | 'cancelled' | 'rejected' | string;

export interface CalBooking {
  readonly id?: number;
  readonly uid: string;
  readonly title: string;
  readonly description?: string;
  readonly status: CalBookingStatus;
  readonly start: string;
  readonly end: string;
  readonly duration?: number;
  readonly eventTypeId?: number;
  readonly location?: string;
  readonly meetingUrl?: string;
  readonly attendees: readonly CalBookingAttendee[];
  readonly hosts?: readonly { readonly name: string; readonly email: string; readonly timeZone?: string }[];
  readonly cancellationReason?: string;
}

export interface CalScheduleAvailability {
  readonly days: readonly string[];
  readonly startTime: string;
  readonly endTime: string;
}

export interface CalScheduleOverride {
  readonly date: string;
  readonly startTime: string;
  readonly endTime: string;
}

export interface CalSchedule {
  readonly id: number;
  readonly name: string;
  readonly timeZone: string;
  readonly isDefault: boolean;
  readonly availability: readonly CalScheduleAvailability[];
  readonly overrides: readonly CalScheduleOverride[];
}

export interface CalLiveSnapshot {
  readonly fetchedAt: string;
  readonly me: CalMeProfile;
  readonly eventTypes: readonly CalEventType[];
  readonly bookings: readonly CalBooking[];
  readonly schedules: readonly CalSchedule[];
}
