# Badge Login for Parts Checkout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Techs sign in to IMMS with their RFID badge, every tech checkout is recorded under their name, and badges are managed on the IMMS Technicians page instead of MCS.

**Architecture:** IMMS takes ownership of `badge_registrations` and writes it through a new admin API; MCS keeps reading it. A badge swipe calls `POST /api/v1/auth/badge-login`, which issues a tech-role JWT for the shared `tech` account carrying `technician_id` / `badge_id` claims. Checkout and return move into a small `partMovements` router that runs one real DB transaction and stamps `user_id`, `technician_id` and `badge_id` from the verified token. The frontend adds a reader-speed keystroke hook, badge sessions with idle logout in `AuthContext`, a badge-first login page, a swipe requirement in Record Usage for shared-password sessions, and badge management on the Technicians page.

**Tech Stack:**
- IMMS backend: Express 4, `pg`, `jsonwebtoken`, `express-rate-limit`, Jest + supertest.
- IMMS frontend: React 18 + TypeScript, MUI, axios 1.13, Jest + React Testing Library.
- MCS: Express + Vitest; Next.js + Vitest.

**Spec:** `docs/superpowers/specs/2026-12-14-badge-login-parts-checkout-design.md`

## Global Constraints

- **Shared account.**
  - Badge sessions run as the user named by `BADGE_LOGIN_USERNAME` (default `tech`).
  - Badge login refuses if that user is missing, `is_active = false`, or `role !== 'tech'`.
  - The badge token's `role` is always `'tech'`.
- **Env vars and defaults:**
  - `BADGE_LOGIN_ENABLED`: off unless exactly `true`.
  - `BADGE_LOGIN_USERNAME=tech`
  - `BADGE_IDLE_MINUTES=3`: an invalid value or a value below 1 falls back to 3.
  - `BADGE_TOKEN_TTL=12h`
- **Badge JWT claims:** `id`, `username`, `role: 'tech'`, `technician_id`, `technician_name`, `badge_id`, `auth: 'badge'`.
- **Status codes:**
  - A refused badge at badge-login is **403**, never 401. Both frontend axios interceptors (`utils/axios.ts` and `AuthContext`) log the session out on any 401.
  - A badge that was valid but has since been turned off is **401** on `/verify` and on checkout.
- **Exact user-facing messages:**
  - `Badge not registered`
  - `This badge isn't set up for parts — see an admin`
  - `Badge turned off`
  - `Badge login is turned off`
  - `Badge login is misconfigured — see an admin`
  - `Swipe your badge to check out parts`
  - `This badge is already assigned to <person_name>`
  - `Invalid or expired session`
- **`badge_registrations` writes:**
  - Never `UPDATE … SET badge_id`. `maintenance_calls` has two FKs to it with no `ON UPDATE CASCADE`.
  - Never `DELETE` rows. "Off" means `active = false`.
- **Checkout rule:** when `BADGE_LOGIN_ENABLED=true`, a `tech`-role token without badge claims gets 403 on `POST /parts/usage`. Admin and purchasing tokens are unaffected. Returns are never blocked.
- **MCS contract on `POST /api/v1/parts/usage`:**
  - A call with no Authorization header still works.
  - The 400 body stays `{ error: 'Not enough quantity available', available, requested }`.
- **Badge numbers** are matched exactly after trimming whitespace (same as MCS): 1–100 characters, case kept.
- **Scanner constants:** `BADGE_MIN_LENGTH = 8`, `BADGE_MAX_GAP_MS = 50`, `BADGE_IDLE_SUBMIT_MS = 150`.
  - The only badge on record is 12 characters. 8 keeps a fast-typed word from passing as a swipe.
  - Keys pressed with Ctrl, Alt or Meta are ignored. The Pi sends Ctrl+R every 5 minutes.
- **Frontend HTTP goes through `frontend/src/utils/axios.ts`**, which carries `REACT_APP_API_URL`. Never use plain `axios` with a relative URL: the CRA `"proxy"` in `frontend/package.json` sends those to the **prod** API on :4000.
- **Error bodies:** `auth.js` routes answer `{ message }`. Parts, badges and technicians routes answer `{ error }`.
- **Migrations** go through the tracked runner (`npm run migrate`). Never run `npm run migrate:baseline`.
- **No Fiserv naming** in code, copy or commits. Commit messages end with the `Co-Authored-By` trailer from the session instructions.
- **Where tests live and run:**
  - IMMS backend tests go under `backend/__tests__/unit/` (picked up by `npm run test:ci`, a required CI check).
  - IMMS frontend tests run with `npx jest <path>`. CI only runs `npx tsc --noEmit` there, so run them locally.
  - MCS uses `npx vitest run`.

## Review Focus

1. **A reload during a badge session.** The Pi kiosk reloads every 5 minutes with Ctrl+R, and techs refresh pages. A reload must not log out a tech who is still working, and must not revive a session that has already been idle past the limit. Tests: Task 7, "a reload with recent activity keeps the session" and "a reload after the idle limit logs out at once".
2. **A swipe while the cursor is in a text box** (part search, quantity, reason). The swipe must still register, and the badge digits must not stay in the box. Test: Task 6, "a swipe into a focused text box leaves the box as it was".
3. **A fast typist** (for example "gaskets" typed with rollover) must never be read as a badge swipe. If it were, the word would vanish from the box, and a failed switch would log the tech out. Test: Task 6, "a fast seven-key burst is still too short to be a badge".
4. **An unregistered badge swiped in Record Usage on the shared count-cart session** must show the reason and keep the cart logged in. Tests:
   - Task 2, "answers a refused badge with 403, never 401"
   - Task 9, "an unknown badge shows the reason and keeps the station logged in"
5. **A tech deactivated through the edit dialog's Active switch** (`PUT /technicians/:id` with `active: false`) rather than the deactivate button must also lose their badge. Test: Task 4, "turning Active off in the edit dialog also turns the badge off".

---

## Before Task 1: workspace

- [ ] **Create the branch in a worktree.** Use superpowers:using-git-worktrees to create `feature/badge-login` from `origin/main`. Run `git fetch origin` first; local `main` is 4 commits behind. The main folder stays on `feature/inventory-count-ui`, because the user's dev stack and count-UI walk-through run from it.
- [ ] **Copy the untracked docs into the worktree.** Copy `docs/superpowers/specs/2026-12-14-badge-login-parts-checkout-design.md` and this plan from the main folder into the same paths in the worktree. Commit them: `docs: badge login design and implementation plan`.
- [ ] **Copy the gitignored env files.** Copy every gitignored `.env` and `.env*.local` file under `backend`, `frontend` and `maintenance_call_system` from the main folder into the worktree. Skip the `.env.prebak` backups. The backend files point at `fiservinventory_dev`.
- [ ] **Install dependencies.** Run `npm ci` in `backend`, `frontend`, `maintenance_call_system/backend` and `maintenance_call_system/frontend`.
- [ ] **Check the baseline.** Run `cd backend && npm run test:ci` and `cd frontend && npx tsc --noEmit`. Expected: both pass. If they don't, stop and report it; the failure isn't from this branch.

---

### Task 1: Badge identity service (backend)

**Files:**
- Create: `backend/src/services/badgeAuth/badgeAuthService.js`
- Create: `backend/src/services/badgeAuth/checkoutActor.js`
- Test: `backend/__tests__/unit/badgeAuth/badgeAuthService.test.js`
- Test: `backend/__tests__/unit/badgeAuth/checkoutActor.test.js`

**Interfaces:**
- Consumes: nothing new. `db` is anything with `query(text, params) → Promise<{ rows }>`, which in practice is the `pg` pool.
- Produces, in `badgeAuthService.js`:
  - `class BadgeAuthError extends Error { status: number; code: string }`, constructed as `new BadgeAuthError(status, code, message)`.
  - `BADGE_MESSAGES = { unknown_badge, not_for_parts, badge_off, disabled, misconfigured }`, holding the exact copy from Global Constraints.
  - `getBadgeConfig(env = process.env) → { enabled: boolean, idleMinutes: number, sharedUsername: string, tokenTtl: string }`
  - `normalizeBadgeId(raw: unknown) → string | null`
  - `resolveBadgeLogin(db, badgeId: string, config) → Promise<{ user: { id: number, username: string, role: 'tech' }, technician: { technician_id: number, name: string }, badge_id: string }>`
  - `signBadgeToken(identity, { secret: string, ttl: string }) → string`, where `identity` has the shape `resolveBadgeLogin` returns.
  - `isBadgeClaims(claims: object | null) → boolean`
  - `checkBadgeStillValid(db, { badge_id: string, technician_id: number }) → Promise<boolean>`
- Produces, in `checkoutActor.js`:
  - `class CheckoutActorError extends Error { status: number }`, constructed as `new CheckoutActorError(status, message)`.
  - `resolveCheckoutActor(db, authorizationHeader: string | undefined, { secret: string, requireBadgeForTech: boolean }) → Promise<{ userId: string | null, technicianId: number | null, badgeId: string | null }>`

- [ ] **Step 1: Write the failing tests for `badgeAuthService`.** Use a fake db whose `query` mock routes on SQL text, the same pattern as `__tests__/unit/inventoryCount/postAdjustments.test.js`: `/FROM users/` returns `users`, and `/FROM badge_registrations/` returns `badge`.

```js
const jwt = require('jsonwebtoken');
const svc = require('../../../src/services/badgeAuth/badgeAuthService');

const sharedUser = { user_id: 9, username: 'tech', role: 'tech', is_active: true };
const goodBadge = { badge_id: 'B-1', role: 'technician', active: true, technician_id: 7,
  technician_name: 'J. Smith', technician_active: true };
const on = { enabled: true, idleMinutes: 3, sharedUsername: 'tech', tokenTtl: '12h' };
function makeDb({ users = [sharedUser], badge = [goodBadge] } = {}) {
  return { query: jest.fn(async (sql) => (/FROM users/.test(sql) ? { rows: users }
    : /FROM badge_registrations/.test(sql) ? { rows: badge } : { rows: [] })) };
}

test('getBadgeConfig defaults to off, 3 minutes, tech, 12h', () => {
  expect(svc.getBadgeConfig({})).toEqual({ enabled: false, idleMinutes: 3, sharedUsername: 'tech', tokenTtl: '12h' });
});
test('getBadgeConfig reads env and rejects bad idle minutes', () => {
  expect(svc.getBadgeConfig({ BADGE_LOGIN_ENABLED: 'true', BADGE_IDLE_MINUTES: '5',
    BADGE_LOGIN_USERNAME: 'station', BADGE_TOKEN_TTL: '8h' }))
    .toEqual({ enabled: true, idleMinutes: 5, sharedUsername: 'station', tokenTtl: '8h' });
  expect(svc.getBadgeConfig({ BADGE_IDLE_MINUTES: 'abc' }).idleMinutes).toBe(3);
  expect(svc.getBadgeConfig({ BADGE_IDLE_MINUTES: '0' }).idleMinutes).toBe(3);
  expect(svc.getBadgeConfig({ BADGE_LOGIN_ENABLED: 'yes' }).enabled).toBe(false);
});
test('normalizeBadgeId trims and rejects junk', () => {
  expect(svc.normalizeBadgeId('  3F2A91C07B44\n')).toBe('3F2A91C07B44');
  expect(svc.normalizeBadgeId('')).toBeNull();
  expect(svc.normalizeBadgeId(123)).toBeNull();
  expect(svc.normalizeBadgeId('x'.repeat(101))).toBeNull();
});
test('resolveBadgeLogin returns the shared tech user and the technician', async () => {
  await expect(svc.resolveBadgeLogin(makeDb(), 'B-1', on)).resolves.toEqual({
    user: { id: 9, username: 'tech', role: 'tech' },
    technician: { technician_id: 7, name: 'J. Smith' },
    badge_id: 'B-1',
  });
});
test.each([
  ['badge login off', { cfg: { ...on, enabled: false } }, 503, 'disabled'],
  ['shared user missing', { users: [] }, 500, 'misconfigured'],
  ['shared user is not tech', { users: [{ ...sharedUser, role: 'admin' }] }, 500, 'misconfigured'],
  ['shared user inactive', { users: [{ ...sharedUser, is_active: false }] }, 500, 'misconfigured'],
  ['unknown badge', { badge: [] }, 403, 'unknown_badge'],
  ['operator badge', { badge: [{ ...goodBadge, role: 'operator', technician_id: null }] }, 403, 'not_for_parts'],
  ['unlinked technician badge', { badge: [{ ...goodBadge, technician_id: null }] }, 403, 'not_for_parts'],
  ['badge off', { badge: [{ ...goodBadge, active: false }] }, 403, 'badge_off'],
  ['technician inactive', { badge: [{ ...goodBadge, technician_active: false }] }, 403, 'badge_off'],
])('resolveBadgeLogin refuses: %s', async (_n, { cfg = on, ...db }, status, code) => {
  const err = await svc.resolveBadgeLogin(makeDb(db), 'B-1', cfg).catch((e) => e);
  expect(err).toBeInstanceOf(svc.BadgeAuthError);
  expect(err).toMatchObject({ status, code, message: svc.BADGE_MESSAGES[code] });
});
test('signBadgeToken carries the technician and isBadgeClaims recognizes it', () => {
  const identity = { user: { id: 9, username: 'tech', role: 'tech' },
    technician: { technician_id: 7, name: 'J. Smith' }, badge_id: 'B-1' };
  const claims = jwt.verify(svc.signBadgeToken(identity, { secret: 's', ttl: '12h' }), 's');
  expect(claims).toMatchObject({ id: 9, username: 'tech', role: 'tech', technician_id: 7,
    technician_name: 'J. Smith', badge_id: 'B-1', auth: 'badge' });
  expect(svc.isBadgeClaims(claims)).toBe(true);
  expect(svc.isBadgeClaims({ id: 1, role: 'tech' })).toBe(false);
});
test('checkBadgeStillValid checks badge, link and technician together', async () => {
  const db = { query: jest.fn().mockResolvedValueOnce({ rows: [{ ok: 1 }] }).mockResolvedValueOnce({ rows: [] }) };
  await expect(svc.checkBadgeStillValid(db, { badge_id: 'B-1', technician_id: 7 })).resolves.toBe(true);
  await expect(svc.checkBadgeStillValid(db, { badge_id: 'B-1', technician_id: 7 })).resolves.toBe(false);
  expect(db.query.mock.calls[0][1]).toEqual(['B-1', 7]);
});
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd backend && npx jest __tests__/unit/badgeAuth/badgeAuthService.test.js`. Expected: FAIL with "Cannot find module".
- [ ] **Step 3: Implement `badgeAuthService.js`** to the interfaces above.
  - Order of checks in `resolveBadgeLogin`:
    1. Return `disabled` if badge login is off.
    2. Look up the shared user: `SELECT user_id, username, role, is_active FROM users WHERE username = $1`. Return `misconfigured` if it's missing, inactive or not `tech`.
    3. Look up the badge: `SELECT br.badge_id, br.role, br.active, br.technician_id, t.name AS technician_name, t.active AS technician_active FROM badge_registrations br LEFT JOIN technicians t ON t.technician_id = br.technician_id WHERE br.badge_id = $1`.
    4. Return `unknown_badge` if there's no row, `not_for_parts` for an operator or unlinked badge, and `badge_off` if the badge or its technician is inactive.
  - `checkBadgeStillValid`: `SELECT 1 FROM badge_registrations br JOIN technicians t ON t.technician_id = br.technician_id WHERE br.badge_id = $1 AND br.technician_id = $2 AND br.active AND t.active`.
  - `signBadgeToken` uses `jwt.sign(payload, secret, { expiresIn: ttl })`.
- [ ] **Step 4: Run the tests and confirm they pass.** Same command. Expected: PASS.
- [ ] **Step 5: Write the failing tests for `checkoutActor`.** Mock `checkBadgeStillValid` only:

```js
jest.mock('../../../src/services/badgeAuth/badgeAuthService', () => ({
  ...jest.requireActual('../../../src/services/badgeAuth/badgeAuthService'),
  checkBadgeStillValid: jest.fn(),
}));
const jwt = require('jsonwebtoken');
const { checkBadgeStillValid } = require('../../../src/services/badgeAuth/badgeAuthService');
const { resolveCheckoutActor, CheckoutActorError } = require('../../../src/services/badgeAuth/checkoutActor');
const bearer = (claims) => 'Bearer ' + jwt.sign(claims, 's');
const badge = { id: 9, username: 'tech', role: 'tech', technician_id: 7, technician_name: 'J. Smith', badge_id: 'B-1', auth: 'badge' };
const opts = { secret: 's', requireBadgeForTech: true };

test('no header is the anonymous MCS path', async () => {
  await expect(resolveCheckoutActor({}, undefined, opts)).resolves.toEqual({ userId: null, technicianId: null, badgeId: null });
});
test.each(['Token abc', 'Bearer not-a-jwt', 'Bearer ' + jwt.sign({ id: 1 }, 'other-secret')])(
  'a bad header is 401, never anonymous: %s', async (h) => {
    await expect(resolveCheckoutActor({}, h, opts)).rejects.toMatchObject({ status: 401, message: 'Invalid or expired session' });
  });
test('a live badge token stamps the technician', async () => {
  checkBadgeStillValid.mockResolvedValue(true);
  await expect(resolveCheckoutActor({}, bearer(badge), opts)).resolves.toEqual({ userId: '9', technicianId: 7, badgeId: 'B-1' });
});
test('a badge turned off since login is 401', async () => {
  checkBadgeStillValid.mockResolvedValue(false);
  await expect(resolveCheckoutActor({}, bearer(badge), opts)).rejects.toMatchObject({ status: 401, message: 'Badge turned off' });
});
test('a tech password session must swipe when badges are required', async () => {
  const err = await resolveCheckoutActor({}, bearer({ id: 9, username: 'tech', role: 'tech' }), opts).catch((e) => e);
  expect(err).toBeInstanceOf(CheckoutActorError);
  expect(err).toMatchObject({ status: 403, message: 'Swipe your badge to check out parts' });
});
test('tech password sessions pass when badges are not required', async () => {
  await expect(resolveCheckoutActor({}, bearer({ id: 9, role: 'tech' }), { ...opts, requireBadgeForTech: false }))
    .resolves.toEqual({ userId: '9', technicianId: null, badgeId: null });
});
test('admins and purchasing are never asked for a badge', async () => {
  await expect(resolveCheckoutActor({}, bearer({ id: 1, role: 'admin' }), opts)).resolves.toMatchObject({ userId: '1' });
  await expect(resolveCheckoutActor({}, bearer({ id: 4, role: 'purchasing' }), opts)).resolves.toMatchObject({ userId: '4' });
});
```

- [ ] **Step 6: Run the tests and confirm they fail.** Run `cd backend && npx jest __tests__/unit/badgeAuth/checkoutActor.test.js`. Expected: FAIL with "Cannot find module".
- [ ] **Step 7: Implement `checkoutActor.js`.**
  - The header must match `/^Bearer (\S+)$/`.
  - Use `jwt.verify(token, secret)`; any throw becomes 401 `Invalid or expired session`.
  - Badge claims go through `checkBadgeStillValid`.
  - A `role === 'tech'` token without badge claims, with `requireBadgeForTech` set, is 403.
- [ ] **Step 8: Run both test files and confirm they pass.** Run `cd backend && npx jest __tests__/unit/badgeAuth`. Expected: PASS.
- [ ] **Step 9: Commit.**

```bash
git add backend/src/services/badgeAuth backend/__tests__/unit/badgeAuth
git commit -m "feat(badge): badge identity service and checkout actor resolution"
```

---

### Task 2: Badge login endpoints (backend)

**Files:**
- Modify: `backend/src/routes/auth.js` (add `GET /badge-config` and `POST /badge-login`, and extend `GET /verify`)
- Modify: `backend/.env.example` (the four `BADGE_*` vars, with one-line comments)
- Modify: `maintenance_call_system/SCHEMA_CONTRACT.md`, "JWT shape" section: document the optional badge claims and add a "How to break things" line ("renaming a badge claim").
- Test: `backend/__tests__/unit/routes/authBadge.test.js`

**Interfaces:**
- Consumes: everything Task 1 produces from `badgeAuthService`. The route passes `pool` from `../../db` as `db`.
- Produces:
  - `GET /api/v1/auth/badge-config` → `200 { enabled: boolean, idleMinutes: number }`
  - `POST /api/v1/auth/badge-login`, body `{ badge_id }`, with its own `express-rate-limit` instance (`windowMs: 60000, max: 30`) and **no** `sanitizeBody`:
    - Success: `200 { token, user: { id, username, role: 'tech', technician_id, technician_name, badge_id, auth: 'badge' } }`
    - Missing or bad number: `400 { message: 'badge_id is required' }`
    - Refused: `403|500|503 { message, code }`, the `{ message }` shape every `auth.js` route uses.
    - Rate limited: `429`
  - `GET /api/v1/auth/verify` with a badge token:
    - Live badge: `200 { user: { user_id, id, username, role, technician_id, technician_name, badge_id, auth: 'badge' } }`
    - Badge turned off: `401 { message: 'Badge turned off' }`
    - Password tokens behave exactly as today.

- [ ] **Step 1: Write the failing route tests.** Setup:

```js
process.env.JWT_SECRET = 'test';
jest.mock('../../../db', () => ({ executeWithRetry: jest.fn(), pool: { query: jest.fn() } }));
jest.mock('../../../src/services/badgeAuth/badgeAuthService', () => ({
  ...jest.requireActual('../../../src/services/badgeAuth/badgeAuthService'),
  resolveBadgeLogin: jest.fn(),
  checkBadgeStillValid: jest.fn(),
}));
// app = express() + express.json() + app.use('/api/v1/auth', require('../../../src/routes/auth'))
```

  Tests:
  - `'GET /badge-config reports the env switch and idle minutes'`: with `BADGE_LOGIN_ENABLED='true'` and `BADGE_IDLE_MINUTES='5'`, the body equals `{ enabled: true, idleMinutes: 5 }`.
  - `'POST /badge-login issues a tech token that carries the technician'`: mock `resolveBadgeLogin` to resolve the Task 1 identity. Expect status 200. `jwt.verify(res.body.token, 'test')` matches `{ role: 'tech', auth: 'badge', technician_id: 7, badge_id: 'B-1' }`, and `res.body.user.technician_name` is `'J. Smith'`.
  - `'POST /badge-login answers a refused badge with 403, never 401'`: mock a rejection with `new BadgeAuthError(403, 'unknown_badge', 'Badge not registered')`. Expect status 403 and body `{ message: 'Badge not registered', code: 'unknown_badge' }`.
  - `'POST /badge-login rejects a missing badge_id with 400'`
  - `'six swipes in a row are not rate-limited like passwords'`: six POSTs in a row, none of them 429.
  - `'GET /verify returns technician fields for a live badge token'`: `checkBadgeStillValid` resolves true and `executeWithRetry` returns the user row. Expect `body.user` to match `{ auth: 'badge', technician_id: 7, technician_name: 'J. Smith', id: 9 }`.
  - `'GET /verify returns 401 once the badge is turned off'`
  - `'GET /verify leaves password tokens unchanged'`: `checkBadgeStillValid` isn't called, and `body.user.auth` is undefined.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd backend && npx jest __tests__/unit/routes/authBadge.test.js`. Expected: FAIL with 404s.
- [ ] **Step 3: Implement the three routes in `auth.js`.**
  - Map `BadgeAuthError` to `{ message: err.message, code: err.code }`. Any other error becomes `500 { message: 'Badge login failed' }`.
  - If `JWT_SECRET` is unset, answer `500 { message: 'Server configuration error' }`, as `/login` does.
- [ ] **Step 4: Run the tests and confirm they pass.** Same command. Expected: PASS.
- [ ] **Step 5: Update `.env.example` and `SCHEMA_CONTRACT.md`** as listed under Files, then commit:

```bash
git add backend/src/routes/auth.js backend/.env.example backend/__tests__/unit/routes/authBadge.test.js maintenance_call_system/SCHEMA_CONTRACT.md
git commit -m "feat(auth): badge login, badge config and badge-aware verify"
```

---

### Task 3: Checkout and return record the tech (backend)

**Files:**
- Create: `backend/migrations/20261214_add_transaction_technician.sql`
- Create: `backend/src/services/inventory/inventoryEvents.js`. Move the SSE `clients` set and `notifyInventoryChange` out of `parts.js` unchanged.
- Create: `backend/src/services/inventory/partMovements.js`
- Create: `backend/src/routes/partMovements.js`
- Modify: `backend/src/routes/parts.js`:
  - Delete the `router.post('/usage', …)` and `router.post('/return', …)` handlers.
  - The `/events` route and every `notifyInventoryChange()` caller now import from `inventoryEvents`.
- Modify: `backend/src/app.js`: add `app.use('/api/v1/parts', require('./routes/partMovements'))` on the line **before** `app.use('/api/v1/parts', partsRouter)`.
- Modify: `backend/index.js`:
  - Delete the `PartsUsageController` require and instance (lines 112–113) and the dead `app.post('/api/v1/parts/usage', …)` block that follows them (from line 116).
  - Delete the commented-out `partsUsageController` line by the route mounts (line 215).
- Modify: `maintenance_call_system/SCHEMA_CONTRACT.md`, "Inventory contract":
  - The handler now lives in `backend/src/routes/partMovements.js`.
  - The success body adds `transaction`.
  - An unauthenticated call is still accepted.
  - Remove the wrong "defined directly on the Express app in index.js" sentence.
- Test: `backend/__tests__/unit/inventory/partMovements.test.js`
- Test: `backend/__tests__/unit/routes/partMovements.test.js`

**Interfaces:**
- Consumes:
  - `resolveCheckoutActor` and `CheckoutActorError` (Task 1).
  - `getBadgeConfig` (Task 1).
  - `authenticateToken` from `backend/middleware/auth.js`, and `roleAuthorization` from `backend/src/middleware/roleMiddleware.js`.
- Produces:
  - `inventoryEvents`: `addClient(res)`, `removeClient(res)`, `notifyInventoryChange()`.
  - `partMovements` service:
    - `class PartNotFoundError extends Error`
    - `class InsufficientStockError extends Error { available: number; requested: number }`
    - `recordUsage(pool, { partId, quantity, machineId, notes, referenceNumber, actor }) → Promise<transactionRow>`
    - `recordReturn(pool, { partId, quantity, notes, referenceNumber, actor }) → Promise<{ transaction, partName }>`
    - `actor` is `{ userId, technicianId, badgeId }`. The INSERT column order is `(part_id, machine_id, quantity, type, notes, reference_number, user_id, technician_id, badge_id)`.
  - Router `POST /usage` (no auth middleware):
    - Success: `200 { success: true, message: 'Part usage recorded successfully', transaction }`
    - Bad input (`part_id` or `quantity` not a positive whole number; digit strings count): `400 { error: 'Invalid request. Required fields: part_id, quantity (> 0)' }`
    - Unknown part: `404 { error: 'Part not found' }`
    - Short stock: `400 { error: 'Not enough quantity available', available, requested }`
    - Actor refused: `401/403 { error }`
    - Anything else: `500 { error: 'Failed to record part usage', details }`
    - `notes` is `reason || 'Part used'`. `machineId` is a positive integer or `null`. `referenceNumber` is `work_order_number || null`.
  - Router `POST /return` (`authenticateToken`, `roleAuthorization(['admin','tech'])`):
    - Success: `200 { success: true, message: 'Successfully returned <qty> units of <part name> to inventory', transaction }`
    - Same 400 and 404 bodies as `/usage`.
    - Anything else: `500 { error: 'Failed to return parts to inventory', details }`
    - `notes` is `reason || 'Part returned to inventory (unused)'`. `referenceNumber` is `work_order_number || original_transaction_id || null`. Calls `resolveCheckoutActor` with `requireBadgeForTech: false`.

- [ ] **Step 1: Write the migration.**

```sql
-- Who checked a part out or returned it: the badge-identified technician and the badge used.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS technician_id INTEGER REFERENCES technicians(technician_id) ON DELETE SET NULL;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS badge_id VARCHAR(100);
CREATE INDEX IF NOT EXISTS idx_transactions_technician_created ON transactions (technician_id, created_at);
```

- [ ] **Step 2: Write the failing service tests.** Use a fake client from `pool.connect()` that routes on SQL, the same pattern as `postAdjustments.test.js`: `/FOR UPDATE/` returns `locked`, and `/INSERT INTO transactions/` returns `[{ transaction_id: 99 }]`.
  - `'recordUsage locks the part row, decrements, and stamps the actor in one transaction'`:
    - SQL order is `BEGIN`, `/SELECT .* FOR UPDATE/`, `/UPDATE parts SET quantity = quantity - \$1/`, `/INSERT INTO transactions/`, `COMMIT`.
    - INSERT params equal `[3, 52, 2, 'usage', 'slow cylinder', null, '9', 7, 'B-1']`.
    - `client.release` is called once.
  - `'recordUsage refuses more than the locked row holds and rolls back'`: with `locked = [{ quantity: 1, name: 'Seal' }]` and a request for 2, it rejects with `InsufficientStockError` matching `{ available: 1, requested: 2 }`. `ROLLBACK` runs, with no UPDATE and no INSERT.
  - `'recordUsage throws PartNotFoundError for an unknown part'`: `locked = []`, and `ROLLBACK` runs.
  - `'recordUsage rolls back and releases the client when the insert fails'`
  - `'recordReturn adds stock and stamps the actor'`:
    - SQL includes `/UPDATE parts SET quantity = quantity \+ \$1/`.
    - The INSERT type param is `'return'` and its actor params are `'9', 7, 'B-1'`.
    - It resolves `{ transaction: { transaction_id: 99 }, partName: 'Seal' }`.
- [ ] **Step 3: Run the tests and confirm they fail.** Run `cd backend && npx jest __tests__/unit/inventory/partMovements.test.js`. Expected: FAIL with "Cannot find module".
- [ ] **Step 4: Implement `partMovements.js`.**
  - Take one client from `pool.connect()` and run `BEGIN`.
  - Lock the row with `SELECT quantity, name FROM parts WHERE part_id = $1 FOR UPDATE` and check stock against that locked row.
  - Run the UPDATE with `updated_at = CURRENT_TIMESTAMP`, then `INSERT … RETURNING *`, then `COMMIT`.
  - On any error, `ROLLBACK` and rethrow. Release the client in `finally`.
- [ ] **Step 5: Run the tests and confirm they pass.** Same command. Expected: PASS.
- [ ] **Step 6: Write the failing router tests.** Setup:

```js
process.env.JWT_SECRET = 'test';
jest.mock('../../../db', () => ({ pool: {} }));
jest.mock('../../../src/services/inventory/inventoryEvents', () => ({ notifyInventoryChange: jest.fn() }));
jest.mock('../../../src/services/inventory/partMovements', () => {
  const a = jest.requireActual('../../../src/services/inventory/partMovements');
  return { ...a, recordUsage: jest.fn(), recordReturn: jest.fn() };
});
jest.mock('../../../src/services/badgeAuth/checkoutActor', () => {
  const a = jest.requireActual('../../../src/services/badgeAuth/checkoutActor');
  return { ...a, resolveCheckoutActor: jest.fn() };
});
// app.use('/api/v1/parts', require('../../../src/routes/partMovements'))
```

  Tests:
  - `'an anonymous call (MCS) still records usage, with no actor'`:
    - `resolveCheckoutActor` is called with `({}, undefined, …)` and resolves to nulls.
    - `recordUsage` is called with `expect.objectContaining({ partId: 3, quantity: 2, notes: 'Maintenance call resolution', referenceNumber: 'MC-12', actor: { userId: null, technicianId: null, badgeId: null } })`.
    - Expect status 200 with `body.success` true.
  - `'keeps the 400 body MCS reads when stock is short'`: when `recordUsage` rejects with `new InsufficientStockError(1, 2)`, expect 400 and `{ error: 'Not enough quantity available', available: 1, requested: 2 }`.
  - `'a refused actor stops the checkout before any stock moves'`: when `resolveCheckoutActor` rejects with `new CheckoutActorError(403, 'Swipe your badge to check out parts')`, expect 403 with `{ error: 'Swipe your badge to check out parts' }`, and `recordUsage` is never called.
  - `'requires a badge for tech checkouts only when BADGE_LOGIN_ENABLED is true'`: the third argument to `resolveCheckoutActor` has `requireBadgeForTech: true` when the env is `'true'`, and `false` when it is unset.
  - `'rejects a quantity that is not a positive whole number with 400'`: try `0`, `-1`, `1.5`, `'abc'` and a missing value. Today `'abc'` gets through to a 500.
  - `'notifies inventory listeners after a successful checkout'`
  - `'return needs a session and records the actor'`:
    - With no Authorization header, expect 401.
    - With a tech token, expect 200. `resolveCheckoutActor`'s third argument has `requireBadgeForTech: false`, and `recordReturn` gets the resolved actor.
- [ ] **Step 7: Run the tests and confirm they fail.** Run `cd backend && npx jest __tests__/unit/routes/partMovements.test.js`. Expected: FAIL with "Cannot find module".
- [ ] **Step 8: Implement the router and wire it in.**
  - Create `routes/partMovements.js`.
  - Create `inventoryEvents.js` and switch `parts.js` over to it.
  - Delete the old `parts.js` handlers and the dead `index.js` code.
  - Mount the router in `app.js` as listed under Files.
- [ ] **Step 9: Run the whole backend suite.** Run `cd backend && npm run test:ci`. Expected: PASS, including the existing suites.
- [ ] **Step 10: Apply the migration to the dev DB.**
  - Run `cd backend && npm run migrate`. Expected: a line `applied: … | already recorded: N` whose list includes `20261214_add_transaction_technician.sql`. Other files from `main` that dev hasn't seen yet may be listed too.
  - Run it again. Expected: `applied: (none) | already recorded: …`.
  - The columns are nullable and additive, so the count-UI branch running on the same dev DB is unaffected. The runner ignores recorded files it can't find, so neither branch trips over the other's migrations.
- [ ] **Step 11: Commit.**

```bash
git add backend/migrations/20261214_add_transaction_technician.sql backend/src/services/inventory backend/src/routes/partMovements.js backend/src/routes/parts.js backend/src/app.js backend/index.js backend/__tests__/unit/inventory backend/__tests__/unit/routes/partMovements.test.js maintenance_call_system/SCHEMA_CONTRACT.md
git commit -m "feat(parts): record who checked out or returned a part, in one real transaction"
```

---

### Task 4: Badge registry admin API and technician sync (backend)

**Files:**
- Create: `backend/src/services/badges/badgeAdminService.js`
- Create: `backend/src/routes/badges.js`
- Modify: `backend/src/app.js` (add `app.use('/api/v1/badges', require('./routes/badges'))`)
- Modify: `backend/src/controllers/TechniciansController.js`. `updateTechnician` and `deleteTechnician` run on one `pool.connect()` client inside `BEGIN`/`COMMIT`. After the technician UPDATE, they call `syncTechnicianBadges` with `technician_id`, `name` and `active` from that UPDATE's `RETURNING` row.
- Test: `backend/__tests__/unit/badges/badgeAdminService.test.js`
- Test: `backend/__tests__/unit/routes/badges.test.js`
- Test: `backend/__tests__/unit/controllers/techniciansBadgeSync.test.js`

**Interfaces:**
- Consumes: `normalizeBadgeId` (Task 1), `authenticateToken`, `roleAuthorization`.
- Produces:
  - `class BadgeAdminError extends Error { status; code?; holder? }`, constructed as `new BadgeAdminError(status, message, { code, holder })`.
  - `BadgeRow` is `{ badge_id, person_name, role: 'operator'|'technician', technician_id: number|null, technician_name: string|null, active: boolean }`.
  - Service functions:
    - `listActiveBadges(db) → Promise<BadgeRow[]>` returns active rows only, joined to `technicians` for `technician_name`.
    - `setTechnicianBadge(pool, technicianId, badgeId) → Promise<BadgeRow>`
    - `removeTechnicianBadge(pool, technicianId) → Promise<{ turnedOff: number }>`
    - `createOperatorBadge(pool, { badgeId, personName }) → Promise<BadgeRow>`
    - `updateOperatorBadge(pool, currentBadgeId, { badgeId?, personName? }) → Promise<BadgeRow>`
    - `removeOperatorBadge(pool, badgeId) → Promise<{ turnedOff: number }>`
    - `syncTechnicianBadges(client, { technicianId, name, active }) → Promise<void>`, implemented as one statement: `UPDATE badge_registrations SET person_name = $2, active = (active AND $3), updated_at = NOW() WHERE technician_id = $1`.
  - HTTP (admin only: `authMiddleware` from `backend/src/middleware/authMiddleware.js` + `roleAuthorization(['admin'])`, the same guard as the technicians routes):
    - `GET /api/v1/badges` → `BadgeRow[]`
    - `PUT /api/v1/badges/technicians/:technicianId`, body `{ badge_id }` → `BadgeRow`
    - `DELETE /api/v1/badges/technicians/:technicianId` → `{ turnedOff }`
    - `POST /api/v1/badges/operators`, body `{ badge_id, person_name }` → `201 BadgeRow`
    - `PUT /api/v1/badges/operators/:badgeId`, body `{ badge_id?, person_name? }` → `BadgeRow`
    - `DELETE /api/v1/badges/operators/:badgeId` → `{ turnedOff }`
    - Errors: `BadgeAdminError` → `{ error, code?, holder? }`. A bad number → `400 { error: 'A badge number is required' }`. A bad name (empty or longer than 255) → `400 { error: 'A name is required' }`. Anything else → `500 { error: 'Badge update failed' }`.

**Claiming a number** (shared by the technician and operator writes; runs inside the caller's transaction, after `SELECT … FROM badge_registrations WHERE badge_id = $1 FOR UPDATE`):

| Existing row for the scanned number | Result |
|---|---|
| none | `INSERT` with `active = true` |
| `active = false` | `UPDATE` that row to the new holder (`person_name`, `role`, `technician_id`, `active = true`) |
| active, same holder (same technician, or the operator row being edited) | keep it; just set `person_name` |
| active, `role = 'technician'`, `technician_id IS NULL`, and a technician is claiming it | link it: `UPDATE technician_id, person_name` |
| active, anyone else | `409 'This badge is already assigned to <person_name>'`, `{ code: 'badge_in_use', holder }` |

`setTechnicianBadge` order:
1. `BEGIN`.
2. `SELECT technician_id, name, active FROM technicians WHERE technician_id = $1 FOR UPDATE`. Missing → `404 'Technician not found'`. Inactive → `409 'Reactivate this technician before giving them a badge'`.
3. Claim the number.
4. `UPDATE badge_registrations SET active = false, updated_at = NOW() WHERE technician_id = $1 AND badge_id <> $2 AND active`.
5. `COMMIT`.

`updateOperatorBadge`: lock the current row with `role = 'operator' AND active` (missing → `404 'Operator badge not found'`). When the number changes, claim the new number and turn the old row off; otherwise update `person_name` only.

No new index: `badge_id` is already the primary key (one row per number), and the technician row lock serializes writes for one tech.

- [ ] **Step 1: Write the failing service tests**, using the fake-client pattern with SQL routing. Tests:
  - `'giving a tech a new number turns their old badge off in the same transaction'`: the claim runs, then `/SET active = false .* badge_id <> \$2/` with params `[7, 'NEW-1']`, between `BEGIN` and `COMMIT`.
  - `'a number that was turned off is reused for the new holder'`: the existing row is inactive, so it's an UPDATE with `active = true` and no INSERT.
  - `'a number active on someone else is refused, naming the holder'`: rejects as `{ status: 409, code: 'badge_in_use', holder: 'R. Lopez', message: 'This badge is already assigned to R. Lopez' }`, then `ROLLBACK`.
  - `'scanning the tech’s current number again changes nothing'`: no INSERT, and the same row comes back.
  - `'an unlinked technician badge can be linked to a tech'`
  - `'an inactive technician cannot be given a badge'`: status 409.
  - `'remove turns the badge off without deleting it'`
  - `'operator badges: create, reuse an off number, refuse an active one, change number, rename, remove'`: one `describe` with one test per case.
  - `'syncTechnicianBadges carries the name and the active flag'`: params `[7, 'J. Smith', false]`.
  - `'never edits a badge number, deletes a badge row, or touches past transactions'`: run every function above against one recording client, then assert no SQL matched `/SET\s+badge_id|DELETE\s+FROM\s+badge_registrations|UPDATE\s+transactions/i`.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd backend && npx jest __tests__/unit/badges`. Expected: FAIL with "Cannot find module".
- [ ] **Step 3: Implement `badgeAdminService.js`** following the rules table above.
- [ ] **Step 4: Run the tests and confirm they pass.** Same command. Expected: PASS.
- [ ] **Step 5: Write the failing router and controller tests.**
  - Router: mock the service and keep the real `BadgeAdminError`. Sign tokens with `'test'`. Mock `../../../db` as `{ pool: { query: jest.fn() } }` and have it resolve the token's user row, because `authMiddleware` re-reads the user.
    - `'only admins can manage badges'`: a tech token on `GET /api/v1/badges` gets 403.
    - `'PUT /technicians/:id passes the trimmed badge number'`: expect `setTechnicianBadge` to be called with `({}, 7, '3F2A91C07B44')` from a body of `'  3F2A91C07B44 '`.
    - `'a conflict comes back as 409 with the holder'`
    - `'rejects an empty badge number with 400'`
    - `'POST /operators requires a name'`
  - Controller (mock `../../../db` as `{ pool: { connect: jest.fn(), query: jest.fn() } }`; mock `syncTechnicianBadges`):
    - `'deactivating a technician turns their badges off in the same transaction'`: `BEGIN`, then `UPDATE technicians SET active = false` (returning `{ technician_id: 7, name: 'J. Smith', active: false }`), then `syncTechnicianBadges(client, { technicianId: 7, name: 'J. Smith', active: false })`, then `COMMIT`.
    - `'turning Active off in the edit dialog also turns the badge off'`: `updateTechnician` with `{ name: 'J. Smith', active: false }` leads to sync with `active: false`.
    - `'renaming a technician renames their badges'`
    - `'rolls back when the badge update fails'`: `ROLLBACK`, a 500 response, and `release` is called.
- [ ] **Step 6: Run the tests and confirm they fail.** Run `cd backend && npx jest __tests__/unit/routes/badges.test.js __tests__/unit/controllers/techniciansBadgeSync.test.js`. Expected: FAIL.
- [ ] **Step 7: Implement `routes/badges.js`**, mount it, and change the two controller methods. The existing duplicate-name check and the 404 / 400 responses stay the same, but run on the client.
- [ ] **Step 8: Run the whole backend suite.** Run `cd backend && npm run test:ci`. Expected: PASS.
- [ ] **Step 9: Commit.**

```bash
git add backend/src/services/badges backend/src/routes/badges.js backend/src/app.js backend/src/controllers/TechniciansController.js backend/__tests__/unit/badges backend/__tests__/unit/routes/badges.test.js backend/__tests__/unit/controllers/techniciansBadgeSync.test.js
git commit -m "feat(badges): IMMS badge registry API; deactivating or renaming a tech syncs their badge"
```

---

### Task 5: "By" on transaction history

**Files:**
- Create: `backend/src/services/transactions/performedBy.js`
- Modify: `backend/src/routes/transactions.js` (`GET /`) and `backend/src/routes/parts.js` (`GET /usage/history`): add the select and join fragments, and return `withPerformedBy(result.rows)`.
- Create: `frontend/src/pages/transactionsFilter.ts`
- Modify: `frontend/src/pages/Transactions.tsx`:
  - `Transaction` gets `technician_id: number | null; performed_by: string | null`.
  - Add a column `{ key: 'performed_by', label: 'By', render: r => r.performed_by ?? '—' }` after Machine.
  - Add a "Technician" select (`All` plus `technicianOptions(transactions)`) next to the search box.
  - The filter effect uses `filterTransactions`.
  - The Excel export inserts "By" as column 5 (width 20). Every reference from Quantity onward moves right by one:
    - title merge `A1:G1`
    - the Total Cost cell and its merge `F2:G2`
    - currency format on column 7
    - centering on columns 6–7
- Test: `backend/__tests__/unit/transactions/performedBy.test.js`
- Test: `frontend/src/pages/__tests__/transactionsFilter.test.ts`

> **Carry the user's uncommitted fix first.** In the main folder, `Transactions.tsx` has a local change: it imports `../utils/axios` instead of `axios`, and it refuses a non-array response.
>
> Without it, the page's relative URL goes through the CRA proxy to the **prod** API on dev, and gets `index.html` on prod builds, so the "By" column could never be checked. Step 0 brings the fix over as its own commit. When the user later commits the same change elsewhere, the identical hunks merge cleanly.

**Interfaces:**
- Consumes: the `transactions.technician_id` column (Task 3).
- Produces:
  - `PERFORMED_BY_COLUMNS = 't.technician_id, tech.name AS technician_name, u.username AS performed_by_username, t.reference_number AS performed_by_reference'`. `/usage/history` doesn't select `reference_number` today, which is why it's included here.
  - `PERFORMED_BY_JOINS`: `LEFT JOIN technicians tech ON tech.technician_id = t.technician_id` and `LEFT JOIN users u ON u.user_id::text = t.user_id::text`. `transactions.user_id` is VARCHAR in the live schema.
  - `performedBy(row) → string | null`: `technician_name`, else `performed_by_username`, else `'Maintenance call ' + performed_by_reference` when that starts with `MC-`, else `null`.
  - `withPerformedBy(rows) → rows` with `performed_by` added.
  - `filterTransactions<T extends { part_name?, manufacturer_part_number?, machine_name?, performed_by?, technician_id? }>(rows: T[], { searchTerm: string, technicianId: number | 'all' }) → T[]`
  - `technicianOptions(rows) → { technician_id: number; name: string }[]`: distinct by `technician_id`, with `name` taken from `performed_by`, sorted by name, skipping rows without a technician.

- [ ] **Step 0: Carry the user's fix.**
  - From the worktree root, run `git -C "C:/Users/Fiser/fiservinventory_win" diff frontend/src/pages/Transactions.tsx | git apply`.
  - Commit only that file: `fix(transactions): load through the shared API client and reject non-array responses`.
  - The main folder's working copy stays as it is.
- [ ] **Step 1: Write the failing tests.**
  - Backend:
    - `'the technician name wins'`
    - `'falls back to the username'`
    - `'labels maintenance-call rows'`: `{ performed_by_reference: 'MC-42' }` gives `'Maintenance call MC-42'`.
    - `'returns null when nothing is known'`
    - `'the join compares user ids as text'`: `expect(PERFORMED_BY_JOINS).toMatch(/u\.user_id::text = t\.user_id::text/)`.
  - Frontend:
    - `'filters to one technician'`
    - `'all keeps every row'`
    - `'search also matches who did it'`: `'smith'` finds rows with `performed_by` `'J. Smith'`.
    - `'technician options are distinct and sorted'`
- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd backend && npx jest __tests__/unit/transactions` and `cd frontend && npx jest src/pages/__tests__/transactionsFilter.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement both modules and wire the two routes and the page.**
- [ ] **Step 4: Run the tests and typecheck.** Run the same tests, then `cd frontend && npx tsc --noEmit`. Expected: PASS, with no type errors.
- [ ] **Step 5: Commit.**

```bash
git add backend/src/services/transactions backend/src/routes/transactions.js backend/src/routes/parts.js backend/__tests__/unit/transactions frontend/src/pages/transactionsFilter.ts frontend/src/pages/__tests__/transactionsFilter.test.ts frontend/src/pages/Transactions.tsx
git commit -m "feat(transactions): show who checked each part out, with a technician filter and export column"
```

---

### Task 6: Frontend badge plumbing (scanner hook, API client, axios header)

**Files:**
- Create: `frontend/src/hooks/useBadgeScanner.ts`
- Create: `frontend/src/services/badgeApi.ts`
- Create: `frontend/src/test-utils/keyboard.ts`
- Modify: `frontend/src/utils/axios.ts`. Move the request interceptor body into an exported `attachSessionToken(config)`, which sets `Authorization` from `localStorage.token` **only when the request has no Authorization header yet**. Register it with `interceptors.request.use(attachSessionToken, …)`.
- Test: `frontend/src/hooks/__tests__/useBadgeScanner.test.tsx`
- Test: `frontend/src/utils/__tests__/attachSessionToken.test.ts`

**Interfaces:**
- Consumes: the Task 2 endpoints (`/api/v1/auth/badge-config`, `/api/v1/auth/badge-login`) and the Task 4 endpoints (`/api/v1/badges…`).
- Produces:

```ts
// useBadgeScanner.ts
export const BADGE_MIN_LENGTH = 8;
export const BADGE_MAX_GAP_MS = 50;
export const BADGE_IDLE_SUBMIT_MS = 150;
export interface BadgeScannerOptions { onScan: (badgeId: string) => void; enabled?: boolean } // enabled defaults to true
export function useBadgeScanner(options: BadgeScannerOptions): void;

// badgeApi.ts (all calls through axiosInstance from '../utils/axios'; ids in paths are encodeURIComponent'ed)
export interface BadgeConfig { enabled: boolean; idleMinutes: number }
export interface BadgeUser { id: number; username: string; role: string; technician_id: number; technician_name: string; badge_id: string; auth: 'badge' }
export interface BadgeRow { badge_id: string; person_name: string; role: 'operator' | 'technician'; technician_id: number | null; technician_name: string | null; active: boolean }
export const badgeApi: {
  getConfig(): Promise<BadgeConfig>;
  login(badgeId: string): Promise<{ token: string; user: BadgeUser }>;
  list(): Promise<BadgeRow[]>;
  setTechnicianBadge(technicianId: number, badgeId: string): Promise<BadgeRow>;
  removeTechnicianBadge(technicianId: number): Promise<void>;
  createOperator(badgeId: string, personName: string): Promise<BadgeRow>;
  updateOperator(currentBadgeId: string, changes: { badge_id?: string; person_name?: string }): Promise<BadgeRow>;
  removeOperator(badgeId: string): Promise<void>;
};
export function badgeErrorMessage(err: unknown, fallback: string): string; // err.response.data.error, else .message, else fallback

// test-utils/keyboard.ts (callers use jest fake timers; default target is document.activeElement, else document.body)
// typeKeys advances timers by gapMs before each keydown and, when the keydown isn't prevented and the
// target is an input or textarea, appends the character with fireEvent.change, as a browser would.
export function typeKeys(text: string, opts?: { target?: Element; gapMs?: number }): void; // gapMs defaults to 150
export function swipe(badge: string, opts?: { target?: Element; gapMs?: number }): boolean; // typeKeys at 5 ms, then Enter; returns fireEvent's result for Enter (false = prevented)

// utils/axios.ts
export function attachSessionToken<C extends { headers?: any }>(config: C): C;
```

**Scanner behavior (decided):**
- Listen for `keydown` on `window` in the capture phase, only while `enabled`.
- Ignore events with `ctrlKey`, `altKey` or `metaKey`, and any key that isn't a single character or `Enter`.
- Use `Date.now()` for timing. A key arriving more than `BADGE_MAX_GAP_MS` after the previous one starts a new burst, and the hook remembers which input or textarea was focused when the burst started.
- Once the burst already holds `BADGE_MIN_LENGTH` characters, `preventDefault()` every further burst character.
- The burst completes on `Enter` (call `preventDefault()`) or after `BADGE_IDLE_SUBMIT_MS` of silence, but only if it is at least `BADGE_MIN_LENGTH` long. Shorter bursts are dropped, and their `Enter` passes through untouched.
- On completion, if the burst-start element's value ends with the first `BADGE_MIN_LENGTH` burst characters, remove them. Use the native `HTMLInputElement` / `HTMLTextAreaElement` value setter and dispatch a bubbling `input` event, so React state updates. Then call `onScan(badge.trim())`.

- [ ] **Step 1: Write the failing tests.** Use `jest.useFakeTimers()`, the `test-utils/keyboard` helpers, and a harness component `<Harness onScan={fn} enabled />` that renders a controlled `<input aria-label="search">`.
  - `'a reader-speed burst ending in Enter is a scan'`: `swipe('3F2A91C07B44')` returns false (Enter prevented), and `onScan` is called with `'3F2A91C07B44'`.
  - `'a burst without Enter is a scan after a short pause'`: `typeKeys('3F2A91C07B44', { gapMs: 5 })`, advance 200 ms, and `onScan` is called once.
  - `'hand typing is never a scan'`: `typeKeys('3F2A91C07B44', { gapMs: 120 })` plus Enter, and `onScan` is not called.
  - `'a fast seven-key burst is still too short to be a badge'`: `swipe('gaskets', { gapMs: 20 })` returns true (Enter not prevented), and `onScan` is not called.
  - `'keys pressed with Ctrl, Alt or Meta are ignored'`: a Ctrl+R keydown in the middle of a 5 ms burst doesn't break it or add an `r`.
  - `'a swipe into a focused text box leaves the box as it was'`: focus the input, `typeKeys('pu', { gapMs: 150 })`, then `swipe('3F2A91C07B44')`. The input value is `'pu'` and `onScan` is called once.
  - `'does nothing while disabled'`
  - `attachSessionToken`:
    - `'adds the stored token when no Authorization header is set'`
    - `'keeps an explicit Authorization header'`
    - Use plain `{ headers: {} }` configs, because `src/__mocks__/axios.ts` replaces axios in tests.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd frontend && npx jest src/hooks/__tests__/useBadgeScanner.test.tsx src/utils/__tests__/attachSessionToken.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the hook, `badgeApi.ts`, `keyboard.ts` and the `axios.ts` change.**
- [ ] **Step 4: Run the tests and typecheck.** Run the same tests, then `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit.**

```bash
git add frontend/src/hooks/useBadgeScanner.ts frontend/src/hooks/__tests__/useBadgeScanner.test.tsx frontend/src/services/badgeApi.ts frontend/src/test-utils/keyboard.ts frontend/src/utils/axios.ts frontend/src/utils/__tests__/attachSessionToken.test.ts
git commit -m "feat(badge): reader-speed badge scanner, badge API client, per-request auth header"
```

---

### Task 7: Badge sessions in AuthContext (sign-in, reload, idle logout)

**Files:**
- Create: `frontend/src/hooks/useBadgeIdleLogout.ts`
- Modify: `frontend/src/contexts/AuthContext.tsx`
- Test: `frontend/src/hooks/__tests__/useBadgeIdleLogout.test.tsx`
- Test: `frontend/src/contexts/__tests__/AuthContextBadge.test.tsx`

**Interfaces:**
- Consumes: `badgeApi.getConfig`, `badgeApi.login`, `badgeErrorMessage`, `BadgeConfig` (Task 6).
- Produces:

```ts
// useBadgeIdleLogout.ts
export const BADGE_ACTIVITY_KEY = 'badgeLastActivity';
export function useBadgeIdleLogout(opts: { active: boolean; idleMinutes: number; onIdle: () => void }): void;

// AuthContext: User gains optional fields
//   technician_id?: number; technician_name?: string; badge_id?: string; auth?: 'badge'
// AuthContextType gains:
badgeConfig: BadgeConfig;                                  // { enabled: false, idleMinutes: 3 } until loaded, and on error
loginWithBadge(badgeId: string): Promise<{ token: string; user: User }>; // throws Error(server message)
endBadgeSession(message?: string): void;                   // logout; keeps message for the login page
badgeError: string | null;
clearBadgeError(): void;
```

**Behavior (decided):**
- **Idle hook.** While `active`:
  - On mount, a stored timestamp older than `idleMinutes` calls `onIdle()` at once. A missing timestamp is set to now.
  - `keydown`, `mousedown`, `touchstart` and `wheel` on `window` store `Date.now()`, written at most once every 5 seconds.
  - A 10-second interval calls `onIdle()` once the stored time is older than the limit.
- **AuthContext:**
  - Loads `badgeConfig` on mount.
  - `loginWithBadge` stores `token`, `authMethod = 'badge'` and `BADGE_ACTIVITY_KEY = now`, sets the axios default header, and sets `user`.
  - The `beforeunload` handler keeps the token when `rememberMe === 'true'` **or** `authMethod === 'badge'`.
  - `handleLogout` also removes `authMethod` and `BADGE_ACTIVITY_KEY`.
  - A password `login` clears `authMethod`.
  - Mounts `useBadgeIdleLogout({ active: user?.auth === 'badge', idleMinutes: badgeConfig.idleMinutes, onIdle: handleLogout })`. There's no countdown warning before the idle logout.
  - `loginWithBadge` failures throw `new Error(badgeErrorMessage(err, 'Badge login failed'))`, the same way `login` throws.

- [ ] **Step 1: Write the failing tests.** Use fake timers and `localStorage`.
  - Idle hook:
    - `'logs out after the idle minutes pass with no activity'`: idle 3 minutes, advance 3 minutes 10 seconds, and `onIdle` fires once.
    - `'activity keeps the session alive'`
    - `'a reload with recent activity keeps the session'`: stored time is 60 seconds ago; mount, and `onIdle` doesn't fire.
    - `'a reload after the idle limit logs out at once'`: stored time is 4 minutes ago; mount, and `onIdle` fires immediately.
    - `'does nothing for password sessions'`
  - AuthContext (mock `../../services/badgeApi`; `verify` through the existing `src/__mocks__/axios` pattern):
    - `'loginWithBadge signs in as the technician'`: `user.technician_name`, and `localStorage.authMethod === 'badge'`.
    - `'a page unload keeps a badge session'`
    - `'a refused badge throws the server message and stays signed out'`
    - `'badge config falls back to off when the API fails'`
    - `'endBadgeSession signs out and keeps the message for the login page'`
- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd frontend && npx jest src/hooks/__tests__/useBadgeIdleLogout.test.tsx src/contexts/__tests__/AuthContextBadge.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement the hook and the `AuthContext` changes.** The existing `AuthContext.test.tsx` must keep passing.
- [ ] **Step 4: Run the tests and typecheck.** Run the two new test files plus `src/contexts/__tests__/AuthContext.test.tsx`, then `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit.**

```bash
git add frontend/src/hooks/useBadgeIdleLogout.ts frontend/src/hooks/__tests__/useBadgeIdleLogout.test.tsx frontend/src/contexts/AuthContext.tsx frontend/src/contexts/__tests__/AuthContextBadge.test.tsx
git commit -m "feat(auth): badge sessions with idle logout that survives the kiosk reload"
```

---

### Task 8: Badge sign-in page, name in the app bar, swipe to switch

**Files:**
- Modify: `frontend/src/pages/Login.tsx`
- Create: `frontend/src/components/BadgeSessionSwitcher.tsx`
- Modify: `frontend/src/components/Navigation.tsx`. In a badge session the app bar shows `Checking out as <technician_name>` instead of the username, and the sign-out button reads `Not you? Log out`. Render `<BadgeSessionSwitcher />` inside the layout.
- Test: `frontend/src/pages/__tests__/LoginBadge.test.tsx`
- Test: `frontend/src/components/__tests__/BadgeSessionSwitcher.test.tsx`

**Interfaces:**
- Consumes: `useBadgeScanner` and `swipe` (Task 6); `badgeConfig`, `loginWithBadge`, `endBadgeSession`, `badgeError`, `clearBadgeError` and `user` from `useAuth()` (Task 7).
- Produces: `BadgeSessionSwitcher: React.FC` (no props).

**Behavior (decided):**
- **Login page with `badgeConfig.enabled`:**
  - A badge panel ("Swipe your badge" / "Hold it to the reader") sits above a text button, "Sign in with username & password", that expands the existing form (MUI `Collapse`, collapsed by default and not auto-focused).
  - The scanner is enabled while `!isAuthenticated` and no login is in flight.
  - A scan calls `loginWithBadge` and then the same `returnTo` / `navigate('/')` finish as a password login. Extract a local `finishLogin(token, user)` helper inside `Login.tsx`.
  - Errors come from the thrown message or `badgeError` and show in the existing `Alert`. The next swipe calls `clearBadgeError`.
- **Login page with `badgeConfig.enabled` off:** the page renders exactly as today.
- **Switcher:**
  - Scanner enabled while `user?.auth === 'badge'` and not switching.
  - The same `badge_id` is ignored (the keydowns already count as activity).
  - A different badge calls `loginWithBadge(badge)`. Success shows a 3-second Snackbar, `Now checking out as <name>`. Failure calls `endBadgeSession(message)`.

- [ ] **Step 1: Write the failing tests.** Mock `useAuth`; use fake timers and `swipe`.
  - Login:
    - `'shows the swipe prompt when badge login is on'`
    - `'a swipe signs in and goes to the dashboard'`
    - `'a refused swipe shows the reason'`
    - `'the password form is one click away'`
    - `'with badge login off the page is the classic form'`: the Username field is present and visible, with no swipe text.
    - `'honors returnTo after a swipe'`: stub `window.location.replace`; expect a call with `http://localhost:3003/#token=…`.
  - Switcher:
    - `'a different badge switches the tech'`
    - `'the same badge does nothing'`
    - `'an unknown badge ends the session with the reason'`: `endBadgeSession('Badge not registered')`.
    - `'stays quiet in password sessions'`
- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd frontend && npx jest src/pages/__tests__/LoginBadge.test.tsx src/components/__tests__/BadgeSessionSwitcher.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement the Login, switcher and Navigation changes.** `Navigation.test.tsx` must keep passing.
- [ ] **Step 4: Run the tests and typecheck.** Run the two new test files plus `src/components/__tests__/Navigation.test.tsx`, then `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit.**

```bash
git add frontend/src/pages/Login.tsx frontend/src/pages/__tests__/LoginBadge.test.tsx frontend/src/components/BadgeSessionSwitcher.tsx frontend/src/components/__tests__/BadgeSessionSwitcher.test.tsx frontend/src/components/Navigation.tsx
git commit -m "feat(login): swipe-first login page, technician name in the app bar, swipe to switch"
```

---

### Task 9: Record Usage needs a badge

**Files:**
- Modify: `frontend/src/components/PartsUsageDialog.tsx`
- Test: `frontend/src/components/__tests__/PartsUsageDialogBadge.test.tsx`

**Interfaces:**
- Consumes:
  - `useAuth()`: `user`, `badgeConfig`.
  - `badgeApi.login` and `badgeErrorMessage` (Task 6). Never `loginWithBadge`, because that would replace the cart's shared session.
  - `useBadgeScanner` (Task 6).
  - The per-request header that `attachSessionToken` preserves (Task 6).
- Produces: no new exports.

**Behavior (decided):**
- `needsSwipe = badgeConfig.enabled && user?.role === 'tech' && user?.auth !== 'badge'`.
- State `swipe: { token: string; technicianName: string } | null`, reset whenever `open` changes.
- **Waiting for a swipe** (`needsSwipe && !swipe`):
  - A prompt at the top reads `Swipe your badge to check out`.
  - The part, machine, quantity and reason inputs and the Record Usage button are disabled.
  - The scanner is enabled. A scan calls `badgeApi.login(badge)`, then sets `swipe` from `{ token, user.technician_name }`. A failure shows `badgeErrorMessage(err, 'Badge login failed')` in the dialog's `Alert`.
- **"Checked out by" line:** shows `Checked out by: <name>` from `user.technician_name` in a badge session, or from `swipe.technicianName` after a swipe.
- **Submit:** `axios.post('/api/v1/parts/usage', body, swipe ? { headers: { Authorization: `Bearer ${swipe.token}` } } : undefined)`.

- [ ] **Step 1: Write the failing tests.** Mock `../../contexts/AuthContext` (`useAuth`), `../../services/badgeApi` and `../../utils/axios` (default export with `get` / `post`). Use fake timers and `swipe`.
  - `'a shared tech session must swipe before recording'`
  - `'the swipe is used for that one checkout only'`: `post` gets `{ headers: { Authorization: 'Bearer badge-token' } }`, and no `loginWithBadge` exists on the mock or is called.
  - `'an unknown badge shows the reason and keeps the station logged in'`: `badgeApi.login` rejects with `{ response: { status: 403, data: { error: 'Badge not registered' } } }`. The text shows, and the `logout` mock isn't called.
  - `'a badge session records under the signed-in tech'`
  - `'admins check out as before'`
- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd frontend && npx jest src/components/__tests__/PartsUsageDialogBadge.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement the dialog changes.**
- [ ] **Step 4: Run the tests and typecheck.** Run the same test and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit.**

```bash
git add frontend/src/components/PartsUsageDialog.tsx frontend/src/components/__tests__/PartsUsageDialogBadge.test.tsx
git commit -m "feat(parts): Record Usage asks the shared tech login for a badge swipe"
```

---

### Task 10: Badge setup on the Technicians page

**Files:**
- Create: `frontend/src/components/badges/BadgeScanDialog.tsx`
- Create: `frontend/src/components/badges/OperatorBadgesSection.tsx`
- Modify: `frontend/src/components/TechnicianManagement.tsx`:
  - Fetch `badgeApi.list()` alongside technicians.
  - Add a **Badge** column to the Active table: the number in monospace plus `Update badge`, or `No badge` plus `Scan badge`. The Inactive table shows `—`.
  - The Add Technician dialog gets an optional badge field. After the technician POST, call `setTechnicianBadge`. If that fails, show `Technician added, but: <message>`.
  - Render `<OperatorBadgesSection>` under the tables.
- Test: `frontend/src/components/badges/__tests__/BadgeScanDialog.test.tsx`
- Test: `frontend/src/components/badges/__tests__/OperatorBadgesSection.test.tsx`
- Test: `frontend/src/components/__tests__/TechnicianManagementBadges.test.tsx`

**Interfaces:**
- Consumes: `badgeApi` and `BadgeRow` (Task 6), `useBadgeScanner` (Task 6).
- Produces:

```ts
interface BadgeScanDialogProps {
  open: boolean;
  title: string;                                  // e.g. "Update badge — J. Smith"
  initialBadgeId?: string | null;
  onSave: (badgeId: string) => Promise<void>;     // rejection: message shown, dialog stays open
  onRemove?: () => Promise<void>;                 // "Remove badge" button only when provided
  onClose: () => void;
}
interface OperatorBadgesSectionProps {
  badges: BadgeRow[];
  technicians: { technician_id: number; name: string; active: boolean }[];
  onChanged: () => void;                          // parent refetches
}
```

**Behavior (decided):**
- `BadgeScanDialog`:
  - The prompt `Swipe the new badge now…` sits above a text field, `Badge number`, that typing or a swipe fills. The scanner is enabled while the dialog is open.
  - Save is disabled while the field is empty.
  - Errors show through `badgeErrorMessage`, which covers the 409 holder message.
- `OperatorBadgesSection`:
  - Lists `role === 'operator'` rows, plus `role === 'technician' && technician_id === null` rows flagged `Not linked — link to a technician`. Those get a **Link** action: pick an active tech, then `setTechnicianBadge(techId, badge_id)`.
  - `Add operator badge` opens a dialog with a name and a badge number.
  - Each row has `Edit` (name only, `updateOperator(current, { person_name })`) and `Update badge` (`BadgeScanDialog` with `onRemove` set to `removeOperator`).

- [ ] **Step 1: Write the failing tests.**
  - Tests in `components/__tests__/` mock `../../services/badgeApi`, and `../../utils/axios` for the technicians fetch.
  - Tests in `components/badges/__tests__/` mock `../../../services/badgeApi`.
  - BadgeScanDialog:
    - `'a swipe fills the badge number'`
    - `'save sends the number and closes'`
    - `'a conflict shows who holds the badge and stays open'`
    - `'Remove badge appears only when allowed'`
  - TechnicianManagement:
    - `'shows each tech’s badge and a button to update it'`
    - `'updating a badge calls the API with the scanned number and refreshes'`
    - `'a tech without a badge gets Scan badge'`
  - OperatorBadgesSection:
    - `'lists operators and flags unlinked badges'`
    - `'linking an unlinked badge assigns it to the chosen tech'`
- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd frontend && npx jest src/components/badges src/components/__tests__/TechnicianManagementBadges.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement the two components and the page changes.**
- [ ] **Step 4: Run the tests and typecheck.** Run the same tests and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit.**

```bash
git add frontend/src/components/badges frontend/src/components/TechnicianManagement.tsx frontend/src/components/__tests__/TechnicianManagementBadges.test.tsx
git commit -m "feat(technicians): scan, update and remove badges; manage operator badges in IMMS"
```

---

### Task 11: MCS reads badges, IMMS writes them

**Files:**
- MCS backend:
  - `backend/src/routes/maintenanceCalls.js`: delete `POST /admin/badges` and `PUT /admin/badges/:badge_id`. Keep `GET`.
  - `backend/src/repositories/maintenanceCallsRepo.js`: delete `upsertBadge` and `updateBadge`, and their exports.
  - `backend/src/schemas/maintenanceCalls.js`: delete `createBadgeBody` and `updateBadgeBody`, and their exports.
  - Retire the `badges_add` permission from the API in `backend/src/middleware/requirePermission.js` (`VALID_KEYS` and the usage comment), `backend/src/repositories/permissionsRepo.js`, `backend/src/routes/permissions.js` and `backend/src/schemas/permissions.js`. **The DB column stays.** Dropping it needs an MCS migration and buys nothing.
  - Tests: in `requirePermission.test.js`, use `'readers_manage'` in place of `'badges_add'`. In `permissions.test.js`, drop `badges_add`. In `maintenanceCalls.test.js`, add `'badge writes are no longer served by MCS'`: `POST /admin/badges` and `PUT /admin/badges/B1` both return 404.
- MCS frontend:
  - Create `src/services/immsLinks.ts` with `immsTechniciansUrl()` and `src/services/immsLinks.test.ts`.
  - `src/services/maintenanceCallService.ts` and its test: delete `registerBadge` and `updateBadge`.
  - `src/components/BadgeAdmin.tsx` and its test: the Badges tab becomes a read-only table (Badge ID, Name, Role, Status) with an info `Alert`, "Badges are managed in IMMS → Technicians", linking to `immsTechniciansUrl()`. Remove Register Badge, the edit icons, the badge dialog and the badge HID capture. The Readers tab is unchanged.
  - `src/components/MaintenanceCalls.tsx`: the same read-only conversion for `BadgesTab`.
  - `src/components/admin/PermissionsPanel.tsx` and its test, and `src/services/permissionsService.ts`: drop `badges_add` from `PermKey`, the presets, the permission list and the type.
- Docs:
  - `maintenance_call_system/SCHEMA_CONTRACT.md`: move `badge_registrations` to the IMMS row, and add it under "Columns MCS reads from IMMS-owned tables" (`badge_id`, `person_name`, `role`, `technician_id`, `active`).
  - `CLAUDE.md`, MCS section: MCS owns `badge_readers`; IMMS owns `badge_registrations`.
  - `docs/IMMS_MCS_ARCHITECTURE.md`: badge ownership mentions.
  - `maintenance_call_system/README.md` endpoint table: GET only.
  - `maintenance_call_system/MCS_REQUIREMENTS.md`, lines 133–134.

**Interfaces:**
- Consumes: the IMMS `/technicians` page (Task 10).
- Produces: `immsTechniciansUrl(): string`, which is `new URL('/technicians', process.env.NEXT_PUBLIC_IMMS_LOGIN_URL || 'http://localhost:3000/login').toString()`.

- [ ] **Step 1: Write the failing tests.**
  - `immsLinks.test.ts`: with `vi.stubEnv('NEXT_PUBLIC_IMMS_LOGIN_URL', 'http://localhost:3100/login')`, the result is `'http://localhost:3100/technicians'`.
  - `BadgeAdmin.test.tsx`, `'the Badges tab is read-only and links to IMMS Technicians'`: there's no `Register Badge` button and no edit button, and the link `href` is `'http://localhost:3000/technicians'`. Drop `registerBadge` and `updateBadge` from the hoisted mocks.
  - The `maintenanceCalls.test.js` 404 test.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd maintenance_call_system/backend && npx vitest run src/routes/maintenanceCalls.test.js` and `cd maintenance_call_system/frontend && npx vitest run src/services/immsLinks.test.ts src/components/BadgeAdmin.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Make the backend, frontend and doc changes** listed under Files.
- [ ] **Step 4: Run the MCS suites and typecheck.**
  - Run `cd maintenance_call_system/backend && npx vitest run`, then `cd maintenance_call_system/frontend && npx vitest run && npx tsc --noEmit`. Expected: all PASS.
  - Run `git grep -n "registerBadge\|updateBadge\|upsertBadge\|badges_add" -- maintenance_call_system ':!*.sql'`. Expected: no matches.
- [ ] **Step 5: Commit.**

```bash
git add maintenance_call_system CLAUDE.md docs/IMMS_MCS_ARCHITECTURE.md
git commit -m "refactor(mcs): badges are managed in IMMS; MCS keeps a read-only view"
```

---

### Task 12: CAT verification and the operations guide

**Files:**
- Create: `docs/operations/BADGE_LOGIN.md`. Cover:
  - What the feature does and the four env vars.
  - Enrolling badges on the Technicians page, including updating a number for a temp or lost badge, and Remove badge.
  - Station setup: use the same reader model and output format as the machine readers, check the format by swiping a badge that's already registered, and log out the remembered shared session.
  - The Pi's 5-minute refresh and why it doesn't log techs out.
  - The refusal messages and what each one means. Add one troubleshooting line: a swipe that never fills the Badge number box means the badge number is shorter than `BADGE_MIN_LENGTH` (8).
  - Turning the feature on and off (`BADGE_LOGIN_ENABLED`, then `pm2 restart imms-api` in prod).
  - Rollback.

- [ ] **Step 1: Run every suite.**
  - `cd backend && npm run test:ci`
  - `cd frontend && npx jest src/hooks src/services src/utils src/contexts src/pages/__tests__ src/components/__tests__ src/components/badges && npx tsc --noEmit`
  - `cd maintenance_call_system/backend && npx vitest run`
  - `cd maintenance_call_system/frontend && npx vitest run && npx tsc --noEmit`
  - Expected: all PASS.
- [ ] **Step 2: Write `docs/operations/BADGE_LOGIN.md` and commit.** Commit message: `docs(ops): badge login enrollment, station setup and rollback`.
- [ ] **Step 3: Get CAT ready (needs the user).**
  - The dev stack (IMMS API :4100, MCS API :4101, IMMS UI :3100, MCS UI :3103, DB `fiservinventory_dev`) currently runs from the main folder on `feature/inventory-count-ui`. Ask the user to stop it.
  - Add `BADGE_LOGIN_ENABLED=true` and `BADGE_LOGIN_USERNAME=tech` to the worktree's `backend/.env`.
  - Start the stack with the worktree's `start-dev.bat`.
- [ ] **Step 4: Run the acceptance walk-through with the user.** Use a USB reader on the dev PC.
  - **Format check first.** At `http://localhost:3100/login`, swipe the badge already in the dev copy.
    - `This badge isn't set up for parts — see an admin` means the reader's format matches: the number was found.
    - `Badge not registered` means the format doesn't match. Stop and sort out the reader before going on.
  - Give 1–2 techs badges on `http://localhost:3100/technicians`.
  - Swipe at login: the name shows in the app bar. Check out a part, and Parts Usage History shows the tech under **By**.
  - Idle for 3 minutes: logged out. A reload doesn't log out an active tech.
  - A second badge switches tech. An unknown badge ends the session with `Badge not registered`.
  - Turning a badge off ends its session on reload and refuses login.
  - Update a tech's badge to another card: the new card works, and the old one is refused at the IMMS login and at an MCS station (`http://localhost:3103/station?reader=<key>`). Update it back, and the old number is reused.
  - Hand-typing a badge number at login does nothing. An operator badge at login shows `This badge isn't set up for parts — see an admin`.
  - On the shared `tech` password login, Record Usage asks for a swipe, and the station stays logged in after an unknown badge.
  - An operator badge set up in IMMS still opens a call at an MCS station, and a tech badge set up in IMMS still acknowledges it.
  - Logging parts on an MCS call still decrements stock, and its history row shows `Maintenance call MC-<id>`.
  - The MCS Badges tab is read-only and links to IMMS.
- [ ] **Step 5: Review and open the PR.** Run superpowers:requesting-code-review on the whole branch and fix what it finds. Then push and open the PR against `main` once the user says to.

---

## Production rollout (the user runs this, after merge)

1. Merge the PR, then run `powershell -File scripts\deploy.ps1`. This deploys both apps, and the IMMS runner applies `20261214_add_transaction_technician.sql`. **Do not** run `migrate:baseline`.
2. Leave `BADGE_LOGIN_ENABLED` unset (off) in `C:\imms\prod\backend\.env`. Techs keep working exactly as today.
3. Give every tech their badge on prod → Technicians. The July dev copy had one badge, unlinked; check prod's current list for "Not linked" badges and link them.
4. Set `BADGE_LOGIN_ENABLED=true` (and `BADGE_LOGIN_USERNAME=tech`), then run `pm2 restart imms-api`.
5. At the parts station: plug in the reader, log out the remembered shared session, then do one real swipe and checkout and confirm it under **By**.
6. Rollback: set `BADGE_LOGIN_ENABLED=false` and run `pm2 restart imms-api`. Password login and checkouts work as before, and the new columns are harmless. For a full rollback, follow `docs/deployment/PROD_OPERATIONS.md`.
