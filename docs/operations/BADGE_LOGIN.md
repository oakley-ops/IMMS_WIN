# Badge Login

How techs sign in and check out parts with an RFID badge swipe, how to set badges up,
and how to turn the feature off again.

## What it does

- **Swipe to sign in.** At the IMMS login page, a swipe signs the tech in as the shared
  `tech` account. The session also carries who the tech is, so their name shows in the
  app bar.
- **Every checkout is stamped.** Each checkout and return records the user, the
  technician and the badge. Parts Usage History shows the tech under **By**.
- **Record Usage asks for a swipe.** In a session that signed in with the shared
  password (no badge), Record Usage shows `Swipe your badge to check out`. Checkouts need
  a swipe while badge login is on. Returns are never blocked. Admin and purchasing
  logins are not affected.
- **Idle logout.** After `BADGE_IDLE_MINUTES` with no keyboard, mouse or touch input, the
  session ends.
- **Swipe to switch.** A second badge swipe switches to that tech. An unknown badge ends
  the session.
- **Badges are set up in IMMS** (Technicians page, admin only). The MCS Badges screens
  are read-only and link back to IMMS. Operator badges set up in IMMS still open calls at
  an MCS station, and tech badges still acknowledge them.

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

## Enrolling badges

Open **Technicians** (admin login). The **Badge** column shows each tech's badge number,
or `No badge`.

1. **Give a tech a badge.** Click **Scan badge** on the tech's row. A dialog titled
   `Scan badge — <name>` opens. Swipe the badge: the number fills the **Badge number** box.
   Click **Save**. Adding a new technician also has an optional **Badge number (optional)**
   box that a swipe fills in.
2. **Update a number (temp or lost badge).** Click **Update badge** on the row. Swipe
   the new card and click **Save**. The old card stops working at the IMMS login and at
   MCS stations at once. Updating it back to the old number later works too.
3. **Remove a badge.** In the same dialog, click **Remove badge**. The tech has no badge
   until you scan another one. Removing a badge ends that session on its next reload and
   refuses new logins.
4. **A badge already in use.** If the number belongs to someone else, Save is refused with
   `This badge is already assigned to <person_name>`. Remove it from that person first.

### Operator badges and "Not linked" badges

Below the technician list, the **Operator badges** section lists badges for people who
are not technicians, plus any technician badge that is not yet linked to a tech.

- **Add operator badge**: name plus a swiped number. Each row has **Edit** (name) and
  **Update badge** (swipe a new card, or **Remove badge**).
- A row marked `Not linked — link to a technician` has a **Link** button. Pick the
  technician and click **Link**. Until it is linked, swiping it at the IMMS login
  gives `This badge isn't set up for parts — see an admin`.
- Check this list before turning the feature on, and link any such badge.

Nothing is ever deleted: Remove just turns the badge off, so history stays intact.

## Station setup

For the parts station (the Raspberry Pi kiosk or any PC with a reader):

1. **Use the same reader model and output format as the machine readers.** The badge
   numbers on file were captured from those readers, and numbers are matched exactly
   (case kept, surrounding spaces trimmed), 1 to 100 characters. A reader that adds a
   prefix, suffix or different case will not match.
2. **Check the format with a badge that is already registered.** Open the IMMS login
   page and swipe it. If you get `This badge isn't set up for parts — see an admin`, the
   number was found, so the format matches (the badge is just not a tech badge). If you
   get `Badge not registered`, the reader's format does not match what is on file: fix the
   reader before going further.
3. **Log out the remembered shared session.** The kiosk may still be signed in as the
   shared `tech` password login from before. Log it out so the login page with the
   swipe prompt (`Swipe your badge`) shows.
4. **Do one real swipe and checkout.** Confirm the tech's name under **By** in Parts
   Usage History.

Hand-typing a badge number does nothing. Only a reader's fast keystrokes count as a swipe.

## The Pi's 5-minute refresh

The kiosk reloads the page every 5 minutes (it sends Ctrl+R). This does not log techs
out, for two reasons:

- A badge session's token is kept when the page unloads (a password session without
  "remember me" is cleared, a badge session is not).
- The last-activity time is stored in `localStorage` and survives the reload, so the
  reload neither resets the idle clock nor dodges it. After a reload, if the stored last
  activity is older than `BADGE_IDLE_MINUTES`, the tech is logged out right away.

The scanner also ignores keys pressed with Ctrl, Alt or Meta, so the reload shortcut is
never mistaken for part of a swipe.

## Messages and what they mean

Refusals at login use HTTP 403 (503 when off, 500 when misconfigured), never 401, so a
refused swipe does not log out a tech who is already signed in.

| Message | Meaning |
|---|---|
| `Badge not registered` | The number is not in the badge list at all. Either the badge was never set up, or the reader's format differs. |
| `This badge isn't set up for parts — see an admin` | The number is known but is an operator badge, or a tech badge that is "Not linked". Link or enroll it on the Technicians page. |
| `Badge turned off` | The badge was removed, or its technician is inactive. Also shown when a signed-in tech's badge is turned off mid-session (they are logged out on reload). |
| `Badge login is turned off` | `BADGE_LOGIN_ENABLED` is not exactly `true`. |
| `Badge login is misconfigured — see an admin` | The `BADGE_LOGIN_USERNAME` account is missing, inactive, or not a `tech`-role user. |
| `Swipe your badge to check out parts` | A shared-password tech session tried to check out while badge login is on. Swipe a badge first. |
| `This badge is already assigned to <person_name>` | Enrollment refused: that number belongs to someone else. |
| `Invalid or expired session` | Checkout was attempted with a token that is no longer valid. Sign in again. |

Troubleshooting: **a swipe that never fills the Badge number box** means the badge
number is shorter than `BADGE_MIN_LENGTH` (8). The scanner needs at least 8 characters,
so a short number is treated as typing, not a swipe. The one badge on record is 12
characters.

## Turning it on and off

1. Edit `C:\imms\prod\backend\.env`:
   - On: `BADGE_LOGIN_ENABLED=true` (and `BADGE_LOGIN_USERNAME=tech`).
   - Off: `BADGE_LOGIN_ENABLED=false`, or remove the line.
2. Restart the API so it re-reads the file: `pm2 restart imms-api`.

Safe order for the first time: deploy with it off, give every tech a badge, then turn it
on and test at the station.

## Rollback

**Quick rollback (turn it off).** Set `BADGE_LOGIN_ENABLED=false` and run
`pm2 restart imms-api`. Password login and checkouts work as before. The new
`technician_id` and `badge_id` columns on `transactions` (added by migration
`20261214_add_transaction_technician.sql`) are harmless and can stay.

**Full rollback (previous code).** Follow `docs/deployment/PROD_OPERATIONS.md`
(deploy the previous `deploy-*` tag). Do **not** run `npm run migrate:baseline` for any
reason: it marks pending migrations as applied without running them. The deploy's normal
migration runner applies `20261214_add_transaction_technician.sql` by itself.
