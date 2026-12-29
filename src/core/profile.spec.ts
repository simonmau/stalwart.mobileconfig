import { describe, expect, it } from 'vitest';
import { parseAutoconfig } from './autoconfig';
import { sameOrigin } from './auth';
import { availableServices, buildProfile, type Settings } from './mobileconfig';
import { appPasswordPermissions, permittedServices } from './permissions';

const server = (tag: string, type: string, port: number, socket: string) =>
  `<${tag} type="${type}"><hostname>mail.example.test</hostname><port>${port}</port><socketType>${socket}</socketType></${tag}>`;
const autoconfig = `<?xml version="1.0"?><clientConfig><emailProvider>
${server('incomingServer', 'imap', 143, 'STARTTLS')}${server('incomingServer', 'imap', 993, 'SSL')}
${server('outgoingServer', 'smtp', 465, 'SSL')}</emailProvider>
<calendar type="caldav"><serverURL>https://mail.example.test/dav/cal</serverURL></calendar>
<addressBook type="carddav"><serverURL>https://mail.example.test/dav/card</serverURL></addressBook></clientConfig>`;

const settings: Settings = parseAutoconfig(autoconfig);
const input = { username: 'a&b@example.test', password: 'p<w>"\u0001', settings };

function parse(xml: string) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  const values = (key: string) =>
    Array.from(doc.getElementsByTagName('key'))
      .filter((k) => k.textContent === key)
      .map((k) => k.nextElementSibling!.textContent);
  return { values };
}

describe('autoconfig', () => {
  it('takes the TLS entries', () => {
    expect(settings.imap).toEqual({ host: 'mail.example.test', port: 993 });
    expect(settings.caldav).toEqual({ host: 'mail.example.test', port: 443 });
    expect(availableServices(settings)).toEqual(['mail', 'calendar', 'contacts']);
  });

  it('offers nothing over plain HTTP or STARTTLS only', () => {
    const weak = parseAutoconfig(
      `<c>${server('incomingServer', 'imap', 143, 'STARTTLS')}<calendar><serverURL>http://x.test/</serverURL></calendar></c>`,
    );
    expect(availableServices(weak)).toEqual([]);
  });
});

describe('profile', () => {
  it('escapes values and drops characters XML cannot carry', async () => {
    const { values } = parse(await buildProfile({ ...input, services: ['mail'] }));
    expect(values('IncomingPassword')).toEqual(['p<w>"']);
    expect(values('EmailAddress')).toEqual(['a&b@example.test']);
  });

  it('contains only the selected services', async () => {
    const { values } = parse(await buildProfile({ ...input, services: ['contacts'] }));
    expect(values('PayloadType')).toContain('com.apple.carddav.account');
    expect(values('PayloadType')).not.toContain('com.apple.mail.managed');
  });

  it('keeps identifiers stable per account and distinct between accounts', async () => {
    const ids = async (username: string) =>
      parse(await buildProfile({ ...input, username, services: ['mail'] })).values('PayloadUUID');
    expect(await ids('a@example.test')).toEqual(await ids('a@example.test'));
    expect(await ids('a@example.test')).not.toEqual(await ids('b@example.test'));
  });
});

describe('app password permissions', () => {
  const account = ['authenticate', 'emailSend', 'emailReceive', 'imapFetch', 'davCalGet', 'davCardGet',
    'davSyncCollection', 'calendarSchedulingSend', 'davFileGet', 'sysAppPasswordCreate', 'sysApiKeyCreate', 'jmapEmailGet', 'impersonate'];

  it('allows only what the selected services need', () => {
    expect(Object.keys(appPasswordPermissions(account, ['mail']))).toEqual(
      ['authenticate', 'emailSend', 'emailReceive', 'imapFetch']);
    expect(Object.keys(appPasswordPermissions(account, ['calendar']))).toEqual(
      ['authenticate', 'davCalGet', 'davSyncCollection', 'calendarSchedulingSend']);
    expect(permittedServices(['imapFetch'], ['mail', 'calendar'])).toEqual(['mail']);
  });
});

describe('endpoints', () => {
  it('refuses another origin', () => {
    expect(sameOrigin('/auth/token', 'https://a.test')).toBe('https://a.test/auth/token');
    expect(() => sameOrigin('https://b.test/token', 'https://a.test')).toThrow();
    expect(() => sameOrigin(undefined, 'https://a.test')).toThrow();
  });
});

describe('ports, hosts and principal', () => {
  it('uses the page port for DAV on the same host, since autoconfig omits it', () => {
    expect(parseAutoconfig(autoconfig, { hostname: 'mail.example.test', port: '8443' }).caldav?.port).toBe(8443);
    expect(parseAutoconfig(autoconfig, { hostname: 'other.test', port: '8443' }).caldav?.port).toBe(443);
  });

  it('points calendar and contacts at the account principal', async () => {
    const { values } = parse(await buildProfile({ ...input, username: 'a@example.test', services: ['calendar'] }));
    expect(values('CalDAVPrincipalURL')).toEqual(['https://mail.example.test:443/dav/pal/a%40example.test/']);
  });
});

describe('sender name', () => {
  const name = async (fullName?: string) =>
    parse(await buildProfile({ ...input, username: 'a@example.test', services: ['mail'], fullName })).values('EmailAccountName');

  it('is always set, so the device does not ask while installing', async () => {
    expect(await name('Alice & Co')).toEqual(['Alice & Co']);
    expect(await name('')).toEqual(['a@example.test']);
  });
});
