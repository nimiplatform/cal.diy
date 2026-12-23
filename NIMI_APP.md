# Cal.diy — Native Scheduling Companion

Connect directly to your real **Cal.com** (`https://api.cal.com`) or self-hosted **Cal.diy** API v2 instance to browse live event types, availability schedules, and real multi-party bookings, perform explicit user-confirmed booking actions (create, confirm, decline, reschedule, cancel), export RFC 5545 `.ics` invites from live server records, and consult the on-demand **AI Scheduling Assistant**.

## What you can do today

- **Authenticated Cal.com / Cal.diy API v2 Connection**: Connect with your Cal.com or self-hosted Cal.diy API v2 server URL and API key (`cal_...`). The Electron main-process proxy verifies connectivity against `GET /v2/me` and attaches `Authorization: Bearer <api-key>` strictly for your allowlisted origin.
- **Inspect Live Event Types, Slots & Availability Schedules**: Query `/v2/event-types` (`cal-api-version: 2024-06-14`), `/v2/schedules` (`cal-api-version: 2024-06-11`), and `/v2/slots` (`cal-api-version: 2024-09-04`), and create or update event types with explicit confirmation.
- **Manage Real Multi-Party Bookings**: View upcoming, unconfirmed, past, and cancelled bookings from `/v2/bookings` (`cal-api-version: 2024-08-13`), create new bookings, or confirm, decline, reschedule, and cancel existing bookings through explicit confirmation dialogs enforced by the main-process proxy.
- **Export RFC 5545 `.ics` Calendar Invites**: Generate standards-compliant `.ics` files from real bookings returned by your connected Cal.com / Cal.diy server.
- **Advisory AI Scheduling Assistant**: Use Nimi's `scheduler` text slot on demand to summarize your upcoming schedule, draft meeting agendas, or write reschedule notes grounded in live fetched bookings. The AI assistant is strictly advisory and never executes booking mutations.

## Companion scope vs. full upstream server

- This Nimi app is a **lightweight native API v2 companion**, not a bundled PostgreSQL/Redis Cal.diy server. Calendar sync integrations (Google/Outlook/CalDAV), public booking pages, webhooks, and team routing remain hosted on your Cal.com or self-hosted Cal.diy server.
- No sample or mock bookings are generated on startup; you must connect to a real Cal.com or self-hosted Cal.diy API v2 instance.

## Setup and sign-in

- No Nimi sign-in is required to connect to your Cal.com or Cal.diy API v2 server and manage your schedule.
- Connecting to Nimi PC is requested only on demand when invoking the **AI Scheduling Assistant** (`scheduler` text slot).

## Data, credentials, and privacy

- **API Key Protection**: Your Cal.com / Cal.diy API key is encrypted with Electron `safeStorage` inside the Nimi Host profile (`cal-diy-companion/connection.json`, atomic `0600` writes) and injected solely by the origin-allowlisted main-process proxy. When OS encryption is unavailable, the key stays in session-only memory and is never written in plaintext.
- **Revocation & Session Isolation**: Bookings and event types are kept in memory rather than unencrypted browser `localStorage`. On disconnect, Nimi sign-out, access revocation (`snapshot.revoked`), or account switch (`view.viewKey` change), in-flight requests and AI streams abort immediately and active credentials and remote data are cleared.

## Limits and help

- Destructive deletions (`DELETE /v2/event-types/*`, `DELETE /v2/schedules/*`) are blocked by the companion proxy by default; perform permanent configuration deletion in your Cal.com / Cal.diy web admin UI.
- Adapted under the MIT License from [Cal.diy / Cal.com](https://github.com/calcom/cal.diy). Report Nimi companion issues at [nimiplatform/cal.diy](https://github.com/nimiplatform/cal.diy/issues).
