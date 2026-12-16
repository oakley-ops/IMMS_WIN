// Links from MCS into IMMS. Badges are registered and managed in IMMS.
// The IMMS origin comes from the same env var that drives the login redirect.
export function immsTechniciansUrl(): string {
  return new URL(
    '/technicians',
    process.env.NEXT_PUBLIC_IMMS_LOGIN_URL || 'http://localhost:3000/login'
  ).toString();
}
