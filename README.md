# Due Dates to Calendar

Sends the dated tasks in your notes to one Google Calendar you choose. One way: notes to calendar. One payment, no subscription.

## Payment

**Payment is required for full access.** The plugin works for free with up to 20 tasks at a time (the 20 soonest). A one-time licence key, 19 USD, removes the limit. There is no subscription and no renewal. [Buy a key](https://selfpublishingmadeeasynow.com/due-dates-to-calendar/) or [get help](https://selfpublishingmadeeasynow.com/due-dates-to-calendar-support/). The key is checked on your computer, with no account and no network call.

**An account is required for full access:** a Google account, so the plugin can write to the calendar you pick. No account with us is needed.

## What it reads

Tasks in your Markdown notes that have a date, in either of these styles:

- the Tasks plugin style: `- [ ] Send the invoice 📅 2026-12-05` (due 📅, scheduled ⏳)
- the Dataview style: `- [ ] Send the invoice [due:: 2026-12-05]`

Add a time (`2026-12-05 14:30`) and the event is timed. A date alone is an all day event. A task with a due date uses it, otherwise the scheduled date.

## What it sends, and where

**Network use.** The plugin calls only these two Google addresses, and only after you connect:

- `accounts.google.com` (you open it in your browser to sign in) and `oauth2.googleapis.com` (to swap the sign-in code for a token and to renew it)
- `www.googleapis.com` (Google Calendar: to list your calendars and to add, change and remove events)

Each event holds the task's words, the path of the note it came from, and a private id the plugin uses to find the event again. Nothing else about your vault goes anywhere. There is no server of ours, no analytics, no telemetry, no ads and no update check. The plugin never calls any other address (the code refuses it).

**Sign-in.** It uses Google's sign-in for desktop apps with PKCE. Google sends the answer to a short-lived listener on `127.0.0.1` on your own computer, which closes once the answer arrives. The one permission asked for is `calendar.events` (create, change and delete events on calendars you can write to).

**Where your data stays.** The sign-in token and the list of events the plugin made are saved in this plugin's own `data.json` inside your vault's `.obsidian/plugins/due-dates-to-calendar/` folder. They are not encrypted. Anyone with access to that folder can use the token, so keep the folder out of shared or public sync. "Remove all events this plugin made" and removing the plugin's settings undo it.

**Google's warning screen.** Until Google has reviewed the plugin's sign-in app, Google shows an "unverified app" screen and allows 100 people in total to connect. Click "Advanced" to continue. This README will say so until the review is done.

**Desktop only.** The sign-in needs a local listener, so the plugin does not run on mobile.

## Setup

1. Run the command **Connect to Google Calendar** and finish in your browser.
2. In the settings choose the calendar.
3. Run **Send dated tasks to the calendar now**, or set a number of minutes to send automatically.

**Your own Google client (optional).** If you would rather sign in through a Google Cloud project of your own (for example once the 100 person limit is reached), make an OAuth client of type Desktop app, turn on the Google Calendar API, and paste the client ID (and the client secret only if Google gave you one) into the settings. Set the project's publishing status to "In production": Google gives sign-ins made while a project is in "Testing" a refresh token that expires after 7 days, so you would have to connect again every week.

## How changes are followed

- Change a task's words, time or date in your notes and the same event changes.
- Tick a task and its event is removed, or kept with a tick, as you choose.
- Delete a task and its event is removed.
- Delete an event in the calendar and the plugin makes it again on the next send.
- The plugin only touches events it made. Your other events are never changed.
- Safety stop: if most of the events the plugin made would be removed in one go (for example a vault that did not load), it removes nothing and tells you.
- Changes you make to an event in the calendar are overwritten by the note.

## Licence key

Paste the key into the settings. It starts with `DDC1`. It works on any number of your own computers. The key holds your email and the order number, and is checked with a public key inside the plugin. Lost it? Ask through the [support page](https://selfpublishingmadeeasynow.com/due-dates-to-calendar-support/).

## For developers

`npm test` runs the tests, `npm run build` writes `main.js`.

## Licence

MIT, see `LICENSE`. The code is open; full use beyond 20 tasks needs a paid key, as described above.
