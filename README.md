> **Independent Nimi adaptation** of [calcom/cal.diy](https://github.com/calcom/cal.diy)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# Cal.diy — Nimi Local-First Scheduling Studio

Local-first Nimi App (`managed-web` + `web`) adaptation of **[Cal.diy](https://github.com/calcom/cal.diy)** (MIT-licensed community edition of Cal.com, upstream baseline commit `ae027bb`).

## Attribution & License

- Upstream project: [calcom/cal.diy](https://github.com/calcom/cal.diy) (MIT License, Copyright (c) 2020-present Cal.com, Inc.)
- Preserved license: [`LICENSE`](./LICENSE)

## Architecture

This adaptation replaces the Next.js / Prisma / PostgreSQL server monorepo with a lightweight, local-first Vite + React 18 + TypeScript + Tailwind CSS v4 scheduling studio:

- **Event Types Studio** (`src/components/EventTypesView.tsx`) — Full CRUD, active toggle, duplication, buffer minutes, location type, and custom booking questions.
- **Availability & Date Overrides** (`src/components/AvailabilityView.tsx`) — Multi-shift weekly intervals (Mon–Sun), IANA timezone selector, and holiday/custom-hour date overrides.
- **Slot Engine & RFC 5545 `.ics` Generator** (`src/cal/engine.ts`, `src/cal/ics.ts`) — Pure timezone-aware slot computation honoring weekly windows, date overrides, active bookings, and before/after buffers, plus standards-compliant iCalendar `.ics` export.
- **Interactive Booking Page Preview** (`src/components/BookingPreviewView.tsx`) — Three-column Cal.com booker experience with live timezone conversion and live booking insertion.
- **Bookings Ledger** (`src/components/BookingsView.tsx`) — Upcoming, Recurring, Past, and Cancelled tabs with conflict-aware rescheduling, cancellation/restoration, and `.ics` download.
- **Nimi AI Scheduling Assistant** (`src/nimi/scheduler.ts`, `src/components/AiSchedulerDrawer.tsx`) — On-demand drawer mounting `<nimi-model-pill slot-id="scheduler">` for natural-language booking/event-type parsing and agenda prep + time-protection briefs.
- **Cross-App Integration Provider** (`src/nimi/bookings-provider.ts`) — Passively registers `io.github.nimiplatform.cal-diy.bookings.v1` (`bookings.list_upcoming` and `bookings.list_event_types`) over `scope.client.integration` when connected.

## Development Commands

```bash
pnpm install
pnpm run dev:web        # Vite dev server on http://127.0.0.1:4465
pnpm run typecheck      # tsc --noEmit
pnpm run test           # Vitest unit & component tests
pnpm run build          # managed-web production build (dist/renderer)
pnpm run build:web      # web production build (dist-web)
pnpm exec nimi-app sync
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```
