# Google, Microsoft and CalDAV calendars: what the providers allow (T4.6-01)

**Question.** F4.6 reads the owner's calendars, writes to a "Dawwen" calendar (D-068) and, only for calendars he opts in, to his
main calendars (D-081). For Google, Microsoft Graph and CalDAV (iCloud included): how does incremental sync work and what
breaks it, how long do push watches live, what are the narrowest scopes, how are recurring events and their exceptions
shaped, which fields let us say "the owner organized this" (`organizer_is_self`, D-073), and can a write be made without
notifying the attendees?

**Result: go, with six decisions that change or settle the F4.6 text.** Everything below comes from the providers' public
documentation and the RFCs, read on 2026-12-30. No Google Cloud project, Azure app or iCloud account was used, so no call was
made. What only a live account can show is listed under [Owner items](#owner-items); the rest is decided.

1. **Google: the D-068 scope set is `calendar.calendarlist.readonly` + `calendar.events.readonly` + `calendar.app.created`.**
   `calendar.app.created` is documented as "Make secondary Google calendars, and see, create, change, and delete events on
   them", and `calendars.insert` and `events.insert` accept it. So the "Dawwen" calendar needs nothing wider. The D-081 opt-in
   adds `calendar.events.owned` ("calendars you own"), and `calendar.events` only if the opted-in calendar is one the owner
   does not own.
2. **Google expansion: sync masters, not `singleEvents=true`.** A sync token cannot be combined with `timeMin`/`timeMax`, and
   Google states no limit for how far `singleEvents=true` expands an endless series. An incremental sync only reports
   *changes*, so an instance that slides into the +180-day window later would never arrive if the first listing stopped
   short of it. With `singleEvents=false` we get the master (with its `recurrence` lines) and each changed or cancelled
   instance as its own event (`recurringEventId` + `originalStartTime`), and we expand inside the window with
   `core/time/recurrence.ts` (T4.3-04). The same holds for CalDAV (rule 4). This replaces the Google part of F4.6
   Behavior 4's "expansion is done by the provider where available".
3. **Graph: delta exists only on `calendarView` (v1.0), so its range is fixed in the token.** We keep provider expansion there
   (it is the only delta), and start a new baseline for the then-current window once the token's range is more than 7 days
   behind (`graphDeltaNeedsRebaseline`). Unbounded `events/delta` is beta only.
4. **CalDAV: `sync-collection` for what changed, `calendar-multiget` for the data, local expansion.** `<C:expand>` needs a
   `start` and `end` and belongs to the calendaring reports (`calendar-query`, `calendar-multiget`); RFC 6578 does not offer
   it inside `sync-collection`. A resource holds the master and its overrides (`RECURRENCE-ID`) together, so we expand
   ourselves, as for Google.
5. **`organizer_is_self`: the Dawwen marker cannot live in a Google event id or a Graph `iCalUId`.** A client-chosen Google
   event id may only use base32hex (`a`–`v`, `0`–`9`), so the prefix `dawwen-` is impossible there; `iCalUID` can be set
   only through `events.import`, which has no `sendUpdates`. Graph `iCalUId` is read-only. The marker is therefore
   `extendedProperties.private.dawwen` on Google, a single-value extended property on Graph, and the UID prefix `dawwen-`
   plus `X-DAWWEN` on CalDAV. CalDAV self is the marker only; we do not trust a server's organizer check (below).
6. **Notification control is real only on Google.** Google `sendUpdates` takes `all`, `externalOnly` or `none`, and its
   **default is `externalOnly`, not `none`**, so the adapter must pass it on every write. Graph documents no way to update or
   delete a meeting the owner organizes without notifying, so on Graph every such write counts as notifying (F4.6 Behavior 5,
   fail closed). CalDAV depends on the server; treat it as notifying unless the server is shown to honour
   `SCHEDULE-AGENT=CLIENT`.

Pure helpers in `packages/integrations/src/calendar` carry the numbers, with tests on fabricated fixtures:
`watchRenewalAt`/`watchState` (watch renewal), `googleConsentWindow` (testing-mode token and banner),
`classifySyncFailure` (410, `syncStateNotFound`, `DAV:valid-sync-token`, `invalid_grant`), and `serverWindow` with
`graphDeltaNeedsRebaseline`. T4.6-03/-04/-05/-07/-11 use them.

## How

Desk research on 2026-12-30: the Google Calendar API reference and guides (sync, push, auth, Event resource, events.list,
insert, update, import, watch, calendars.insert), Google's OAuth 2.0 page and the Cloud verification help pages; Microsoft
Learn (event delta, delta overview, subscription resource, webhook delivery, lifecycle notifications, event, update, delete,
cancel, decline, accept, `POST /me/calendars`, permissions reference, Entra refresh tokens and scopes); RFC 4791, 5545, 6578,
6638, 6764; Apple's page on app-specific passwords; the iCloud pages of DAVx⁵ and vdirsyncer. Quotes in the tables are the
providers' own words.

## Google Calendar

### Sync tokens

| What | Finding |
|---|---|
| Incremental call | `events.list` with `syncToken`; `nextSyncToken` "is present only on the very last page" |
| Cannot go with `syncToken` | `iCalUID`, `orderBy`, `privateExtendedProperty`, `q`, `sharedExtendedProperty`, `timeMin`, `timeMax`, `updatedMin`. `singleEvents` is allowed (the guide's own example uses it). The other parameters must equal those of the first sync |
| Deletions | "the result will always contain deleted entries": `status: "cancelled"`, only `id` guaranteed |
| Token gone | "410 GONE … the client should clear its storage and perform a full synchronization without any syncToken" |
| First sync with a range | allowed; the guide's sample sets `timeMin` on the full sync only |

**Decision.** The full sync lists with `timeMin` = window start and `singleEvents=false`; later syncs pass only `syncToken`
(and the same `singleEvents`, `showDeleted`). A 410 is `full_resync`: we do not "clear storage" literally, we list again
and soft-delete what did not come back (mark-and-sweep), so promoted items keep their link until the sweep decides.
Changes outside the window are stored or dropped by the window filter, never by the request.

### Push channels

| What | Finding |
|---|---|
| Create | `events.watch`: `id` (≤ 64 chars, ours, unique), `type: "web_hook"`, `address` (HTTPS with a valid, trusted certificate; self-signed refused), `token` (≤ 256 chars, echoed back), `params.ttl` (seconds) |
| Lifetime | default `ttl` 604 800 s (7 days); no maximum is documented; the granted `expiration` is "the more restrictive" of ours and Google's |
| Renew | "there's no automatic way to renew": create a new channel with a new `id`, overlap, then `channels.stop` with `id` + `resourceId` (only the same user and OAuth client may stop it) |
| Message | headers only: `X-Goog-Channel-ID`, `-Token`, `-Expiration`, `X-Goog-Resource-ID`, `-URI`, `-State` (`sync`, `exists`, `not_exists`), `X-Goog-Message-Number`; no event data |
| Reliability | "Expect a small percentage of messages to get dropped" |
| Domain check | none stated for Calendar |

**Decision.** A message only wakes the incremental sync of its calendar. The webhook route (T4.6-07) checks
`X-Goog-Channel-Token` against a per-channel random secret (constant-time), answers 200 at once, and ignores `sync`.
We store the granted expiry and renew with `watchRenewalAt` (a day before a 7-day grant, half-way for a shorter one).
The 15-minute polling of Behavior 4 stays, since messages can be dropped. Push cannot reach a laptop or the ephemeral CI
stack, so local development and the E2E of T4.6-14 use polling.

### Scopes (D-068, D-081)

| Scope | Google's description | Use |
|---|---|---|
| `calendar.calendarlist.readonly` | "See the list of Google calendars you're subscribed to" | list calendars (M2) |
| `calendar.events.readonly` | "View events on all your calendars" | read and watch events (M2) |
| `calendar.app.created` | "Make secondary Google calendars, and see, create, change, and delete events on them" | the "Dawwen" calendar and its events (M3) |
| `calendar.events.owned` | "See, create, change, and delete events on Google calendars you own" | D-081 opt-in of an owned calendar |
| `calendar.events` | "View and edit events on all your calendars" | D-081 opt-in of a calendar he only has writer access to |
| `calendar.readonly` | "See and download any calendar you can access" | not used: wider than the two read scopes above |

Ask for `calendar.app.created` with incremental consent when the "Dawwen" calendar is first needed (M3), not at connect in M2.

### Testing mode and verification

- "A Google Cloud Platform project with an OAuth consent screen configured for an external user type and a publishing status
  of "Testing" is issued a refresh token expiring in 7 days." This does not apply if only `openid`/`email`/`profile` are
  asked, which is not our case. Other ends: revocation, six months unused, and at most 100 refresh tokens per account and
  client (the oldest dies first; each re-consent makes one).
- So the banner of F4.6 shows from day 6 (`googleConsentWindow`), and every refresh failure with `invalid_grant` pauses the
  account (`classifySyncFailure` → `reconsent`).
- Verification (T4.6-18, M7): sensitive and restricted scopes need Google's OAuth app verification. Brand verification needs
  a homepage on a verified domain that is not only a sign-in page, a privacy policy linked from it and from the consent
  screen, and domain ownership in Search Console. Sensitive scopes add a demo video of the consent flow with the same scopes,
  the limited-use rules, and a justification of the "narrowest scope(s)". Only restricted scopes need the yearly security
  assessment. The documentation pages read do not label each Calendar scope; the Cloud Console shows the label (owner item).

### Recurrence and identity

- A series is a master with `recurrence` (RRULE, EXDATE, RDATE lines). A moved or cancelled instance is a separate event with
  `recurringEventId` (the master's `id`) and `originalStartTime`; a cancelled one has `status: "cancelled"`.
- Instance key in Dawwen: `(recurringEventId, originalStartTime)`. `iCalUID` is shared by the series and is the dedupe key
  across calendars, with `original_start` (F4.6 edge case "same meeting in two calendars").
- A client-chosen `id` is base32hex, 5–1024 characters. A UUID's hex digits without the dashes fit, so outbound writes
  (T4.6-10) use the Dawwen item or occurrence id without dashes as the Google `id`: a retried insert then fails as a
  duplicate instead of making a second event.

### `organizer_is_self`

- `organizer.self` / `creator.self`: "Whether the organizer [creator] corresponds to the calendar on which this copy of the
  event appears. Read-only." `attendees[].self` marks the owner's own row. `guestsCanModify` defaults to false.
- `attendeesOmitted: true` means the list was cut; treat it as "has outside attendees" (fail closed).
- Marker: `extendedProperties.private.dawwen = "1"` ("private to the copy of the event that appears on this calendar", so it
  is not shared with attendees).
- **Suggestion for T4.6-06:** `creator.self` alone can be true on an event whose organizer is another calendar. Behavior 4
  allows either flag; requiring `organizer.self` would be stricter at no cost for the owner's own events. Left to the owner;
  AC 16 is unchanged.

### Notifications

`sendUpdates` on `events.insert` and `events.update`: `all`, `externalOnly`, `none`; default `externalOnly`. `events.import`
has no `sendUpdates` and is not used. The adapter always sends the value explicitly: `none` unless the owner accepted
"ابعتلهم تحديث" (AC 12). The reference pages of `patch`, `delete` and `move` were not read in this spike; T4.6-10 checks them and pins
each with a recorded fixture.

## Microsoft Graph

| What | Finding |
|---|---|
| Delta | `GET /me/calendarView/delta?startDateTime=…&endDateTime=…`; returns "single instances or occurrences and exceptions of a recurring series"; no `$select`, `$filter`, `$expand`, `$orderby`; the range is encoded into the tokens; one calendar per delta |
| Deleted | `{"id": …, "@removed": {"reason": "deleted"}}`, also for events outside the range |
| Token gone | "a 40X-series error with error codes such as `syncStateNotFound`"; a 410 Gone with an empty `$deltatoken` also means full resync. The Outlook token lifetime "is not fixed" |
| Subscription lifetime | Outlook event: "10,080 minutes (under seven days)"; with resource data 1 440 minutes; anything under 45 minutes becomes 45 |
| `clientState` | at most 128 characters, echoed in every notification; reject a mismatch |
| Validation | `POST ?validationToken=…`: answer 200, `text/plain`, the decoded token, within 10 s |
| Delivery | 2xx within 3 s, else retries for up to 4 h |
| Lifecycle | `lifecycleNotificationUrl` (HTTPS) only at creation; events `reauthorizationRequired`, `subscriptionRemoved`, `missed`; answer 202; after `missed` or `subscriptionRemoved` run a delta |
| Renew | `PATCH /subscriptions/{id}` with `expirationDateTime`; not within 10 min of a reauthorize |
| Read scope | `Calendars.Read` (+ `offline_access`). `Calendars.ReadBasic` leaves out the body, which we store as `description` |
| Create a calendar | `POST /me/calendars` lists only `Calendars.ReadWrite`; nothing narrower is documented |
| Refresh token | 90 days for public non-SPA clients; 24 h for a redirect URI registered as `spa` |
| Recurrence | `type`: `singleInstance`, `occurrence`, `exception`, `seriesMaster`; `seriesMasterId`, `originalStart`; `iCalUId` differs per occurrence and is read-only |
| `isOrganizer` | true if the owner organized it, "also … if a delegate organized the event on behalf of the owner". Its value on an event without attendees is not stated |
| Notifications | `PATCH` of attendees only "sends a meeting update to only the attendees that have changed"; no parameter suppresses updates. `DELETE` on the organizer's calendar "sends a cancellation message". `cancel` (organizer only) sends one with a comment. `accept`/`decline` take `sendResponse` (default true) |

**Decisions.**
- D-068 cannot be as narrow on Graph as on Google: the "Dawwen" calendar needs `Calendars.ReadWrite`. M2 reads with
  `Calendars.Read`; the step to `Calendars.ReadWrite` happens with incremental consent when the "Dawwen" calendar or a D-081
  opt-in first needs it, and Settings › Calendars says that this permission covers all his calendars (Dawwen still writes
  only where Behavior 3 allows).
- Subscriptions without resource data, asked for 10 079 minutes (`requestedWatchExpiry`), renewed by `PATCH` a day ahead,
  with `lifecycleNotificationUrl` always set. `clientState` is a per-subscription random secret, compared in constant time.
- Web sign-in for Graph exchanges the code on the server (a "web" redirect, not `spa`), or the refresh token lasts 24 h.
- On Graph, a write to an event with attendees is always notifying: the preview shows that the update goes out and the
  "ابعتلهم تحديث" box is not offered. Declining an invitation can be silent (`sendResponse: false`).
- Marker for `organizer_is_self`: a single-value extended property in a Dawwen namespace; T4.6-05 records it with a fixture.

## CalDAV and iCloud

| What | Finding |
|---|---|
| Discovery | `/.well-known/caldav` "MUST redirect" (301, 303 or 307) to the context path; SRV `_caldavs._tcp` first, TXT `path`; with no SRV, try TLS first. Each redirect goes through `safeFetch` again (Behavior 2) |
| Changes | `REPORT` `sync-collection`, `Depth: 0`, `DAV:sync-token` (empty = first listing), `sync-level`, `prop` (ask `getetag`); a removed member comes back with status 404; a cut result carries 507 and a token for the part sent, so the client asks again |
| Token gone | precondition `DAV:valid-sync-token`; CalDAV answers a failed precondition with 403 or 409; then list again with an empty token |
| Data | `calendar-multiget` for the changed hrefs. `<C:expand start end>` exists only in calendar-data of a calendaring report and needs both bounds; expanded instances have `RECURRENCE-ID`, no RRULE/EXDATE/RDATE, times in UTC |
| Fallback | no `sync-collection` → etag polling every 30 min (Behavior 4 edge case) |
| UID | any globally unique TEXT, at least 255 octets kept; so `dawwen-<uuid>` works |
| X- properties | servers "MUST support the use of non-standard components, properties, and parameters" in stored resources (RFC 4791 §5.3.3); so `X-DAWWEN` should survive |
| Scheduling (RFC 6638) | `SCHEDULE-AGENT` `SERVER` (default), `CLIENT`, `NONE` on `ATTENDEE`/`ORGANIZER`; the server checks that the `ORGANIZER` of an organizer object matches the owner's `calendar-user-address-set`; the scheduling inbox (`schedule-inbox-URL`) holds incoming iTIP messages, which carry `METHOD` |
| iCloud passwords | need two-factor authentication; up to 25 active app-specific passwords; revocable one by one or all; changing the Apple Account password revokes them all |
| iCloud server | `https://caldav.icloud.com/` (vdirsyncer; not an Apple page). Support for `sync-collection`, `<C:expand>` and `SCHEDULE-AGENT=CLIENT` is not documented anywhere we read |

**Decisions.**
- `organizer_is_self` on CalDAV is the Dawwen marker only (UID prefix `dawwen-` or `X-DAWWEN`). The RFC 6638 organizer check
  applies only to objects the server schedules, and an iMIP invite imported from mail can carry any `ORGANIZER`, so we do
  not trust a server's organizer assertion; Behavior 4 no longer has that branch. A resource from the scheduling inbox, or one with a
  `METHOD` property, is an invitation (false).
- Notifications: if the server does not advertise scheduling (no `calendar-auto-schedule` in the `DAV` header of `OPTIONS`),
  writes notify nobody and the preview says so. If it does, a write to an event with attendees counts as notifying unless
  T4.6-11 shows with a recorded exchange that the server honours `SCHEDULE-AGENT=CLIENT`.
- A 401 on CalDAV means the app password was revoked or the Apple password changed: `reconsent` (ask for a new password).

## Owner items

These need a real account, so they are for the owner (or a sandbox account he creates); none of them changes the design
above, but each one confirms a "verify" of F4.6:

1. **Google Cloud Console:** the sensitivity label of each of the five scopes on the consent screen (sensitive or restricted).
2. **Google, one test calendar:** that `events.watch` works with `calendar.events.readonly` alone, the `expiration` granted
   for a 7-day and a 30-day `ttl`, and that a refresh token really dies after 7 days in testing mode.
3. **Google:** that `calendars.insert` + `events.insert` with only `calendar.app.created` work, and the response of
   `events.insert` with an id already used (expected 409).
4. **Microsoft (a personal or work account):** `isOrganizer` on an event without attendees; whether a single-value
   extended property set at creation comes back in delta; that a `PATCH` of only the title of an event with attendees sends
   an update.
5. **iCloud, an app-specific password:** `sync-collection` on a calendar, `calendar-multiget`, `X-DAWWEN` and a `dawwen-`
   UID kept after a round trip, the `DAV` header of `OPTIONS`, and whether an event with an attendee and
   `SCHEDULE-AGENT=CLIENT` sends an invitation.

Each item should end as a recorded fixture for the contract suites of T4.6-03/-04/-05/-11 (no live calls in CI).

## Follow-up for other tasks

- T4.6-03: the adapter interface takes the cursor as opaque text plus, for Graph, its range; `deltaSync` returns changed
  masters, exceptions and deletions, and the sync job expands.
- T4.6-04: the scope sets of rule 1; `sendUpdates` on every write; `googleConsentWindow`.
- T4.6-05: `Calendars.Read` first, `Calendars.ReadWrite` on opt-in; server-side code exchange; re-baseline rule of rule 3.
- T4.6-06: mark-and-sweep on `full_resync`; `attendeesOmitted` → outside attendees; the `organizer.self` suggestion.
- T4.6-07: per-channel secrets for Google `token` and Graph `clientState`; Graph validation within 10 s; lifecycle URL.
- T4.6-10: Google ids from Dawwen ids without dashes; markers per rule 5.
- T4.6-11: discovery order; multiget after sync-collection; the scheduling probe.
- T4.6-17: on Graph and on scheduling CalDAV servers the notify box is not offered (always notifies).
