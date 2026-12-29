import type { Service } from './mobileconfig';

const RULES: Record<Service, RegExp> = {
  mail: /^(emailSend|emailReceive|imap[A-Z].*)$/,
  calendar: /^(davCal[A-Z].*|calendarSchedulingSend|calendarSchedulingReceive)$/,
  contacts: /^davCard[A-Z].*$/,
};
const ALWAYS = /^(authenticate|authenticateWithAlias)$/;
const DAV_SHARED = /^(davPrincipal[A-Z].*|davSyncCollection|davExpandProperty)$/;

/** Services the account is actually allowed to use. */
export function permittedServices(account: string[], services: Service[]): Service[] {
  return services.filter((s) => account.some((p) => RULES[s].test(p)));
}

/**
 * The permissions an app password gets: an allow-list, restricted to what the
 * account itself holds (the server rejects anything more).
 */
export function appPasswordPermissions(account: string[], services: Service[]): Record<string, true> {
  const dav = services.includes('calendar') || services.includes('contacts');
  const allowed = account.filter(
    (p) => ALWAYS.test(p) || (dav && DAV_SHARED.test(p)) || services.some((s) => RULES[s].test(p)),
  );
  return Object.fromEntries(allowed.map((p) => [p, true as const]));
}
