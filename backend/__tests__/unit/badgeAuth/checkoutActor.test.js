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
test("a refused tech password session gets the caller's message when one is given", async () => {
  const err = await resolveCheckoutActor({}, bearer({ id: 9, role: 'tech' }),
    { ...opts, badgeRequiredMessage: 'Sign in with your badge to return parts' }).catch((e) => e);
  expect(err).toMatchObject({ status: 403, message: 'Sign in with your badge to return parts' });
});
