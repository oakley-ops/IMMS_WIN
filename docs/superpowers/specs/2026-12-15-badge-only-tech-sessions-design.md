# Badge-only tech sessions and guarded quantity changes — design

**Date:** 2026-12-15 · **Status:** approved in conversation ("yes go ahead with 1-3") · **Branch:** `feature/badge-login`
**Builds on:** [Badge login + parts checkout](2026-12-14-badge-login-parts-checkout-design.md)

## Why

The worry: techs skip the badge, sign in with the shared `tech` password, and take parts, so usage isn't tied to a person.

Checkout itself is already covered on this branch: with badge login on, `POST /api/v1/parts/usage` refuses a password tech session with 403 "Swipe your badge to check out parts" (confirmed on CAT). These are not covered. All of them predate this branch and are open in production:

| Way stock changes with no name on it | Today |
|---|---|
| Edit Part → Quantity (`PUT /api/v1/parts/:id`) | Any signed-in user, techs included. Nothing records who. (Confirmed on CAT.) |
| Import (`POST /api/v1/parts/bulk`) | No sign-in at all. Overwrites quantities. The button shows for everyone. (Confirmed on CAT.) |
| `POST /api/v1/transactions` | No sign-in at all. Raises or lowers any quantity. Nothing in IMMS or MCS calls it. |
| Return Parts from the shared sign-in | Recorded under the shared account, not a person. |

## Goals

1. **Badge-only tech sessions while badge login is on** (`BADGE_LOGIN_ENABLED=true`), for every account whose role is `tech`:
   - `POST /api/v1/auth/login`: after the password checks out, a tech account gets **403** `{ message: 'Techs sign in with their badge', code: 'badge_required' }`. No token, and `last_login` is not updated. A wrong password still gets the unchanged **401** "Invalid credentials", so the answer doesn't reveal which accounts are tech accounts.
   - `GET /api/v1/auth/verify`: a token that isn't a badge session, for a user whose current role is `tech`, gets **401** `{ message: 'Techs sign in with their badge' }`. A computer already signed in with the password is signed out at its next page load.
   - `POST /api/v1/parts/return`: a token that isn't a badge session, with role `tech`, gets **403** `{ error: 'Sign in with your badge to return parts' }`. This mirrors the existing checkout rule, so returns always carry a name.
   - With badge login off, all three behave exactly as today. That covers production until turn-on, and it's the fallback if the readers fail.
2. **Techs can't change a quantity by editing a part** (always, badge login on or off):
   - `PUT /api/v1/parts/:id` from a `tech` token keeps the stored quantity, and any quantity sent is ignored. This happens inside the UPDATE itself (`quantity = CASE WHEN <is tech> THEN quantity ELSE <sent> END`), so a tech's save from a stale form can't undo someone else's checkout either. Techs can still edit the other fields, as today. Admin and purchasing behaviour is unchanged.
   - UI: the Quantity field is read-only for techs, with the hint "Use Check Out or Return Parts". This applies on both edit screens: the Parts page dialog and `/parts/:id/edit`. A new permission, `CAN_EDIT_PART_QUANTITY`, is true for admin and purchasing and false for tech.
3. **Unguarded quantity writers become admin-only** (always):
   - `POST /api/v1/parts/bulk` and `POST /api/v1/transactions` get `authenticateToken` plus the admin role. That's the same rule `POST /api/v1/parts` and `POST /api/v1/parts/import` already have.
   - UI: the Parts page Import button shows only with `CAN_ADD_PARTS` (admin).
4. **Guide** (`docs/operations/BADGE_LOGIN.md`): the turn-on checklist gains these points:
   - Turning badge login on stops tech password sign-in for IMMS and for MCS, since MCS signs in through the IMMS login page. Every tech needs a linked badge, and every computer techs sign in on needs a reader.
   - MCS sessions signed in with the password before turn-on keep working until they expire, because MCS never re-checks a session with IMMS.
   - The fallback is turning badge login off.
   - A short note covers the always-on rules from goals 2 and 3.

## Non-goals

- MCS's sign-in-free `POST /parts/usage` call. It's a separate change, because it needs a shared key in both apps' production settings.
- Recording quantity edits by admin or purchasing, and the stale-form overwrite for those roles.
- Known gaps left for later:
  - the `DELETE /api/v1/parts/:id` role check;
  - deactivated users can still sign in with a password (`/auth/login` never checks `is_active`);
  - `GET /api/v1/transactions` needs no sign-in.
- Deleting or deactivating the `tech` account, since every badge session runs on it.
- Removing the checkout dialog's one-off swipe for a shared session. It still covers a browser tab that was open when badge login was turned on.

## Anti-goals

- Locking techs out of production before badge login is turned on.
- Revealing which usernames are tech accounts.
- Changing MCS's server-to-server `POST /parts/usage` call.

## Approaches considered

- **Delete or deactivate the `tech` account.** Rejected: it breaks badge login, and `/auth/login` doesn't check `is_active` anyway.
- **Scramble the tech password (data-only).** Rejected:
  - it has to be done by hand in production;
  - there's no fallback if the readers fail;
  - it leaves the other tech accounts (`tech_test` and `techuser` in the dev copy).
- **Chosen:** the server refuses password sessions for tech accounts while badge login is on.
- **Edit Part options:**
  - Hide Edit Part from techs entirely. Rejected: techs lose their location and notes fixes.
  - Record quantity edits as adjustments. Rejected: an adjustment still isn't a checkout to a machine, so usage can still hide.
  - **Chosen:** quantity is read-only for techs, enforced in the UPDATE.

## Left to the builder

Component structure and test layout, following the existing harnesses:
- backend: `backend/__tests__/unit/routes/authBadge.test.js`, `routes/partMovements.test.js` and `badgeAuth/checkoutActor.test.js`;
- frontend: `pages/__tests__/LoginBadge.test.tsx` and `components/__tests__/PartsList.test.tsx`.
