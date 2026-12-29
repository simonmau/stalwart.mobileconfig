import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { t } from '../core/i18n';
import { SetFailed, type Client } from '../core/jmap';
import { App } from './app';
import { Store } from './store';

const PERMISSIONS = ['sysAppPasswordCreate', 'authenticate', 'emailSend', 'emailReceive', 'imapFetch', 'davCalGet', 'davCardGet'];
const SETTINGS = {
  imap: { host: 'mail.test', port: 993 },
  smtp: { host: 'mail.test', port: 465 },
  caldav: { host: 'mail.test', port: 443 },
  carddav: { host: 'mail.test', port: 443 },
};

function fakeClient() {
  let next = 0;
  return {
    username: 'alice@mail.test',
    create: vi.fn(async (_description: string, _permissions: Record<string, true>) => ({ id: `n${++next}`, secret: `s${next}` })),
    destroy: vi.fn(async (_id: string) => {}),
  };
}

let fixture: ComponentFixture<App>;
const page = () => fixture.nativeElement as HTMLElement;
const text = () => page().textContent ?? '';

async function settle() {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }
}

function button(label: string, within: ParentNode = page()): HTMLButtonElement {
  const found = Array.from(within.querySelectorAll('button')).find((b) => b.textContent!.trim() === label);
  if (!found) throw new Error(`no button "${label}" in: ${text()}`);
  return found;
}

async function click(element: HTMLElement) {
  element.click();
  await settle();
}

async function signedIn(client = fakeClient(), permissions = PERMISSIONS) {
  fixture = TestBed.createComponent(App);
  const store = TestBed.inject(Store);
  vi.spyOn(store, 'start').mockImplementation(async () => {
    store.session.set({
      tokens: { accessToken: 'a', clientId: 'c', revocationEndpoint: '/auth/revoke' },
      client: client as unknown as Client,
      settings: SETTINGS,
      permissions,
      fullName: 'Alice Example',
    });
    store.guard.start();
    store.view.set('setup');
  });
  await settle();
  return { client, store };
}

beforeAll(() => {
  // jsdom has no layout.
  HTMLElement.prototype.scrollIntoView = () => {};
});

afterEach(() => {
  fixture?.destroy();
  TestBed.inject(Store).guard.stop();
  vi.unstubAllGlobals();
});

describe('signed out', () => {
  it('offers only the sign-in form', async () => {
    fixture = TestBed.createComponent(App);
    vi.spyOn(TestBed.inject(Store), 'start').mockImplementation(async () => TestBed.inject(Store).view.set('signin'));
    await settle();
    expect(page().querySelector('input[type=email]')).toBeTruthy();
    expect(page().querySelector('img')).toBeNull();
  });
});

describe('signed in', () => {
  it('offers the profile and a QR code for the phone', async () => {
    await signedIn();
    button(t.create);
    expect(page().querySelector('img')!.getAttribute('src')).toMatch(/^data:image\/png/);
    expect(page().querySelector('a')!.getAttribute('href')).toBe('/account/');
  });

  it('creates a password named after device and date, then offers the download', async () => {
    const { client } = await signedIn();
    const field = page().querySelector<HTMLInputElement>('input[type=text]')!;
    expect(field.value).toBe('');
    expect(field.placeholder).toMatch(/^iPhone \d{2}\.\d{2}\.\d{4}$/);
    await click(button(t.create));
    expect(client.create.mock.calls[0][0]).toBe(`Apple profile: ${field.placeholder}`);
    expect(Object.keys(client.create.mock.calls[0][1])).not.toContain('sysAppPasswordCreate');
    expect(text()).toContain(t.ready);
    button(t.download);
  });

  it('explains a full quota', async () => {
    const client = fakeClient();
    client.create.mockRejectedValue(new SetFailed('overQuota'));
    await signedIn(client);
    await click(button(t.create));
    expect(page().querySelector('[role=alert]')!.textContent).toContain(t.quota);
    expect(text()).not.toContain(t.ready);
  });

  it('hides the form from an account without the permission', async () => {
    await signedIn(fakeClient(), ['authenticate']);
    expect(text()).toContain(t.forbidden);
    expect(page().querySelector('form')).toBeNull();
  });

  it('leaves nothing of the session on screen after sign-out', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response()));
    await signedIn();
    await click(button(t.create));
    await click(button(t.signOut));
    expect(text()).not.toContain(t.ready);
    expect(text()).not.toContain('alice@mail.test');
    expect(page().querySelector('input[type=email]')).toBeTruthy();
  });
});
