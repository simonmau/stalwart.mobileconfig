export interface Server {
  host: string;
  port: number;
}

export interface Settings {
  imap?: Server;
  smtp?: Server;
  caldav?: Server;
  carddav?: Server;
}

export type Service = 'mail' | 'calendar' | 'contacts';

export interface ProfileInput {
  username: string;
  password: string;
  services: Service[];
  settings: Settings;
  organization?: string;
  /** Sender name; devices ask for one if the profile has none. */
  fullName?: string;
}

type Value = string | number | boolean | Value[] | { [key: string]: Value };

export function availableServices(settings: Settings): Service[] {
  const services: Service[] = [];
  if (settings.imap && settings.smtp) services.push('mail');
  if (settings.caldav) services.push('calendar');
  if (settings.carddav) services.push('contacts');
  return services;
}

/** Characters XML 1.0 cannot carry, even escaped. */
const FORBIDDEN = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;

export function escapeXml(text: string): string {
  return text
    .replace(FORBIDDEN, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function plist(value: Value): string {
  if (typeof value === 'string') return `<string>${escapeXml(value)}</string>`;
  if (typeof value === 'number') return `<integer>${Math.trunc(value)}</integer>`;
  if (typeof value === 'boolean') return value ? '<true/>' : '<false/>';
  if (Array.isArray(value)) return `<array>${value.map(plist).join('')}</array>`;
  const entries = Object.entries(value).map(([k, v]) => `<key>${escapeXml(k)}</key>${plist(v)}`);
  return `<dict>${entries.join('')}</dict>`;
}

async function digest(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Stable per account and service, so a reinstall updates instead of duplicating. */
async function identity(username: string, settings: Settings, name: string) {
  const host = settings.imap?.host ?? settings.caldav?.host ?? settings.carddav?.host ?? '';
  const account = `${username.toLowerCase()}\n${host.toLowerCase()}`;
  const h = await digest(`${account}\n${name}`);
  const variant = ((parseInt(h[16], 16) & 3) | 8).toString(16);
  return {
    PayloadIdentifier: `mobileconfig.stalwart.${(await digest(account)).slice(0, 16)}.${name}`,
    PayloadUUID: `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`.toUpperCase(),
    PayloadVersion: 1,
  };
}

/** Apple clients may need to be told where the account lives on the server. */
export function principalUrl({ host, port }: Server, username: string): string {
  const name = encodeURIComponent(username).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `https://${host}:${port}/dav/pal/${name}/`;
}

export async function buildProfile({ username, password, services, settings, organization, fullName }: ProfileInput): Promise<string> {
  const content: Value[] = [];
  const usable = availableServices(settings);
  const wanted = (service: Service) => services.includes(service) && usable.includes(service);

  if (wanted('mail')) {
    const imap = settings.imap!;
    const smtp = settings.smtp!;
    content.push({
      PayloadType: 'com.apple.mail.managed',
      PayloadDisplayName: `Mail (${username})`,
      ...(await identity(username, settings, 'mail')),
      EmailAccountType: 'EmailTypeIMAP',
      EmailAccountDescription: username,
      EmailAccountName: fullName || username,
      EmailAddress: username,
      IncomingMailServerHostName: imap.host,
      IncomingMailServerPortNumber: imap.port,
      IncomingMailServerUseSSL: true,
      IncomingMailServerAuthentication: 'EmailAuthPassword',
      IncomingMailServerUsername: username,
      IncomingPassword: password,
      OutgoingMailServerHostName: smtp.host,
      OutgoingMailServerPortNumber: smtp.port,
      OutgoingMailServerUseSSL: true,
      OutgoingMailServerAuthentication: 'EmailAuthPassword',
      OutgoingMailServerUsername: username,
      OutgoingPassword: password,
    });
  }
  if (wanted('calendar')) {
    content.push({
      PayloadType: 'com.apple.caldav.account',
      PayloadDisplayName: `Calendar (${username})`,
      ...(await identity(username, settings, 'calendar')),
      CalDAVAccountDescription: username,
      CalDAVHostName: settings.caldav!.host,
      CalDAVPort: settings.caldav!.port,
      CalDAVUseSSL: true,
      CalDAVUsername: username,
      CalDAVPrincipalURL: principalUrl(settings.caldav!, username),
      CalDAVPassword: password,
    });
  }
  if (wanted('contacts')) {
    content.push({
      PayloadType: 'com.apple.carddav.account',
      PayloadDisplayName: `Contacts (${username})`,
      ...(await identity(username, settings, 'contacts')),
      CardDAVAccountDescription: username,
      CardDAVHostName: settings.carddav!.host,
      CardDAVPort: settings.carddav!.port,
      CardDAVUseSSL: true,
      CardDAVUsername: username,
      CardDAVPrincipalURL: principalUrl(settings.carddav!, username),
      CardDAVPassword: password,
    });
  }
  if (content.length === 0) throw new Error('no service selected');

  const top: Value = {
    PayloadType: 'Configuration',
    PayloadDisplayName: `Mail setup (${username})`,
    PayloadDescription: `Account settings for ${username}`,
    ...(organization ? { PayloadOrganization: organization } : {}),
    ...(await identity(username, settings, 'profile')),
    PayloadContent: content,
  };
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    `<plist version="1.0">${plist(top)}</plist>`,
    '',
  ].join('\n');
}
