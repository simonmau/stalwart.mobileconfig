import type { Server, Settings } from './mobileconfig';

const HOST = /^[A-Za-z0-9._-]+$/;

function text(element: Element, tag: string): string {
  return element.getElementsByTagName(tag)[0]?.textContent?.trim() ?? '';
}

/** Only TLS-from-the-start entries are used; STARTTLS entries are skipped. */
function mailServer(doc: Document, tag: string, type: string): Server | undefined {
  for (const element of Array.from(doc.getElementsByTagName(tag))) {
    if (element.getAttribute('type') !== type || text(element, 'socketType') !== 'SSL') continue;
    const host = text(element, 'hostname');
    const port = Number(text(element, 'port'));
    if (HOST.test(host) && Number.isInteger(port) && port > 0 && port < 65536) return { host, port };
  }
  return undefined;
}

function davServer(doc: Document, tag: string): Server | undefined {
  const value = doc.getElementsByTagName(tag)[0];
  if (!value) return undefined;
  try {
    const url = new URL(text(value, 'serverURL'));
    if (url.protocol !== 'https:' || !HOST.test(url.hostname)) return undefined;
    return { host: url.hostname, port: Number(url.port || 443) };
  } catch {
    return undefined;
  }
}

export function parseAutoconfig(xml: string): Settings {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('invalid autoconfig response');
  return {
    imap: mailServer(doc, 'incomingServer', 'imap'),
    smtp: mailServer(doc, 'outgoingServer', 'smtp'),
    caldav: davServer(doc, 'calendar'),
    carddav: davServer(doc, 'addressBook'),
  };
}

export async function loadSettings(email: string): Promise<Settings> {
  const response = await fetch(`/mail/config-v1.1.xml?emailaddress=${encodeURIComponent(email)}`, { credentials: 'omit' });
  if (!response.ok) throw new Error(`autoconfig failed: ${response.status}`);
  return parseAutoconfig(await response.text());
}
