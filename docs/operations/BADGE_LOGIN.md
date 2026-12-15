# Badge Login

How techs sign in and check out parts with an RFID badge swipe, how to set badges up,
and how to turn the feature off again.

## What it does

- **Swipe to sign in.** At the IMMS login page, a swipe signs the tech in as the shared
  `tech` account. The session also carries who the tech is, so their name shows in the
  app bar.
- **Every checkout is stamped.** Each checkout and return records the user, the
  technician and the badge. Parts Usage History shows the tech under **By**.
- **Checkouts and returns need a badge.** While badge login is on, techs sign in with a
  badge, and both checkouts and returns need one. A page still open on the shared tech
  password gets the swipe prompt at checkout (`Swipe your badge to check out`), or the
  refusal `Sign in with your badge to return parts` on Return Parts. Admin and purchasing
  logins are not affected.
- **Idle logout.** After `BADGE_IDLE_MINUTES` with no keyboard, mouse or touch input, the
  session ends. Key presses with Ctrl, Alt or Meta held (like the kiosk's Ctrl+R) don't
  count as input.
- **Swipe to switch.** A second badge swipe switches to that tech. An unknown badge ends
  the session.
- **Badges are set up in IMMS** (Technicians page, admin only). The MCS badge list is
  read-only, shown to admins only, and links back to IMMS. Operator badges set up in IMMS
  still open calls at an MCS station, and tech badges still acknowledge them.

### The four settings

Set these in `backend/.env` (in prod: `C:\imms\prod\backend\.env`). Defaults apply when a
setting is missing.

| Variable | Default | Meaning |
|---|---|---|
| `BADGE_LOGIN_ENABLED` | off | On **only** when the value is exactly `true`. Anything else (`false`, `1`, `TRUE`, blank, missing) is off. |
| `BADGE_LOGIN_USERNAME` | `tech` | The shared account badge sessions run as. It must exist, be active, and have the `tech` role. Otherwise badge login refuses with `Badge login is misconfigured — see an admin`. |
| `BADGE_IDLE_MINUTES` | `3` | Idle minutes before logout. A value that is not a number, or is below 1, falls back to 3. |
| `BADGE_TOKEN_TTL` | `12h` | Lifetime of the badge session token. Use a unit such as `12h` or `30m`. **A bare number means milliseconds**, so `12` expires the session after 12 ms and nobody can stay signed in. |

Changes only take effect after the API restarts (see "Turning it on and off").

## Badge numbers are credentials

A badge number is enough to sign in to IMMS as that tech, and their name then goes on
every checkout. Treat badge numbers like passwords:

- **Only admins see them**: on the IMMS Technicians page and in the MCS badge list.
- **MCS no longer sends them in call data.** The call board, station swipes, Call History
  and the live updates carry names, not badge numbers.
- **Don't print, post or share them.** Turn a lost card off right away (see below).

## Enrolling badges

Open **Technicians** (admin login). The **Badge** column shows each tech's badge number,
or `No badge`.

**First, check the enrollment reader.** Enroll with a reader of the same model and output
format as the machine readers. A number in any other format never matches a machine
swipe. Worse, saving a tech's new number turns their old badge off, and that is their
working MCS badge, so they could no longer acknowledge calls at the machines. To check
the reader (this works with badge login off): open **Update badge** on a tech whose
number is on file, clear the **Badge number** box, swipe their card, and compare the
number that appears with the **Badge** column. Then click **Cancel**: nothing is saved
until **Save**. If the numbers differ, fix the reader before enrolling anyone.

1. **Give a tech a badge.** Click **Scan badge** on the tech's row. A dialog titled
   `Scan badge — <name>` opens. Swipe the badge: the number fills the **Badge number** box.
   Click **Save**. Adding a new technician also has an optional **Badge number (optional)**
   box that a swipe fills in.
2. **Update a number (temp or lost badge).** Click **Update badge** on the row. Swipe
   the new card and click **Save**. The old card stops working at the IMMS login and at
   MCS stations at once. Updating it back to the old number later works too.
3. **Remove a badge.** In the same dialog, click **Remove badge**. The tech has no badge
   until you scan another one. Removing a badge ends that tech's session at its next
   page reload or checkout, and refuses new logins.
4. **A badge already in use.** If the number belongs to someone else, Save is refused with
   `This badge is already assigned to <person_name>`. Remove it from that person first.

### Operator badges and "Not linked" badges

Below the technician list, the **Operator badges** section lists badges for people who
are not technicians, plus any technician badge that is not yet linked to a tech.

- **Add operator badge**: name plus a swiped number. Each operator row has **Edit** (name)
  and **Update badge** (swipe a new card, or **Remove badge**).
- A row marked `Not linked — link to a technician` has **Link** and **Remove badge**.
  Until it is linked, swiping it at the IMMS login gives
  `This badge isn't set up for parts — see an admin`, but it still works at MCS stations.
  - **Link**: pick the technician and click **Link**. If that technician already has a
    badge, the dialog warns `Linking replaces <name>'s current badge.`, because linking
    turns their current badge off. You can still link.
  - **Remove badge** asks `Turn off this badge? It stops working at the IMMS login and at
    MCS stations.` Click **Turn off** to turn it off.
- Before turning the feature on, link or remove every such badge (see "Before turning it
  on").

Nothing is ever deleted: Remove just turns the badge off, so history stays intact.
Deactivating a technician turns their badges off too.

## Station setup

For the parts station (the Raspberry Pi kiosk or any PC with a reader). Do this once
badge login is on: the login page only listens for swipes then.

1. **Use the same reader model and output format as the machine readers.** The badge
   numbers on file were captured from those readers, and numbers are matched exactly
   (case kept, surrounding spaces trimmed), 1 to 100 characters. A reader that adds a
   prefix, suffix or different case will not match.
2. **Log out the remembered shared session.** The kiosk may still be signed in as the
   shared `tech` password login from before. Log it out so the login page with the
   swipe prompt (`Swipe your badge`) shows.
3. **Check the format with a badge that is already on file.** Swipe it at the login page.
   Each of these means the number was found, so the reader's format matches:
   - it signs in;
   - `Badge turned off` (the badge, or its technician, is off);
   - `This badge isn't set up for parts — see an admin` (an operator badge, or a
     "Not linked" one).

   `Badge not registered` means the reader's format does not match what is on file, or
   that badge was never enrolled. Fix the reader (or try a badge you know is on file)
   before going further.
4. **Do one real swipe and checkout.** Confirm the tech's name under **By** in Parts
   Usage History.

Where a swipe is expected (the login page, swipe-to-switch and Record Usage), hand-typing
a badge number does nothing: only a reader's fast keystrokes count as a swipe. The badge
number boxes on the Technicians page do accept a typed number.

## The Pi's 5-minute refresh

The kiosk reloads the page every 5 minutes (it sends Ctrl+R). This neither logs an active
tech out nor keeps an idle session alive:

- A badge session's token is kept when the page unloads (a password session without
  "remember me" is cleared, a badge session is not).
- The last-activity time is stored in `localStorage` and survives the reload, so the
  reload neither resets the idle clock nor dodges it. After a reload, if the stored last
  activity is older than `BADGE_IDLE_MINUTES`, the tech is logged out right away.
- Key presses with Ctrl, Alt or Meta held, like the kiosk's Ctrl+R, don't count as
  activity, so the refresh itself never postpones the idle logout.

The scanner also ignores keys pressed with Ctrl, Alt or Meta, so the reload shortcut is
never mistaken for part of a swipe.

## Messages and what they mean

Refusals at login use HTTP 403 (503 when off, 500 when misconfigured, 429 after too many
swipes), never 401, so a refused swipe does not log out a tech who is already signed in.

| Message | Meaning |
|---|---|
| `Badge not registered` | The number is not in the badge list at all. Either the badge was never set up, or the reader's format differs. |
| `This badge isn't set up for parts — see an admin` | The number is known but is an operator badge, or a tech badge that is "Not linked". Link or enroll it on the Technicians page. |
| `Badge turned off` | The badge was removed, or its technician is inactive. |
| `Too many badge swipes — wait a minute and try again` | More than 30 badge swipes from one device within a minute (sign-ins, switches and Record Usage swipes all count). Wait a minute, then swipe again. |
| `Badge login is turned off` | `BADGE_LOGIN_ENABLED` is not exactly `true`. |
| `Badge login is misconfigured — see an admin` | The `BADGE_LOGIN_USERNAME` account is missing, inactive, or not a `tech`-role user. |
| `Techs sign in with their badge` | A tech account used the username and password form while badge login is on. Swipe the badge instead. |
| `Swipe your badge to check out parts` | A shared-password tech session tried to check out while badge login is on. Swipe a badge first. |
| `This badge is already assigned to <person_name>` | Enrollment refused: that number belongs to someone else. |
| `Sign in with your badge to return parts` | A tech password session, such as a page left open from before badge login was turned on, tried Return Parts. Log out and swipe the badge. |
| `Invalid or expired session` | Checkout was attempted with a token that is no longer valid. Sign in again. |

A badge turned off while its tech is signed in shows no message: at the next page reload
or checkout attempt, the tech is just returned to the login page.

Troubleshooting: **a swipe that never fills the Badge number box** means the badge
number is shorter than `BADGE_MIN_LENGTH` (8). The scanner needs at least 8 characters,
so a short number is treated as typing, not a swipe. Check that every number on the
Technicians page (the Badge column and the Operator badges list) is at least 8
characters long.

## Parts rules that are always on

- Techs can't change a part's quantity in Edit Part. The field is read-only for them, and the server keeps the stored quantity.
- A tech changes stock through Check Out and Return Parts, which record who.
- Import, and the transactions API that no screen uses, need an admin sign-in.
- These rules apply whether badge login is on or off.

## Before turning it on

Do these with badge login still off:

1. **Every tech who takes parts has a linked badge**, enrolled with the right reader (see
   "Enrolling badges"). Turning badge login on stops password sign-in for every tech
   account, so a tech without a badge can't sign in at all.
   **Every computer techs sign in on has a reader**, in IMMS and in MCS, because MCS signs
   in through the IMMS login page.
2. **Every number on the Technicians page is at least 8 characters**, in the Badge column
   and the Operator badges list. A shorter number can't be swiped in IMMS.
3. **No badge needs sorting out.** Run the query below against the production database
   (it only reads). Turn badge login on only when it returns no rows.

```sql
-- Badges to sort out before turning badge login on. Read-only.
SELECT '1 not linked' AS problem, br.badge_id, br.person_name, NULL::text AS technician
  FROM badge_registrations br
 WHERE br.active AND br.role = 'technician' AND br.technician_id IS NULL
UNION ALL
SELECT '2 operator badge with a technician', br.badge_id, br.person_name, t.name
  FROM badge_registrations br
  LEFT JOIN technicians t ON t.technician_id = br.technician_id
 WHERE br.active AND br.role = 'operator' AND br.technician_id IS NOT NULL
UNION ALL
SELECT '3 technician inactive', br.badge_id, br.person_name, t.name
  FROM badge_registrations br
  JOIN technicians t ON t.technician_id = br.technician_id
 WHERE br.active AND br.role = 'technician' AND t.active IS NOT TRUE
 ORDER BY problem, person_name;
```

Turned-off badges are left out: they work nowhere, and reusing a turned-off number
rewrites its row. The `problem` column says what to do with each row:

- **`1 not linked`**: a technician badge not linked to any technician. It still works at
  MCS stations. Find it under **Operator badges** (marked `Not linked`) and **Link** it to
  its technician, or click **Remove badge** if nobody should have it.
- **`2 operator badge with a technician`**: an operator badge that also points at a
  technician (an older MCS entry). IMMS lists it under Operator badges but also treats it
  as that technician's: it can't sign in at IMMS, and giving the technician a new badge,
  or deactivating them, turns it off. **Don't turn badge login on until each one is
  sorted out.** Turn it off (**Update badge** on its Operator badges row, then
  **Remove badge**), then enroll the same card again the right way: on the technician's
  row if it is theirs, or with **Add operator badge** if it belongs to an operator.
- **`3 technician inactive`**: an active badge whose technician is inactive. It still
  works at MCS machines, and the Technicians page doesn't show inactive technicians, so
  IMMS can't turn it off. Turn them all off with the statement below. It changes only
  `active` and `updated_at`, on exactly these rows: nothing is deleted and no badge
  number changes.

```sql
UPDATE badge_registrations br
   SET active = false, updated_at = NOW()
  FROM technicians t
 WHERE t.technician_id = br.technician_id
   AND br.active AND br.role = 'technician' AND t.active IS NOT TRUE;
```

It reports `UPDATE <n>`, where n should equal the number of `3 technician inactive` rows.

## Turning it on and off

1. Edit `C:\imms\prod\backend\.env`:
   - On: `BADGE_LOGIN_ENABLED=true` (and `BADGE_LOGIN_USERNAME=tech`).
   - Off: `BADGE_LOGIN_ENABLED=false`, or remove the line.
2. Restart the API so it re-reads the file: `node <pm2> restart imms-api`, where `<pm2>`
   is the pm2 path given at the top of `docs/deployment/PROD_OPERATIONS.md`.

While it is on, tech accounts can't sign in with a password. A computer already signed in
with a tech password is signed out at its next page load. MCS sessions signed in with a
tech password before turn-on keep working until they expire (up to `JWT_EXPIRES_IN`, 24 hours by default),
because MCS doesn't re-check sessions with IMMS. To time the switch, turn it on at a
shift change. Turning badge login off brings tech passwords back, so that is the
fallback if the readers fail.

Safe order for the first time: deploy with it off, work through "Before turning it on",
then turn it on and set up the station (see "Station setup").

## Rollback

**Quick rollback (turn it off).** Set `BADGE_LOGIN_ENABLED=false` and run
`node <pm2> restart imms-api` (`<pm2>` as in `docs/deployment/PROD_OPERATIONS.md`).
Password login and checkouts work as before. The new `technician_id` and `badge_id`
columns on `transactions` (added by migration `20261214_add_transaction_technician.sql`)
are harmless and can stay.

**Full rollback (previous code).** Follow `docs/deployment/PROD_OPERATIONS.md`
(deploy the previous `deploy-*` tag). Do **not** run `npm run migrate:baseline` for any
reason: it marks pending migrations as applied without running them. The deploy's normal
migration runner applies `20261214_add_transaction_technician.sql` by itself.
