import { addDaysToDateStr, getDayOfWeekForDateStr, getZonedDateKey, zonedDateTimeToUtcIso } from './timezones';
import type {
  AvailabilitySchedule,
  Booking,
  CalWorkspace,
  EventType,
  HostProfile,
  WeeklyAvailability,
} from './types';

export const DEFAULT_HOST: HostProfile = {
  name: 'Alex Rivera',
  username: 'alex',
  email: 'alex@cal.diy',
  title: 'Principal Solutions Architect',
  bio: 'Open-source scheduling studio for product demos, technical discovery, architecture reviews, and advisory calls.',
};

function nextWeekdayFrom(baseDateStr: string, minDaysAhead: number): string {
  let candidate = addDaysToDateStr(baseDateStr, minDaysAhead);
  for (let i = 0; i < 7; i++) {
    const dow = getDayOfWeekForDateStr(candidate);
    if (dow >= 1 && dow <= 5) return candidate;
    candidate = addDaysToDateStr(candidate, 1);
  }
  return candidate;
}

function prevWeekdayFrom(baseDateStr: string, minDaysAgo: number): string {
  let candidate = addDaysToDateStr(baseDateStr, -minDaysAgo);
  for (let i = 0; i < 7; i++) {
    const dow = getDayOfWeekForDateStr(candidate);
    if (dow >= 1 && dow <= 5) return candidate;
    candidate = addDaysToDateStr(candidate, -1);
  }
  return candidate;
}

export function createDefaultWeeklyAvailability(): WeeklyAvailability {
  return {
    0: { enabled: false, intervals: [] },
    1: {
      enabled: true,
      intervals: [
        { start: '09:00', end: '12:00' },
        { start: '13:00', end: '17:00' },
      ],
    },
    2: {
      enabled: true,
      intervals: [
        { start: '09:00', end: '12:00' },
        { start: '13:00', end: '17:00' },
      ],
    },
    3: {
      enabled: true,
      intervals: [
        { start: '09:00', end: '12:00' },
        { start: '13:00', end: '17:00' },
      ],
    },
    4: {
      enabled: true,
      intervals: [
        { start: '09:00', end: '12:00' },
        { start: '13:00', end: '17:00' },
      ],
    },
    5: {
      enabled: true,
      intervals: [
        { start: '09:00', end: '12:00' },
        { start: '13:00', end: '16:00' },
      ],
    },
    6: { enabled: false, intervals: [] },
  };
}

export function createStarterWorkspace(nowIso: string = new Date().toISOString()): CalWorkspace {
  const defaultTz = 'America/New_York';
  const todayHost = getZonedDateKey(nowIso, defaultTz);

  const eventTypes: EventType[] = [
    {
      id: 'evt_quick_chat',
      title: '15 Min Quick Chat',
      slug: '15-min-quick-chat',
      description: 'Brief intro call, quick sync, or scheduling follow-up.',
      durationMinutes: 15,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 5,
      locationType: 'video',
      locationDetail: 'https://cal.diy/video/alex-quick-chat',
      active: true,
      customQuestions: [
        {
          id: 'q_quick_topic',
          label: 'What would you like to discuss?',
          type: 'text',
          required: false,
          placeholder: 'e.g. Quick question on local-first deployment',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'evt_product_demo',
      title: '30 Min Product Demo',
      slug: '30-min-product-demo',
      description: 'Live walkthrough tailored to your workflow, calendar needs, and team setup.',
      durationMinutes: 30,
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 10,
      locationType: 'video',
      locationDetail: 'https://cal.diy/video/alex-product-demo',
      active: true,
      customQuestions: [
        {
          id: 'q_demo_company',
          label: 'Company or Team Name',
          type: 'text',
          required: true,
          placeholder: 'e.g. Meridian Cloud',
        },
        {
          id: 'q_demo_goal',
          label: 'Primary Goal for the Demo',
          type: 'textarea',
          required: false,
          placeholder: 'Share any specific workflows or integrations you want to cover',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'evt_arch_review',
      title: '45 Min Architecture Review',
      slug: '45-min-architecture-review',
      description: 'Deep-dive technical session covering API design, security boundaries, and deployment topology.',
      durationMinutes: 45,
      bufferBeforeMinutes: 10,
      bufferAfterMinutes: 10,
      locationType: 'video',
      locationDetail: 'https://cal.diy/video/alex-architecture-review',
      active: true,
      customQuestions: [
        {
          id: 'q_arch_stack',
          label: 'Primary Tech Stack',
          type: 'text',
          required: true,
          placeholder: 'e.g. TypeScript, Postgres, Kubernetes',
        },
        {
          id: 'q_arch_doc',
          label: 'Design Doc or Repository Link',
          type: 'text',
          required: false,
          placeholder: 'https://github.com/...',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'evt_advisory',
      title: '60 Min Advisory Session',
      slug: '60-min-advisory-session',
      description: 'Executive roadmap workshop, migration planning, or hands-on systems mentoring.',
      durationMinutes: 60,
      bufferBeforeMinutes: 15,
      bufferAfterMinutes: 15,
      locationType: 'in_person',
      locationDetail: 'Studio Loft · 240 Mercer St, Room 4B, New York',
      active: true,
      customQuestions: [
        {
          id: 'q_adv_focus',
          label: 'Key Decision or Outcome Needed',
          type: 'textarea',
          required: true,
          placeholder: 'What should be resolved by the end of our hour?',
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const offsiteDate = nextWeekdayFrom(todayHost, 9);
  const halfDayDate = nextWeekdayFrom(todayHost, 12);

  const schedules: AvailabilitySchedule[] = [
    {
      id: 'sched_working_hours',
      name: 'Working Hours',
      timezone: defaultTz,
      isDefault: true,
      weekly: createDefaultWeeklyAvailability(),
      overrides: [
        {
          id: 'ovr_offsite',
          date: offsiteDate,
          unavailable: true,
          intervals: [],
          label: 'Engineering Offsite (Unavailable)',
        },
        {
          id: 'ovr_halfday',
          date: halfDayDate,
          unavailable: false,
          intervals: [{ start: '09:30', end: '13:00' }],
          label: 'Morning Focus Override',
        },
      ],
    },
    {
      id: 'sched_eu_overlap',
      name: 'EU Overlap Hours',
      timezone: 'Europe/London',
      isDefault: false,
      weekly: {
        0: { enabled: false, intervals: [] },
        1: { enabled: true, intervals: [{ start: '13:00', end: '18:00' }] },
        2: { enabled: true, intervals: [{ start: '13:00', end: '18:00' }] },
        3: { enabled: true, intervals: [{ start: '13:00', end: '18:00' }] },
        4: { enabled: true, intervals: [{ start: '13:00', end: '18:00' }] },
        5: { enabled: true, intervals: [{ start: '13:00', end: '16:00' }] },
        6: { enabled: false, intervals: [] },
      },
      overrides: [],
    },
  ];

  const day1 = nextWeekdayFrom(todayHost, 1);
  const day2 = nextWeekdayFrom(todayHost, 2);
  const day3 = nextWeekdayFrom(todayHost, 4);
  const day4 = nextWeekdayFrom(todayHost, 6);
  const pastDay = prevWeekdayFrom(todayHost, 3);
  const cancelledDay = nextWeekdayFrom(todayHost, 5);

  const mkRange = (dateStr: string, startHHMM: string, durationMin: number) => {
    const startIso = zonedDateTimeToUtcIso(dateStr, startHHMM, defaultTz);
    const endIso = new Date(Date.parse(startIso) + durationMin * 60_000).toISOString();
    return { startIso, endIso };
  };

  const b1 = mkRange(day1, '10:00', 30);
  const b2 = mkRange(day1, '14:00', 45);
  const b3 = mkRange(day2, '11:00', 15);
  const b4 = mkRange(day3, '09:30', 30);
  const b5 = mkRange(day4, '15:00', 60);
  const bPast = mkRange(pastDay, '13:30', 60);
  const bCancelled = mkRange(cancelledDay, '10:30', 30);

  const bookings: Booking[] = [
    {
      id: 'bk_meridian_demo',
      uid: 'bk_meridian_demo@cal.diy',
      eventTypeId: 'evt_product_demo',
      eventTypeTitle: '30 Min Product Demo',
      durationMinutes: 30,
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 10,
      startIso: b1.startIso,
      endIso: b1.endIso,
      timezone: 'America/New_York',
      locationType: 'video',
      locationDetail: 'https://cal.diy/video/alex-product-demo',
      attendeeName: 'Elena Vance',
      attendeeEmail: 'elena.vance@meridiancloud.io',
      attendeeCompany: 'Meridian Cloud',
      notes: 'Comparing self-hosted scheduling options for our 25-person customer engineering team.',
      customAnswers: {
        'Company or Team Name': 'Meridian Cloud',
        'Primary Goal for the Demo': 'Round-robin availability and .ics calendar invite fidelity',
      },
      status: 'confirmed',
      recurrence: 'none',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'bk_lattice_arch',
      uid: 'bk_lattice_arch@cal.diy',
      eventTypeId: 'evt_arch_review',
      eventTypeTitle: '45 Min Architecture Review',
      durationMinutes: 45,
      bufferBeforeMinutes: 10,
      bufferAfterMinutes: 10,
      startIso: b2.startIso,
      endIso: b2.endIso,
      timezone: 'America/Los_Angeles',
      locationType: 'video',
      locationDetail: 'https://cal.diy/video/alex-architecture-review',
      attendeeName: 'Marcus Chen',
      attendeeEmail: 'mchen@latticesystems.dev',
      attendeeCompany: 'Lattice Systems',
      notes: 'Reviewing event-sourcing sync boundaries and local-first conflict resolution.',
      customAnswers: {
        'Primary Tech Stack': 'TypeScript, Rust, SQLite, WebSockets',
        'Design Doc or Repository Link': 'https://github.com/lattice-systems/rfc-042',
      },
      status: 'confirmed',
      recurrence: 'none',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'bk_northstar_chat',
      uid: 'bk_northstar_chat@cal.diy',
      eventTypeId: 'evt_quick_chat',
      eventTypeTitle: '15 Min Quick Chat',
      durationMinutes: 15,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 5,
      startIso: b3.startIso,
      endIso: b3.endIso,
      timezone: 'Europe/London',
      locationType: 'video',
      locationDetail: 'https://cal.diy/video/alex-quick-chat',
      attendeeName: 'Priya Nair',
      attendeeEmail: 'priya@northstarbio.org',
      attendeeCompany: 'Northstar Bio',
      notes: 'Quick alignment before next week’s lab scheduling rollout.',
      customAnswers: {
        'What would you like to discuss?': 'Confirming timezone override behavior for EU clinics',
      },
      status: 'confirmed',
      recurrence: 'weekly',
      recurrenceCount: 6,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'bk_cobalt_sync',
      uid: 'bk_cobalt_sync@cal.diy',
      eventTypeId: 'evt_product_demo',
      eventTypeTitle: '30 Min Product Demo',
      durationMinutes: 30,
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 10,
      startIso: b4.startIso,
      endIso: b4.endIso,
      timezone: 'America/Chicago',
      locationType: 'phone',
      locationDetail: '+1 (312) 555-0194',
      attendeeName: 'Jordan Brooks',
      attendeeEmail: 'jbrooks@cobaltops.co',
      attendeeCompany: 'Cobalt Ops',
      notes: 'Biweekly onboarding check-in on field-service dispatch windows.',
      status: 'confirmed',
      recurrence: 'biweekly',
      recurrenceCount: 8,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'bk_apex_advisory',
      uid: 'bk_apex_advisory@cal.diy',
      eventTypeId: 'evt_advisory',
      eventTypeTitle: '60 Min Advisory Session',
      durationMinutes: 60,
      bufferBeforeMinutes: 15,
      bufferAfterMinutes: 15,
      startIso: b5.startIso,
      endIso: b5.endIso,
      timezone: 'America/New_York',
      locationType: 'in_person',
      locationDetail: 'Studio Loft · 240 Mercer St, Room 4B, New York',
      attendeeName: 'Hannah Park',
      attendeeEmail: 'hannah@apexdesign.studio',
      attendeeCompany: 'Apex Design Studio',
      notes: 'Q3 product architecture prioritization & hiring plan review.',
      customAnswers: {
        'Key Decision or Outcome Needed': 'Finalize API gateway migration sequence for Q3',
      },
      status: 'confirmed',
      recurrence: 'none',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'bk_foundry_past',
      uid: 'bk_foundry_past@cal.diy',
      eventTypeId: 'evt_advisory',
      eventTypeTitle: '60 Min Advisory Session',
      durationMinutes: 60,
      bufferBeforeMinutes: 15,
      bufferAfterMinutes: 15,
      startIso: bPast.startIso,
      endIso: bPast.endIso,
      timezone: 'America/New_York',
      locationType: 'video',
      locationDetail: 'https://cal.diy/video/alex-advisory',
      attendeeName: 'David Kim',
      attendeeEmail: 'dkim@foundryai.dev',
      attendeeCompany: 'Foundry AI',
      notes: 'Completed review of desktop local runtime packaging and telemetry elimination.',
      status: 'confirmed',
      recurrence: 'none',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'bk_redwood_cancelled',
      uid: 'bk_redwood_cancelled@cal.diy',
      eventTypeId: 'evt_product_demo',
      eventTypeTitle: '30 Min Product Demo',
      durationMinutes: 30,
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 10,
      startIso: bCancelled.startIso,
      endIso: bCancelled.endIso,
      timezone: 'America/Los_Angeles',
      locationType: 'video',
      locationDetail: 'https://cal.diy/video/alex-product-demo',
      attendeeName: 'Sofia Morales',
      attendeeEmail: 'sofia@redwoodlabs.io',
      attendeeCompany: 'Redwood Labs',
      notes: 'Initial team scheduling walkthrough.',
      status: 'cancelled',
      cancellationReason: 'Team travel conflict — will rebook for next sprint.',
      recurrence: 'none',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  return {
    version: 1,
    host: DEFAULT_HOST,
    activeScheduleId: schedules[0].id,
    eventTypes,
    schedules,
    bookings,
    preferences: {
      timeFormat: '12h',
      viewerTimezone: defaultTz,
      theme: 'system',
    },
  };
}
