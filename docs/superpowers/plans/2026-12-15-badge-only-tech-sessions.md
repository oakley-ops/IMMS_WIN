# Badge-only Tech Sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No part leaves stock without a person's name on it:
- While badge login is on, tech accounts can't open password sessions.
- Tech returns need a badge.
- The untracked ways to change a quantity are closed.

**Architecture:** The rules live on the server:
- the IMMS auth routes;
- the checkout-actor resolver;
- the parts and transactions routes.

The UI mirrors them: a new permission makes Quantity read-only for techs, and Import shows only to admins. The badge-login rules depend on `getBadgeConfig().enabled`. The quantity and admin-only rules are always on.

**Tech Stack:**
- Backend: Express 4, pg, jsonwebtoken and bcrypt, tested with Jest and supertest.
- Frontend: React 18, TypeScript and MUI v5, tested with Jest and Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-15-badge-only-tech-sessions-design.md`. It builds on `docs/superpowers/specs/2026-12-14-badge-login-parts-checkout-design.md`. Task 6 implements `docs/superpowers/specs/2026-12-15-badge-session-header-name-design.md`, which the user approved after the other tasks were planned.

## Global Constraints

- **Badge switch:** badge login is on only when `BADGE_LOGIN_ENABLED === 'true'`. Read it per request with `getBadgeConfig().enabled` (`backend/src/services/badgeAuth/badgeAuthService.js`). With it off, sign-in, verify and returns behave exactly as today.
- **Tech account:** any user whose role is `'tech'`. Dev has `tech`, `tech_test` and `techuser`.
- **Exact copy:**
  - Sign-in refusal: `403 { message: 'Techs sign in with their badge', code: 'badge_required' }`.
  - Verify refusal: `401 { message: 'Techs sign in with their badge' }`.
  - Return refusal: `403 { error: 'Sign in with your badge to return parts' }`.
  - UI hint: `Use Check Out or Return Parts`.
- **Wrong password:** still gets the unchanged `401 { message: 'Invalid credentials' }`. The tech check runs only after the password is verified.
- **Always on, whether badge login is on or off:**
  - A tech's `PUT /api/v1/parts/:id` keeps the stored quantity.
  - `POST /api/v1/parts/bulk` and `POST /api/v1/transactions` need an admin sign-in: `authenticateToken` plus `roleAuthorization`, admin only. That's the same as `ROLES.MODIFY_PARTS` in `parts.js`.
- **Leave unchanged:**
  - MCS's sign-in-free `POST /api/v1/parts/usage` call;
  - the checkout dialog's one-off swipe for a shared session;
  - the existing checkout wording, "Swipe your badge to check out parts".
- **New permission `CAN_EDIT_PART_QUANTITY`:** admin true, purchasing true, tech false, unknown roles false.
- **Repo rules:**
  - No company name or branding in code, copy or commits.
  - Stage explicit paths only.
  - Never stage `.claude/settings.local.json` or any `tsconfig.tsbuildinfo`.
  - No bare `git stash`.
  - Every commit message ends with:
    ```
    Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
    Claude-Session: https://claude.ai/code/session_01NDjATx6rK36NSANLSjfmeP
    ```
- **Tests:**
  - Backend, one file: `cd backend && npx jest <path>`.
  - Backend suite: `cd backend && npm run test:ci`.
  - Frontend, one file:
    ```bash
    cd frontend && npx jest --runTestsByPath <path> --testMatch '**/src/**/__tests__/**/*.{js,jsx,ts,tsx}' '**/src/**/*.{spec,test}.{js,jsx,ts,tsx}'
    ```
  - Frontend suite, then `npx tsc --noEmit`:
    ```bash
    cd frontend && npx jest --testMatch '**/src/**/__tests__/**/*.{js,jsx,ts,tsx}' '**/src/**/*.{spec,test}.{js,jsx,ts,tsx}' --testPathPattern 'src/(hooks|services|utils|contexts|pages/__tests__|components/__tests__|components/badges)'
    ```
  - One frontend failure predates this work and is expected: `PartsList Component › handles search functionality`.

## Review Focus

1. **Badge sessions pass `/verify`.** A badge session must never hit the new `/verify` refusal; it applies only to sessions that aren't badge sessions. Pinned in Task 1.
2. **Other roles still sign in.** Admin and purchasing password sign-ins keep working while badge login is on. Pinned in Task 1.
3. **Stale forms.** A tech saving Edit Part from a stale form, after someone checked that part out, must not overwrite the current quantity. The UPDATE keeps the stored value for techs. Pinned in Task 3.
4. **Badge sessions are techs.** A badge session's token has role `'tech'`, so it gets the same quantity rule. Pinned in Task 3.
5. **Admin import still works.** The admin's Import keeps working with the sign-in the app already sends. Pinned in Task 4.
6. **Long names on narrow screens.** A long tech name on a phone-width screen is cut short with "…" and never covers the log-out button. jsdom has no layout, so Task 6 pins the structure and this is checked by eye on CAT.

---

### Task 1: Tech accounts can't open password sessions while badge login is on

**Files:**
- Modify: `backend/src/services/badgeAuth/badgeAuthService.js` (`BADGE_MESSAGES`)
- Modify: `backend/src/routes/auth.js` (`POST /login`, `GET /verify`)
- Create: `backend/__tests__/unit/routes/authTechPassword.test.js`
- Modify: `docs/operations/BADGE_LOGIN.md` (the sections "Messages and what they mean", "Before turning it on" and "Turning it on and off")

**Interfaces:**
- Consumes: `getBadgeConfig()`, `isBadgeClaims(claims)`, `signBadgeToken(identity, { secret, ttl })` and `BADGE_MESSAGES` from `badgeAuthService.js`.
- Produces: `BADGE_MESSAGES.badge_required === 'Techs sign in with their badge'`.

- [ ] **Step 1: Write the failing tests.** Use a new file, so the 5-per-window login limiter starts fresh, and keep it to five `POST /login` requests or fewer. Copy the harness from `backend/__tests__/unit/routes/authBadge.test.js`:
  - mock `../../../db` as `{ executeWithRetry: jest.fn(), pool: { query: jest.fn() } }`;
  - partly mock `badgeAuthService`, so only `checkBadgeStillValid` is a `jest.fn()`;
  - mount `src/routes/auth` on `/api/v1/auth`;
  - save and restore `process.env` around each test.

```js
const HASH = bcrypt.hashSync('right-pw', 4);
// /login reads the user with the query that selects password_hash; login_attempts and last_login get no rows
const signInAs = (role) => executeWithRetry.mockImplementation(async (sql) =>
  (/password_hash/.test(sql) ? { rows: [{ user_id: 4, username: 'u', password_hash: HASH, role }] } : { rows: [] }));
const verifyAs = (role) => executeWithRetry.mockResolvedValue({ rows: [{ user_id: 4, username: 'u', role }] });
const passwordToken = (role) => jwt.sign({ id: 4, username: 'u', role }, 'test');
const login = (password) => request(app).post('/api/v1/auth/login').send({ username: 'u', password });
const verify = (token) => request(app).get('/api/v1/auth/verify').set('Authorization', `Bearer ${token}`);

test('POST /login refuses a tech account with the right password while badge login is on', async () => {
  process.env.BADGE_LOGIN_ENABLED = 'true';
  signInAs('tech');
  const res = await login('right-pw');
  expect(res.status).toBe(403);
  expect(res.body).toEqual({ message: 'Techs sign in with their badge', code: 'badge_required' });
  expect(executeWithRetry.mock.calls.some(([sql]) => /last_login/.test(sql))).toBe(false);
});

test('POST /login answers a wrong tech password with the usual Invalid credentials', async () => {
  process.env.BADGE_LOGIN_ENABLED = 'true';
  signInAs('tech');
  const res = await login('wrong-pw');
  expect(res.status).toBe(401);
  expect(res.body).toEqual({ message: 'Invalid credentials' });
});

test('POST /login lets a tech account in with its password while badge login is off', async () => {
  delete process.env.BADGE_LOGIN_ENABLED;
  signInAs('tech');
  const res = await login('right-pw');
  expect(res.status).toBe(200);
  expect(jwt.verify(res.body.token, 'test')).toMatchObject({ id: 4, role: 'tech' });
});

test('POST /login lets an admin in with a password while badge login is on', async () => {
  process.env.BADGE_LOGIN_ENABLED = 'true';
  signInAs('admin');
  const res = await login('right-pw');
  expect(res.status).toBe(200);
  expect(jwt.verify(res.body.token, 'test')).toMatchObject({ role: 'admin' });
});

test('GET /verify signs out a tech password session while badge login is on', async () => {
  process.env.BADGE_LOGIN_ENABLED = 'true';
  verifyAs('tech');
  const res = await verify(passwordToken('tech'));
  expect(res.status).toBe(401);
  expect(res.body).toEqual({ message: 'Techs sign in with their badge' });
});

test('GET /verify keeps a tech password session while badge login is off', async () => {
  delete process.env.BADGE_LOGIN_ENABLED;
  verifyAs('tech');
  const res = await verify(passwordToken('tech'));
  expect(res.status).toBe(200);
  expect(res.body.user).toMatchObject({ user_id: 4, role: 'tech' });
});

test('GET /verify keeps an admin password session while badge login is on', async () => {
  process.env.BADGE_LOGIN_ENABLED = 'true';
  verifyAs('admin');
  const res = await verify(passwordToken('admin'));
  expect(res.status).toBe(200);
  expect(res.body.user).toMatchObject({ role: 'admin' });
});

test('GET /verify keeps a live badge session while badge login is on', async () => {
  process.env.BADGE_LOGIN_ENABLED = 'true';
  svc.checkBadgeStillValid.mockResolvedValue(true);
  verifyAs('tech');
  const token = svc.signBadgeToken(
    { user: { id: 4, username: 'tech', role: 'tech' }, technician: { technician_id: 7, name: 'J. Smith' }, badge_id: 'B-1' },
    { secret: 'test', ttl: '1h' }
  );
  const res = await verify(token);
  expect(res.status).toBe(200);
  expect(res.body.user).toMatchObject({ auth: 'badge', technician_id: 7 });
});
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd backend && npx jest __tests__/unit/routes/authTechPassword.test.js`. Expected: the two refusal tests FAIL with 200, and the other six pass.
- [ ] **Step 3: Implement the rules.**
  - `BADGE_MESSAGES` gets `badge_required: 'Techs sign in with their badge'`.
  - `POST /login`: after the password check succeeds, and before anything is signed or recorded, check for `user.role === 'tech' && getBadgeConfig().enabled`. When true, respond `403 { message: BADGE_MESSAGES.badge_required, code: 'badge_required' }`, with no token and no `last_login` update.
  - `GET /verify`: on the path for tokens that aren't badge sessions, after the user row loads, check for `row.role === 'tech' && getBadgeConfig().enabled`. When true, respond `401 { message: BADGE_MESSAGES.badge_required }`.
- [ ] **Step 4: Run the tests and confirm they pass.** Run:
  ```bash
  npx jest __tests__/unit/routes/authTechPassword.test.js __tests__/unit/routes/authBadge.test.js __tests__/unit/routes/authBadgeRateLimit.test.js __tests__/unit/badgeAuth
  ```
  All should PASS.
- [ ] **Step 5: Update the guide.** Edit `docs/operations/BADGE_LOGIN.md`, in plain sentences that match the file's style:
  - **"Messages and what they mean":** add a row for **Techs sign in with their badge**. It means a tech account used the username & password form while badge login is on; swipe the badge instead.
  - **"Before turning it on":**
    - Every tech who takes parts needs a linked badge.
    - Every computer techs sign in on needs a reader, in IMMS and in MCS, because MCS signs in through the IMMS login page.
    - Turning badge login on stops password sign-in for every tech account.
  - **"Turning it on and off":**
    - At turn-on, a computer already signed in with a tech password is signed out at its next page load.
    - MCS sessions signed in with a tech password before turn-on keep working until they expire, because MCS doesn't re-check sessions with IMMS.
    - Turning badge login off brings tech passwords back. That's the fallback if the readers fail.
- [ ] **Step 6: Commit.** Stage `backend/src/services/badgeAuth/badgeAuthService.js`, `backend/src/routes/auth.js`, `backend/__tests__/unit/routes/authTechPassword.test.js` and `docs/operations/BADGE_LOGIN.md`. Message: `feat(auth): tech accounts sign in with a badge while badge login is on`.

### Task 2: Tech returns need a badge while badge login is on

**Files:**
- Modify: `backend/src/services/badgeAuth/checkoutActor.js`
- Modify: `backend/src/routes/partMovements.js` (`resolveActor`, `POST /return`)
- Test: `backend/__tests__/unit/badgeAuth/checkoutActor.test.js` and `backend/__tests__/unit/routes/partMovements.test.js`

**Interfaces:**
- Produces: `resolveCheckoutActor(db, authorizationHeader, { secret, requireBadgeForTech, badgeRequiredMessage })`. `badgeRequiredMessage` is optional and defaults to `'Swipe your badge to check out parts'`, so the checkout wording is unchanged.

- [ ] **Step 1: Write the failing tests.**

```js
// checkoutActor.test.js
test("a refused tech password session gets the caller's message when one is given", async () => {
  const err = await resolveCheckoutActor({}, bearer({ id: 9, role: 'tech' }),
    { ...opts, badgeRequiredMessage: 'Sign in with your badge to return parts' }).catch((e) => e);
  expect(err).toMatchObject({ status: 403, message: 'Sign in with your badge to return parts' });
});

// partMovements.test.js, inside describe('POST /return')
test('requires a badge for tech returns only when BADGE_LOGIN_ENABLED is true', async () => {
  const auth = `Bearer ${techToken()}`;
  process.env.BADGE_LOGIN_ENABLED = 'true';
  await request(app).post('/api/v1/parts/return').set('Authorization', auth).send({ part_id: 3, quantity: 2 });
  expect(resolveCheckoutActor.mock.calls[0][2]).toMatchObject({
    requireBadgeForTech: true, badgeRequiredMessage: 'Sign in with your badge to return parts',
  });
  delete process.env.BADGE_LOGIN_ENABLED;
  await request(app).post('/api/v1/parts/return').set('Authorization', auth).send({ part_id: 3, quantity: 2 });
  expect(resolveCheckoutActor.mock.calls[1][2]).toMatchObject({ requireBadgeForTech: false });
});
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd backend && npx jest __tests__/unit/badgeAuth/checkoutActor.test.js __tests__/unit/routes/partMovements.test.js`. Expected: both new tests FAIL.
- [ ] **Step 3: Implement the rule.**
  - In `resolveCheckoutActor`, the tech 403 uses `badgeRequiredMessage`, which defaults to the current checkout text.
  - In `partMovements.js`, `resolveActor(req, requireBadgeForTech, badgeRequiredMessage)` passes the message through.
  - `POST /return` calls `resolveActor(req, getBadgeConfig().enabled, 'Sign in with your badge to return parts')`.
  - `POST /usage` is unchanged.
- [ ] **Step 4: Run the tests and confirm they pass.** Run the two files, then `npm run test:ci`. All should PASS.
- [ ] **Step 5: Commit.** Stage the four files above. Message: `feat(parts): tech returns need a badge while badge login is on`.

### Task 3: Edit Part keeps the stored quantity for techs

**Files:**
- Modify: `backend/src/routes/parts.js` (`PUT /:id`, the `UPDATE parts SET` near line 615)
- Create: `backend/__tests__/unit/routes/partsWriteGuards.test.js`

**Interfaces:**
- Produces: the test file Task 4 extends. It holds the app mounting `src/routes/parts.js` at `/api/v1/parts`, the `tokenFor(role, extra)` helper and the db mocks.

- [ ] **Step 1: Write the failing tests.** Harness:
  - set `process.env.JWT_SECRET = 'test'`;
  - mock `../../../db` as `{ executeWithRetry: jest.fn(), pool: { query: jest.fn(), connect: jest.fn() } }`;
  - mock `../../../src/services/search/searchIndexer` as `{ indexPartById: jest.fn(() => Promise.resolve()), removePart: jest.fn(() => Promise.resolve()) }`;
  - mock any other module `parts.js` requires only if it fails to load, or touches the DB or the network, when required.

```js
const tokenFor = (role, extra = {}) => jwt.sign({ id: 4, username: 'u', role, ...extra }, 'test');
const edit = { name: 'Seal', quantity: 999, minimum_quantity: 1 };
const updateCall = () => executeWithRetry.mock.calls.find(([sql]) => /UPDATE parts SET/.test(sql));
// in beforeEach:
executeWithRetry.mockImplementation(async (sql) =>
  (/UPDATE parts SET/.test(sql) ? { rows: [{ part_id: 3, quantity: 10 }] } : { rows: [] }));

test.each([
  ['a tech password session', () => tokenFor('tech')],
  ['a badge session', () => tokenFor('tech', { auth: 'badge', technician_id: 7, badge_id: 'B-1' })],
])('%s editing a part keeps the stored quantity', async (_label, token) => {
  const res = await request(app).put('/api/v1/parts/3').set('Authorization', `Bearer ${token()}`).send(edit);
  expect(res.status).toBe(200);
  const [sql, params] = updateCall();
  expect(sql.replace(/\s+/g, ' ')).toContain('quantity = CASE WHEN $13 THEN quantity ELSE $4 END');
  expect(params[12]).toBe(true);
});

test.each([['admin'], ['purchasing']])('%s editing a part sets the quantity sent', async (role) => {
  const res = await request(app).put('/api/v1/parts/3').set('Authorization', `Bearer ${tokenFor(role)}`).send(edit);
  expect(res.status).toBe(200);
  const [, params] = updateCall();
  expect(params[3]).toBe(999);
  expect(params[12]).toBe(false);
});
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `cd backend && npx jest __tests__/unit/routes/partsWriteGuards.test.js`. Expected: FAIL, because there's no `CASE` and only 12 parameters.
- [ ] **Step 3: Implement the rule.**
  - The UPDATE's quantity assignment becomes `quantity = CASE WHEN $13 THEN quantity ELSE $4 END`.
  - `updateValues` gains a 13th value: `req.user?.role === 'tech'`.
  - Add a one-line comment: techs change stock only through Check Out and Return Parts, and doing it inside the UPDATE also stops a stale form from undoing a checkout.
- [ ] **Step 4: Run the tests and confirm they pass.** Run the file, then `npm run test:ci`. All should PASS.
- [ ] **Step 5: Commit.** Stage the two files. Message: `fix(parts): a tech's part edit keeps the stored quantity`.

### Task 4: Import and the transactions API need an admin sign-in

**Files:**
- Modify: `backend/src/routes/parts.js` (`POST /bulk`)
- Modify: `backend/src/routes/transactions.js` (`POST /`)
- Test: `backend/__tests__/unit/routes/partsWriteGuards.test.js`, from Task 3
- Create: `backend/__tests__/unit/routes/transactionsWriteGuard.test.js`

- [ ] **Step 1: Write the failing tests.** For the transactions harness, mock `../../../db` as `{ pool: { query: jest.fn() } }` and mount `src/routes/transactions` at `/api/v1/transactions`. Define the same `tokenFor` helper there.

```js
// partsWriteGuards.test.js
describe('POST /bulk (Import)', () => {
  test('refuses a request with no sign-in', async () => {
    const res = await request(app).post('/api/v1/parts/bulk').send([{ name: 'Seal', quantity: 0 }]);
    expect(res.status).toBe(401);
    expect(pool.connect).not.toHaveBeenCalled();
  });
  test('refuses a tech', async () => {
    const res = await request(app).post('/api/v1/parts/bulk')
      .set('Authorization', `Bearer ${tokenFor('tech')}`).send([{ name: 'Seal', quantity: 0 }]);
    expect(res.status).toBe(403);
    expect(pool.connect).not.toHaveBeenCalled();
  });
  test('lets an admin through to the import', async () => {
    const res = await request(app).post('/api/v1/parts/bulk').set('Authorization', `Bearer ${tokenFor('admin')}`).send({});
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Request body must be an array of parts' });
  });
});

// transactionsWriteGuard.test.js
const usage = { part_id: 3, machine_id: null, quantity: 1, transaction_type: 'usage' };
test('POST /transactions refuses a request with no sign-in and changes nothing', async () => {
  const res = await request(app).post('/api/v1/transactions').send(usage);
  expect(res.status).toBe(401);
  expect(pool.query).not.toHaveBeenCalled();
});
test('POST /transactions refuses a tech and changes nothing', async () => {
  const res = await request(app).post('/api/v1/transactions').set('Authorization', `Bearer ${tokenFor('tech')}`).send(usage);
  expect(res.status).toBe(403);
  expect(pool.query).not.toHaveBeenCalled();
});
test('POST /transactions lets an admin record a transaction', async () => {
  pool.query.mockImplementation(async (sql) => (/UPDATE parts/.test(sql) ? { rows: [{ quantity: 5 }] }
    : /INSERT INTO transactions/.test(sql) ? { rows: [{ transaction_id: 1 }] } : { rows: [] }));
  const res = await request(app).post('/api/v1/transactions').set('Authorization', `Bearer ${tokenFor('admin')}`).send(usage);
  expect(res.status).toBe(201);
});
```

- [ ] **Step 2: Run the tests and confirm they fail.** Expected: the no-sign-in and tech tests FAIL, because those requests get through.
- [ ] **Step 3: Implement the guards.**
  - `POST /bulk` gets `authenticateToken, roleAuthorization(ROLES.MODIFY_PARTS)`, the same as `POST /import`.
  - `transactions.js` requires `{ authenticateToken }` from `'../../middleware/auth'` and `roleAuthorization` from `'../middleware/roleMiddleware'`.
  - `router.post('/', authenticateToken, roleAuthorization(['admin']), …)`.
  - The GET routes stay unchanged.
- [ ] **Step 4: Run the tests and confirm they pass.** Run both files, then `npm run test:ci`. All should PASS.
- [ ] **Step 5: Commit.** Stage the four files. Message: `fix(parts): Import and the transactions API need an admin sign-in`.

### Task 5: The UI matches: Quantity is read-only for techs, and Import is for admins

**Files:**
- Modify: `frontend/src/utils/permissions.ts` (`PermissionSet`, `PERMISSIONS`, and the unknown-role fallback in `getPermissionsForRole`)
- Modify: `frontend/src/components/PartsList.tsx` (the Add/Edit dialog's "Quantity *" field near line 1600, and the Import button near line 1276)
- Modify: `frontend/src/components/EditPartForm.tsx` (the Quantity field near line 273)
- Create: `frontend/src/components/__tests__/EditPartFormQuantity.test.tsx`
- Create: `frontend/src/components/__tests__/PartsListRoleControls.test.tsx`
- Modify: `docs/operations/BADGE_LOGIN.md` (a short new section)

**Interfaces:**
- Consumes: `useAuth().hasPermission(permission: string): boolean`.
- Produces: the permission `CAN_EDIT_PART_QUANTITY`.

- [ ] **Step 1: Write the failing tests.**
  - Mock `../../contexts/AuthContext` the way `PartsUsageDialogBadge.test.tsx` does. Its `hasPermission` delegates to the real table: `(p: string) => realHasPermission(role, p)`, using `hasPermission` from `../../utils/permissions`. That way the tests exercise the real role mapping.
  - Mock `../../utils/axios` (default export with `get`, `put` and `post`) so it serves the part, machines, suppliers and locations each screen loads.
  - **EditPartForm:** render inside `MemoryRouter initialEntries={['/parts/3/edit']}` with `<Route path="/parts/:id/edit">`, and mock `react-redux`'s `useDispatch`.
  - **PartsList:** open Edit Part on the first row with that row's edit button.

```tsx
// EditPartFormQuantity.test.tsx
test('a tech sees the quantity as read-only, with where to change it', async () => {
  renderAs('tech');
  const qty = await screen.findByRole('spinbutton', { name: /^Quantity/ });
  expect(qty).toBeDisabled();
  expect(screen.getByText('Use Check Out or Return Parts')).toBeInTheDocument();
});
test('an admin can still change the quantity', async () => {
  renderAs('admin');
  expect(await screen.findByRole('spinbutton', { name: /^Quantity/ })).toBeEnabled();
  expect(screen.queryByText('Use Check Out or Return Parts')).not.toBeInTheDocument();
});

// PartsListRoleControls.test.tsx
test('a tech does not see Import', async () => {
  renderAs('tech');
  await screen.findByText('Resistor');
  expect(screen.queryByRole('button', { name: /^Import$/ })).not.toBeInTheDocument();
});
test('an admin sees Import', async () => {
  renderAs('admin');
  await screen.findByText('Resistor');
  expect(screen.getByRole('button', { name: /^Import$/ })).toBeInTheDocument();
});
test('a tech editing a part sees the quantity as read-only', async () => {
  renderAs('tech');
  await openEditOnFirstRow();
  expect(await screen.findByRole('spinbutton', { name: /^Quantity/ })).toBeDisabled();
  expect(screen.getByText('Use Check Out or Return Parts')).toBeInTheDocument();
});
test('an admin editing a part can change the quantity', async () => {
  renderAs('admin');
  await openEditOnFirstRow();
  expect(await screen.findByRole('spinbutton', { name: /^Quantity/ })).toBeEnabled();
});
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run each file with the frontend one-file command. Expected: the tech tests FAIL.
- [ ] **Step 3: Implement the UI.**
  - **`permissions.ts`:** add `CAN_EDIT_PART_QUANTITY: boolean` to `PermissionSet`. Set it true for ADMIN, false for TECH and true for PURCHASING, and false in the unknown-role fallback.
  - **`PartsList.tsx`:**
    - Add `const canEditQuantity = hasPermission('CAN_EDIT_PART_QUANTITY');`.
    - The dialog's Quantity field gets `disabled={isEditing && !canEditQuantity}`, plus `helperText` "Use Check Out or Return Parts" under the same condition.
    - The Import button renders only when `hasPermission('CAN_ADD_PARTS')`.
  - **`EditPartForm.tsx`:**
    - Add `const { hasPermission } = useAuth();`.
    - Add `const quantityLocked = Boolean(id) && !hasPermission('CAN_EDIT_PART_QUANTITY');`.
    - The Quantity field gets `disabled={quantityLocked}` and the same `helperText` when locked.
- [ ] **Step 4: Run the tests and confirm they pass.** Run both files, then the frontend suite and `npx tsc --noEmit`. The only failure should be the known `PartsList Component › handles search functionality`.
- [ ] **Step 5: Update the guide.** In `docs/operations/BADGE_LOGIN.md`, add a section "## Parts rules that are always on" just before "## Before turning it on":
  - Techs can't change a part's quantity in Edit Part. The field is read-only for them, and the server keeps the stored quantity.
  - A tech changes stock through Check Out and Return Parts, which record who.
  - Import, and the transactions API that no screen uses, need an admin sign-in.
  - These rules apply whether badge login is on or off.
- [ ] **Step 6: Commit.** Stage the five code and test files and `docs/operations/BADGE_LOGIN.md`. Message: `feat(parts): quantity is read-only for techs and Import is for admins`.

### Task 6: The tech's name across the header

Implements `docs/superpowers/specs/2026-12-15-badge-session-header-name-design.md`. It shares no files with Tasks 4 and 5.

**Files:**
- Modify: `frontend/src/components/Navigation.tsx` (the top bar, near lines 177-220)
- Test: `frontend/src/components/__tests__/Navigation.test.tsx`

**Interfaces:**
- Consumes: `useAuth().user`. A badge session has `auth: 'badge'` and `technician_name`. The component already has `isMobile = useMediaQuery(theme.breakpoints.down('md'))`.

- [ ] **Step 1: Write the failing tests.** Add them to `Navigation.test.tsx`, reusing its `mockUseAuth`, `adminAuthContext` and `renderNav`:

```tsx
const badgeAuthContext = (technician_name = 'Jane Smith') => ({
  ...adminAuthContext,
  user: { id: 4, username: 'tech', role: 'tech', auth: 'badge', technician_id: 7, technician_name, badge_id: 'B-1' },
  userRole: 'tech',
  loginWithBadge: jest.fn(),
  endBadgeSession: jest.fn(),
});

// jsdom has no matchMedia. MUI's useMediaQuery reads it, so answering every query with a match simulates a narrow screen.
const asNarrowScreen = () => {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: true, media: query, onchange: null,
    addListener: jest.fn(), removeListener: jest.fn(),
    addEventListener: jest.fn(), removeEventListener: jest.fn(), dispatchEvent: jest.fn(),
  }));
};

describe('top bar during a badge session', () => {
  const realMatchMedia = window.matchMedia;
  afterEach(() => { window.matchMedia = realMatchMedia; });

  test('shows the tech name on its own, after "Checking out as"', () => {
    mockUseAuth.mockReturnValue(badgeAuthContext());
    renderNav();
    expect(screen.getByText('Checking out as')).toBeInTheDocument();
    expect(screen.getByText('Jane Smith')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not you? Log out' })).toBeInTheDocument();
  });

  test('keeps the name and the log-out button on a narrow screen', () => {
    asNarrowScreen();
    mockUseAuth.mockReturnValue(badgeAuthContext());
    renderNav();
    expect(screen.getByText('Jane Smith')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not you? Log out' })).toBeInTheDocument();
  });

  test('shows the next tech name once a swipe switches the session', () => {
    mockUseAuth.mockReturnValue(badgeAuthContext('Jane Smith'));
    const { rerender } = renderNav();
    mockUseAuth.mockReturnValue(badgeAuthContext('Ben Ortiz'));
    rerender(<BrowserRouter><Navigation><div>content</div></Navigation></BrowserRouter>);
    expect(screen.getByText('Ben Ortiz')).toBeInTheDocument();
    expect(screen.queryByText('Jane Smith')).not.toBeInTheDocument();
  });
});

test('an admin top bar has no "Checking out as" and keeps Sign Out', () => {
  renderNav();
  expect(screen.queryByText('Checking out as')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Sign Out' })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run the tests and confirm they fail.** Use the frontend one-file command. Expected: the three badge-session tests FAIL, because today the name is part of a single "Checking out as Jane Smith" text. The admin test passes.
- [ ] **Step 3: Build the header.**
  - Only badge sessions change. Admin, purchasing and tech password sessions render exactly as today.
  - **Layout:** in a badge session the bar has three groups.
    - Left: the menu button on narrow screens, the orange IMMS icon, and the "IMMS" word, which is hidden on narrow screens.
    - Centre: the name.
    - Right: the demo controls and log-out.
    - Give the left and right groups equal flex (`flex: '1 1 0'`) and the centre `minWidth: 0`. The name is then truly centred, and a long name truncates with an ellipsis (`noWrap`) instead of overlapping a button. Don't centre it with absolute positioning.
  - **Centre content:**
    - an orange badge icon from `@mui/icons-material`, imported under a name that doesn't clash with MUI's `Badge` component;
    - "Checking out as", small and grey;
    - the name, `user.technician_name`, bold and white at about 1.25rem.
    - The label and the name are separate elements.
  - **Log-out:** on narrow screens (`isMobile`) it is an `IconButton` with `aria-label="Not you? Log out"`, inside a `Tooltip` with the same text. On wider screens it stays the current text button.
  - **Height:** the bar keeps its 56px height.
- [ ] **Step 4: Run the tests and confirm they pass.** Run the file, then the frontend suite and `npx tsc --noEmit`. The only failure should be the known `PartsList Component › handles search functionality`.
- [ ] **Step 5: Commit.** Stage the two files. Message: `feat(nav): the signed-in tech's name sits across the header`.
