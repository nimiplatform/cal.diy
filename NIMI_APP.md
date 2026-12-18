# Cal.diy

Schedule meetings, manage event types, control your weekly availability and date overrides, preview your live booking calendar across timezones, and export RFC 5545 `.ics` calendar invites—completely local-first with zero account wall.

## What you can do today

- **Configure your Event Types Studio**: Create, edit, toggle active/hidden, duplicate, or delete booking event types—preloaded with *15 Min Quick Chat*, *30 Min Product Demo*, *45 Min Architecture Review*, and *60 Min Advisory Session*. Configure duration, before/after buffer padding, meeting location (Video Link, In Person, or Phone), and custom booking questions.
- **Control Weekly Availability & Date Overrides**: Set multi-shift working hours for Monday through Sunday (such as split morning and afternoon blocks), switch between real IANA timezones with live slot conversion, and add Date Overrides for holidays, blocked days, or custom one-off hours.
- **Book live on your Interactive Booking Page Preview**: Select an event type, pick any available day on the monthly calendar, view conflict-free slots computed in real time from your availability, date overrides, existing bookings, and buffers, switch viewer timezones, and confirm a booking directly into your Bookings ledger.
- **Manage your Bookings Ledger & export `.ics` invites**: Inspect Upcoming, Recurring, Past, and Cancelled bookings with attendee details, notes, and custom question responses. Reschedule to conflict-free slots, cancel or restore bookings, and download standards-compliant RFC 5545 `.ics` calendar invites with one click.
- **Back up and restore your schedule**: Export your entire scheduling workspace (host profile, event types, availability schedules, date overrides, and bookings) as JSON and import it anytime on another browser or device.
- **Use the Nimi AI Scheduling Assistant on demand**:
  - **Natural-Language Event Type & Booking Composer**: Paste an email or scheduling note to parse a structured booking or event type draft, verify slot conflicts, and add it to your live schedule in one click.
  - **Agenda Prep & Time-Protection Brief**: Review your upcoming bookings and weekly availability to receive tailored meeting prep bullet points and focus-block recommendations.
- **Share schedule summaries with other Nimi Apps**: When connected to Nimi PC, Cal.diy passively provides read-only schedule access (`io.github.nimiplatform.cal-diy.bookings.v1` → `bookings.list_upcoming` and `bookings.list_event_types`) to authorized partner apps.

## Setup and sign-in

- No sign-in, PostgreSQL database, external server, or Nimi PC connection is required to create event types, edit availability, preview booking slots, manage bookings, or download `.ics` calendar invites.
- Connecting to Nimi PC is requested only on demand when you invoke the **AI Scheduling Assistant** (`scheduler` text generation slot). Model configuration is managed in Nimi Center, and cross-app provider permissions are managed in Nimi Home Integrations.

## Data and storage

- All host settings, event types, availability intervals, date overrides, and bookings are stored locally in your browser's `localStorage` so your scheduler works offline and keeps meeting details on your device.
- No remote database, telemetry service, or third-party calendar server is contacted.
- When you use the AI Scheduling Assistant, only the note or upcoming schedule summary you explicitly submit is sent to your chosen Nimi Runtime model.

## Limits and help

- Bookings confirmed inside the Booking Page Preview are recorded in the current browser's local workspace; use Workspace JSON Export to transfer your data across devices, or download `.ics` files to import events into Apple Calendar, Google Calendar, or Outlook.
- Cross-app consumers invoking `bookings.list_upcoming` or `bookings.list_event_types` require Cal.diy to be open in Nimi with integration permission granted.
- Adapted from the MIT-licensed [Cal.diy](https://github.com/calcom/cal.diy) open-source scheduling platform by Cal.com, Inc. and contributors. Report issues at [calcom/cal.diy](https://github.com/calcom/cal.diy/issues).
