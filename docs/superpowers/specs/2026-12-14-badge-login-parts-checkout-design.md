# Badge Login for Parts Checkout — Design

**Date:** 2026-12-14
**Status:** Approved 2026-12-14. Implementation plan: `docs/superpowers/plans/2026-12-14-badge-login-parts-checkout.md`
**Rollout:** CAT (the dev stack) first, then production
**Related:** `maintenance_call_system/SCHEMA_CONTRACT.md`, `docs/IMMS_MCS_ARCHITECTURE.md`,
`docs/superpowers/specs/2026-12-06-inventory-count-ui-design.md` (cart login decision)

## Intent

Techs share one IMMS login, so today nobody can tell which tech took a part.
Every tech already carries an RFID badge, and MCS already reads those badges at
the machines. A tech should swipe that badge at the IMMS login page, and every
part they check out (or return) should be recorded under their name.

Badge setup should also live in IMMS, on the page where techs are already
managed. The user doesn't want to go to MCS to register a badge.

## What exists today (facts this design builds on)

- **Badge registry:** `badge_registrations` (`badge_id` PK, `person_name`,
  `role` operator|technician, `technician_id` → `technicians`, `active`,
  `tenant_id`). It was created by an MCS migration and is listed as MCS-owned in
  `SCHEMA_CONTRACT.md`. MCS reads it on every machine-station swipe
  (`badgeSwipeService.js` → `findActiveBadge`). `maintenance_calls` has FKs to it.
- **MCS badge screen:** `maintenance_call_system/frontend/src/components/BadgeAdmin.tsx`.
  Its badge dialog never shows the technician link, which is why the only badge in
  the dev copy (role technician, 12 characters) has no `technician_id`.
  `upsertBadge` silently reassigns an already-registered badge ID to a new person.
- **Reader:** USB HID. It "types" the badge number and presses Enter. MCS captures
  it with `frontend/src/hooks/useBadgeScanner.ts`.
- **IMMS login:** username/password only (`backend/src/routes/auth.js:20`), JWT
  `{id, username, role}` for 24h, rate-limited to 5 attempts per 15 min **per IP**.
  `/auth/verify` re-reads the user from the DB and returns only `user_id, username, role`.
- **Shared account:** the techs use the `tech` user (role `tech`). Frontend
  `TECH` permissions: checkout parts, view machines, inventory count; no admin.
- **Technicians:** IMMS owns `technicians` and already has an admin page
  (`/technicians`, `frontend/src/components/TechnicianManagement.tsx`, route
  guarded by `CAN_MANAGE_USERS`) with add / edit / deactivate / reactivate.
  "Delete" is a soft deactivate (`active = false`), so history stays attached.
- **Checkout path:** the Record Usage dialog (`PartsUsageDialog.tsx`) posts to
  `POST /api/v1/parts/usage`. The live handler is `backend/src/routes/parts.js:976`,
  because `src/app.js` mounts the parts router before `index.js` adds its own
  `app.post('/api/v1/parts/usage')` (index.js:116 is dead code, and
  `SCHEMA_CONTRACT.md` wrongly says it's the live one). Returns go to
  `POST /api/v1/parts/return` (parts.js:1152, auth required, admin+tech).
- **Who is recorded today:** nothing. `transactions` has `user_id` (VARCHAR) and
  `machine_id`. In the dev copy, all 326 usage rows have a machine but none has a user.
- **Checkout handler problems:** `/usage` has **no auth** (MCS calls it
  server-to-server with no token, `callPartsService.js`), and its
  `BEGIN … COMMIT` runs through `executeWithRetry`, which takes a different pooled
  connection for each statement. So it isn't a real transaction, and the
  read-then-decrement can race.
- **Kiosk Pi:** Chromium `--kiosk`, and `refresh-kiosk.sh` sends **Ctrl+R every
  5 minutes**. `AuthContext` clears the token on `beforeunload` unless "Remember
  Me" is set, so the kiosk runs with Remember Me on.
- **Count cart:** the inventory-count design deliberately keeps the cart Pi logged
  into the shared tech account ("no login, keep it simple").

## Goals

- A tech swipes their badge at the IMMS login page and is signed in with
  **tech-level access only**, as themselves.
- Every part checkout by a tech records **which tech** (and which badge) did it.
  The shared account can't check out without a badge. Returns made in a badge
  session are recorded under the tech too.
- An admin sees who took what in the transaction history, and can filter by tech.
- Badges are set up entirely in IMMS: add a tech, edit a tech, scan a badge
  number onto a tech, update it for a temp or lost badge, and manage operator
  badges for the MCS machine stations.
- It ships to CAT first and to production only after it has been tested there.

## Non-goals

- Individual IMMS user accounts per tech.
- Attributing restocks, PO receipts or inventory-count lines to a tech.
- Attributing parts that MCS logs on a maintenance call. Those rows keep their
  `MC-<call_id>` reference, and the call already records its technician.
- Locking down the unauthenticated `/parts/usage` endpoint for MCS (a service key
  would do it). That's a separate hardening job.
- Changing how MCS machine-station swipes work.
- Badge login for admin or purchasing accounts.

## Anti-goals (failures even if it technically works)

- **A badge giving more than tech-level access.** No configuration mistake may
  turn a swipe into an admin session.
- **A checkout recorded under the wrong tech without anyone being able to tell.**
  That covers sessions left open, and a different tech walking up.
- **A stale or revoked badge session silently turning into an anonymous
  checkout.** An expired or invalid token must be rejected, not ignored.
- **A tech checkout with no name on it.** The shared account must not be able to
  check out parts without a badge.
- **Two places that both write badges.** One owner, one screen.
- **A swipe locking the station out.** Several techs swiping at one station must
  never trip the 5-per-15-minutes password limiter.
- **Breaking MCS.** Machine-station swipes and MCS's parts-usage call keep working
  unchanged.

## Constraints

- One shared IMMS account for techs; badge sessions run as that account.
- IMMS is the sole login authority (`SCHEMA_CONTRACT.md` → Auth). JWT claim
  changes must be reflected in the contract; MCS verifies with the same secret.
- One owner per table. Never write to the other app's tables.
- Schema changes go through the tracked IMMS migration runner. Prod is
  baselined, so **never run `migrate:baseline` again**.
- Prod deploys only through `scripts/deploy.ps1` (`docs/deployment/PROD_OPERATIONS.md`).
- The Pi kiosk reloads every 5 minutes with a simulated Ctrl+R.
- No Fiserv naming in new code or messages.

## Approaches considered

**How a tech is identified**

1. **Swipe at the login page; the session carries the tech (chosen by the user).**
   It matches how the station is used. Its risk is a session left open, which is
   handled by idle logout plus swipe-to-switch. Sessions on the shared password
   fall back to approach 2's per-checkout swipe (user's decision: every checkout
   needs a badge).
2. Stay on the shared login and require a swipe on every checkout. Attribution is
   exact, but there's an extra swipe per part, and it isn't what the user asked for.
3. Individual IMMS accounts per tech, linked to badges. That's more account
   management for the same record, so it was dropped.

**Where badge setup lives (follows from "don't make me go to MCS")**

1. **Move ownership of `badge_registrations` to IMMS (chosen).** IMMS writes it;
   MCS keeps reading it. Badges have become part of IMMS login, and IMMS already
   owns identity (`users`, `technicians`). The table needs no schema change.
   MCS's machine-reader table `badge_readers` stays with MCS.
2. Have the IMMS screen call MCS's badge API. Badge setup would break whenever
   MCS is down, "add tech + badge" would span two servers with no shared
   transaction, and MCS's CORS allows only one origin. Dropped.
3. Let both apps write the table. That breaks the one-owner rule. Dropped.

## Design

### 1. Badge registry moves to IMMS

- `SCHEMA_CONTRACT.md`: move `badge_registrations` to the IMMS row. Add it under
  "Columns MCS reads from IMMS-owned tables" (`badge_id`, `person_name`, `role`,
  `technician_id`, `active`). Future column changes go in IMMS migrations.
- MCS stops writing it. Remove `POST /admin/badges`, `PUT /admin/badges/:badge_id`,
  `repo.upsertBadge` / `repo.updateBadge`, their schemas and service functions,
  and retire the `badges_add` permission wherever it appears (schema,
  PermissionsPanel, tests). `GET /admin/badges` and the station swipe stay as reads.
- MCS Badge & Reader Admin: the **Badges** tab becomes a read-only list with a
  line "Badges are managed in IMMS → Technicians" linking there. The **Readers**
  tab is unchanged.
- Update `CLAUDE.md` (MCS owns `badge_readers`, not `badge_*`) and
  `docs/IMMS_MCS_ARCHITECTURE.md`.

### 2. Badge setup in IMMS (Technicians page)

New admin-only API, for example `/api/v1/badges` (list, register, update). There
is no hard delete. Turning a badge off sets `active = false`, which keeps
`maintenance_calls` history and FKs intact.

Rules:
- A **technician badge** must be linked to an IMMS technician; its `person_name`
  is the technician's name (kept in sync when the tech is renamed).
- An **operator badge** has a name and no technician. It works at MCS machine
  stations and is refused by the IMMS login.
- **Each tech has one badge number, and the admin just updates it** (user's
  decision). For a temp badge, a lost badge, or the permanent badge coming back,
  the admin clicks "Update badge" on the tech and scans the new badge. The new
  number works immediately and the old one stops working, at the IMMS login and
  at MCS machines. There are no badge records to manage. Under the hood, in one
  transaction:
  - The tech's current badge row is turned off. It's kept for history and never
    shown on the Technicians page.
  - The new number gets a row linked to the tech. If that number was used before
    and is now off (for example the tech's permanent badge turns up again after
    a temp), its old row is reused.

  The `badge_id` primary key is never edited in place. `maintenance_calls` has
  two foreign keys to it (`operator_badge_id`, `technician_badge_id`,
  `ON DELETE SET NULL`, no `ON UPDATE CASCADE`; 32 calls in the dev copy
  reference a badge), so an in-place edit would be refused and a delete would
  erase the badge from past calls. Past checkouts keep the number that was
  actually used.
- **A number that's currently active on someone else** is refused, with a
  message naming who has it. There's no move option: temp badges are personal
  secure-area badges and aren't passed between people (user's note).
- **"Remove badge"** (a secondary button inside the Update badge dialog) turns
  the badge off without a replacement. It's for a lost badge when no temp is
  available yet, so a found badge can't be used to check out parts.
- **Deactivating a technician turns their badge off too** (same transaction), so
  it stops working in IMMS *and* at MCS machines. A reactivated tech has no
  badge until one is scanned.
- Operator badges work the same way: edit the name, update the number, or remove.
- **Badges that fit neither group** are listed in the lower section, flagged
  "Not linked — link to a technician", with an action to link them. These are
  technician-role badges with no `technician_id`, like the one in the dev copy.

Screen (extends `TechnicianManagement.tsx`):

```
Technicians                                            [+ Add Technician]
 Name          Status    Badge                            Actions
 J. Smith      Active    3F2A91C07B44   [Update badge]    ✎ Edit  ⏻
 R. Lopez      Active    No badge       [Scan badge]      ✎ Edit  ⏻
 T. Nguyen     Inactive  —                                ✎ Edit  ↺ Reactivate

Operator badges (MCS machine stations)              [+ Add operator badge]
 Badge ID        Name                              Actions
 0012AB77F1C3    Line 2 operator  [Update badge]   ✎ Edit
```

The Add Technician dialog gets an optional "Badge — [Scan badge]" field. The
Update badge dialog says "Swipe the new badge now…" and captures it from the
reader; typing it in also works. If the number is active on someone else, it
says who has it and doesn't save. "Remove badge" is its secondary button.

### 3. Badge login (backend)

- `POST /api/v1/auth/badge-login` with `{ badge_id }` (trimmed, exact match,
  same as MCS).
- It succeeds only if the badge is active, has role `technician`, is linked to a
  technician, and that technician is active. Otherwise it returns 403 with a
  plain message the login page shows: "Badge not registered", "This badge isn't
  set up for parts — see an admin" (operator or unlinked), "Badge turned off".
  It's 403, never 401: the frontend logs the session out on any 401, and a
  refused swipe in Record Usage must not log the station out.
- **It runs as the shared account named by `BADGE_LOGIN_USERNAME` (default
  `tech`).** If that user is missing, inactive, or its role isn't exactly `tech`,
  badge login refuses with a configuration error. This is what guarantees
  tech-level access only.
- Token: the same JWT as a password login (`id`, `username`, `role: 'tech'`)
  plus `technician_id`, `technician_name`, `badge_id`, `auth: 'badge'`. Lifetime
  12h (`BADGE_TOKEN_TTL`); the idle logout below ends it much sooner in practice.
- Its own rate limiter, sized for one shared station (for example 30 requests
  per minute per IP). It is separate from the password limiter.
- On/off switch `BADGE_LOGIN_ENABLED` plus public `GET /api/v1/auth/badge-config`
  → `{ enabled, idleMinutes }`. The frontend reads this at runtime, so turning
  the feature on or off in prod is an API restart, not a frontend rebuild.
- `GET /auth/verify`: for badge tokens, re-check that the badge and the
  technician are still active, and return the technician fields with the user.
  A badge turned off by an admin ends the session at the next page load.
- Badge login honors `?returnTo=` exactly like password login.
- `SCHEMA_CONTRACT.md` → JWT shape: document the optional badge claims. MCS needs
  no code change; it decodes and passes the claims through, and treats the token
  as the shared tech user.

### 4. Login page and station behavior (frontend)

```
┌──────────────────────────────────────┐
│                IMMS                  │
│                                      │
│        ▣  Swipe your badge           │
│     (hold it to the reader)          │
│                                      │
│   ⚠ Badge not registered — see an    │   ← only after a failed swipe
│     admin                            │
│                                      │
│   Sign in with username & password ▾ │   ← expands the existing form
└──────────────────────────────────────┘
```

- When `badge-config.enabled` is on, the login page leads with "Swipe your badge".
  The existing username/password form sits one click below it (admins, purchasing,
  the shared account). When it's off, the page is exactly as today.
- A shared `useBadgeScanner` hook ported from MCS, with three changes:
  - It ignores keys pressed with Ctrl/Alt/Meta (the Pi's refresh sends Ctrl+R).
  - It accepts input only when it arrives at reader speed, so a badge number
    can't be typed in by hand.
  - It works even if the cursor is in a text box, without leaving the badge
    number in the box.
- Signed in by badge, the app bar shows **"Checking out as J. Smith — Not you?
  Log out"**, and the Record Usage dialog shows "Checked out by: J. Smith".
- **Signed in on the shared password** (the count cart, or a remembered session),
  the Record Usage dialog asks for a swipe before it will record anything:

  ```
  Record Part Usage
    Part  Hydraulic seal 2"     Machine  Press 3     Qty  2
    ┌───────────────────────────────────────────┐
    │ ▣ Swipe your badge to check out           │  → after a swipe:
    └───────────────────────────────────────────┘    "Checked out by: J. Smith"
    [Cancel]                          [Record Usage]  ← disabled until swiped
  ```

  The dialog calls `badge-login` and keeps the badge token only for that one
  `/usage` request; closing the dialog discards it. The session itself doesn't
  change, so the cart stays on its shared login.
- **Idle logout:** a badge session ends after `idleMinutes` (backend env
  `BADGE_IDLE_MINUTES`, default 3, served by `badge-config`) without
  key, mouse or touch activity, and returns to the login page. The
  last-activity time is kept in localStorage, so a reload (including the Pi's
  5-minute Ctrl+R) neither logs an active tech out nor extends an idle session.
  Password sessions are unchanged (no idle logout).
- **Swipe to switch:** while in a badge session, swiping a different badge
  switches to that tech immediately. Swiping the same badge just counts as
  activity.

### 5. Recording who checked out

Migration (IMMS, tracked runner), for example `backend/migrations/20261214_add_transaction_technician.sql`:
- `transactions.technician_id INTEGER NULL REFERENCES technicians(technician_id)`
- `transactions.badge_id VARCHAR(100) NULL` (plain column, no FK: it's a snapshot)
- an index on `(technician_id, created_at)`

`POST /api/v1/parts/usage` (parts.js:976):
- **No Authorization header** → same as today (the MCS server-to-server path).
- **Header present but invalid or expired** → 401. The frontend's existing
  interceptor logs out.
- **Valid token** → stamp `user_id`. For badge tokens, also re-check that the
  badge is still active and stamp `technician_id` and `badge_id`.
- **Shared account without a badge → 403** "Swipe your badge to check out
  parts". While `BADGE_LOGIN_ENABLED` is on, this applies to any `tech`-role
  token that carries no badge claims (every tech-role account is a shared or
  test login). With the switch off, nothing changes. Admin and purchasing
  accounts check out under their own username as before.
- Rewrite the handler as one real transaction on a single client. It locks the
  part row (`SELECT … FOR UPDATE`) and checks stock against the locked row, so
  concurrent checkouts can't oversell. Keep the response shapes, because MCS's
  `callPartsService.js` reads the 400 `{ error, available, requested }` body.
- Delete the dead duplicate `app.post('/api/v1/parts/usage')` in `index.js` (and
  the commented-out controller line), and correct `SCHEMA_CONTRACT.md`'s
  "Inventory contract" section.

`POST /api/v1/parts/return` (parts.js:1152): same stamping, plus the same
single-client transaction fix. Returns aren't blocked without a badge; they're
stamped when a badge is present.

### 6. Showing it

- `GET /api/v1/transactions` (Transactions page) and
  `GET /api/v1/parts/usage/history` return a display field **"By"**:
  technician name → else username (from `user_id`) → else `Maintenance call
  MC-123` when the reference starts with `MC-` → else "—".
- The Transactions page gets a "By" column, a technician filter, and the column
  in the Excel export.
- `frontend/src/pages/Transactions.tsx` has an **uncommitted local fix** (shared
  axios instance + non-array guard). Without it, the page's relative URL reaches
  the prod API through the CRA proxy on dev, and gets `index.html` on prod
  builds. The badge branch carries it as its own commit before editing the page.

## Rollout

**Phase 1: CAT (dev stack: IMMS UI :3100, API :4100, MCS UI :3103, API :4101,
DB `fiservinventory_dev`)**

1. New branch `feature/badge-login` off `main`.
2. Build, then `npm run migrate` (tracked runner) against the dev DB.
3. Dev `.env`: `BADGE_LOGIN_ENABLED=true`, `BADGE_LOGIN_USERNAME=tech`.
4. Plug a USB reader into the dev PC. **Use the same reader model and output
   format as the machine readers.** RFID readers can emit the same card as
   decimal or hex, and a different format means the badge won't match. Swiping
   the badge already registered in the dev copy is the quick format test.
5. In IMMS dev → Technicians, give badges to 1–2 techs.
6. Acceptance walk-through:
   - Swipe → the name shows → check out a part → the Transactions page shows the tech.
   - Idle for 3 minutes → logged out. A reload doesn't log out an active tech.
   - A second badge switches tech.
   - A badge turned off can't log in, and an open session ends on reload.
   - Update a tech's badge to another card: the new card works and the old one
     is refused, at the IMMS login and at an MCS station. Update it back: the
     old number is reused.
   - An unknown badge and an operator badge get clear messages.
   - Hand-typing a badge number is rejected.
   - On the shared password, Record Usage asks for a swipe, and a checkout
     without one is refused.
   - MCS dev: a machine-station swipe with an IMMS-registered badge still opens
     and acknowledges calls.
   - Logging parts on an MCS call still decrements stock.
   - The MCS Badges tab is read-only.
7. Code review, CI green (3 required checks), PR, merge.

**Phase 2: Production**

1. `powershell -File scripts\deploy.ps1` deploys both apps, and the runner
   applies the migration. Do not run `migrate:baseline`.
2. Keep `BADGE_LOGIN_ENABLED=false` in prod while badges are enrolled in prod →
   Technicians. The July dev copy had one badge, unlinked, so check prod's current list.
3. Set `BADGE_LOGIN_ENABLED=true`, then restart the IMMS API under PM2.
4. At the parts station: plug in the reader, log out the remembered shared
   session, and do one real swipe + checkout and confirm it in Transactions.
5. Rollback: `BADGE_LOGIN_ENABLED=false` and restart. Password login is unaffected
   and the new columns are harmless. Full rollback is per `PROD_OPERATIONS.md`.

## Testing

- **IMMS backend (Jest, unit paths that run in `test:ci`):**
  - Badge-login rules: active, unlinked, operator, inactive tech, inactive badge,
    and a misconfigured shared account (wrong role, missing, inactive).
  - Token claims and verify re-checks.
  - `/usage`: anonymous path unchanged, bad token → 401, badge stamping, revoked
    badge → 401, shared account without a badge → 403, admin and purchasing
    unaffected, 400 shape unchanged, the stock check reads a locked row (no oversell).
  - `/return` stamping.
  - Badge admin rules:
    - Updating a tech's number makes the new one work and the old one fail.
    - A turned-off number is reused.
    - A number active on someone else → 409 naming the holder.
    - "Remove badge" turns the badge off.
    - Deactivating a tech turns their badge off.
    - The PK is never updated and no row is deleted.
    - Past checkouts keep the number actually used.
- **IMMS frontend (Jest/RTL):**
  - Scanner: reader-speed burst accepted, hand typing rejected, Ctrl combos ignored.
  - Login swipe success and error messages.
  - Idle logout, including that a reload doesn't reset it.
  - Swipe to switch.
  - Record Usage on a password session: blocked until a swipe, and the swipe's
    token is used for that one request only.
  - Technicians badge dialogs.
- **MCS (Vitest per `TESTING.md`):** removed write routes, read-only Badges tab,
  retired permission.

## Decided by the user

- Approach 1: badge swipe at the IMMS login page; the shared login stays shared.
- Badge sessions get tech-level access only.
- Reuse what MCS already has (the badge registry and the reader capture).
- Badge setup happens in IMMS, never in MCS.
- **Every tech checkout needs a badge.** The shared password still logs in (the
  count cart keeps working), but Record Usage on it asks for a swipe, and the
  backend refuses a shared-account checkout without one. The alternative, which
  was to allow it and label those rows "Shared login (no badge)", was rejected
  because it leaves the gap open.
- **A badge change is a number update.** For a temp, lost or returned badge, the
  admin scans the new badge on the tech's row. There is no replace/deactivate
  workflow and no badge history on screen.
- CAT first, then production.

## Calls made in this design (check these)

1. Badge registry ownership moves to IMMS; MCS keeps a read-only view; operator
   badges are managed in IMMS too (otherwise there'd be no place to add them).
2. A tech badge must be linked to a technician to log in; operator badges can't
   log in to IMMS.
3. A number active on someone else is refused, naming the holder. A number
   that's been turned off is reused (for example the permanent badge coming back).
4. "Remove badge" exists for a lost badge with no temp yet. Deactivating a tech
   turns their badge off.
5. Idle logout after 3 minutes (configurable); a reload doesn't log out; 12h max.
6. Any swipe in a badge session switches tech.
7. Reader-speed input check against hand-typed numbers.
8. A runtime on/off switch, kept off in prod until badges are enrolled.
9. Fix the checkout's all-or-nothing save and delete the dead duplicate handler,
   since we're editing that code anyway.
10. "By" shows tech → username → MCS call → "—"; restocks and PO receipts aren't attributed.

## Left to the builder

File and module layout (for example a `badgeAuth` service and a `badges` router);
exact rate-limit and reader-speed numbers; how the scanner keeps badge digits out
of a focused text box; message wording; how MCS learns the IMMS URL for its link;
whether badge data reaches the Technicians page via `/technicians/all` or a
separate call; migration filename and date; whether "one active badge per tech"
is also backed by a partial unique index (an IMMS migration, now that IMMS owns
the table); whether the idle logout shows a short countdown warning first.
