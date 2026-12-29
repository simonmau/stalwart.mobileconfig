import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { t } from '../core/i18n';
import { SetFailed, type AppPassword, type Client } from '../core/jmap';
import { App } from './app';
import { Store } from './store';

const PERMISSIONS = ['sysAppPasswordCreate', 'authenticate', 'emailSend', 'emailReceive', 'imapFetch', 'davCalGet', 'davCardGet'];
const SETTINGS = {
  imap: { host: 'mail.test', port: 993 },
  smtp: { host: 'mail.test', port: 465 },
  caldav: { host: 'mail.test', port: 443 },
  carddav: { host: 'mail.test', port: 443 },
};

function fakeClient(entries: AppPassword[] = []) {
  let next = 0;
  const client = {
    username: 'alice@mail.test',
    entries,
    list: vi.fn(async () => [...client.entries]),
    create: vi.fn(async (description: string, _permissions: Record<string, true>) => {
      const id = `n${++next}`;
      client.entries.push({ id, description, createdAt: `2026-01-0${next}`, permissions: { '@type': 'Replace' } });
      return { id, secret: `app_secret_${next}` };
    }),
    destroy: vi.fn(async (id: string) => {
      client.entries = client.entries.filter((e) => e.id !== id);
    }),
  };
  return client;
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
    });
    store.guard.start();
    store.view.set('setup');
  });
  await settle();
  return { client, store };
}

beforeAll(() => {
  // jsdom has no layout and no modal dialogs.
  HTMLElement.prototype.scrollIntoView = () => {};
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});

afterEach(() => {
  fixture?.destroy();
  TestBed.inject(Store).guard.stop();
  vi.unstubAllGlobals();
});

describe('signed out', () => {
  it('offers the sign-in form with a QR code', async () => {
    fixture = TestBed.createComponent(App);
    vi.spyOn(TestBed.inject(Store), 'start').mockImplementation(async () => TestBed.inject(Store).view.set('signin'));
    await settle();
    expect(page().querySelector('input[type=email]')).toBeTruthy();
    expect(page().querySelector('img')!.getAttribute('src')).toMatch(/^data:image\/png/);
  });
});

describe('creating a profile', () => {
  it('creates a limited password and shows the download', async () => {
    const { client } = await signedIn();
    await click(button(t.create));
    expect(client.create).toHaveBeenCalledOnce();
    expect(Object.keys(client.create.mock.calls[0][1])).not.toContain('sysAppPasswordCreate');
    expect(text()).toContain(t.ready);
    expect(text()).toContain('app_secret_1');
    button(t.download);
  });

  it('names the password after device and date unless told otherwise', async () => {
    const { client } = await signedIn();
    const field = page().querySelector<HTMLInputElement>('input[type=text]')!;
    expect(field.value).toBe('');
    expect(field.placeholder).toMatch(/^iPhone \d{2}\.\d{2}\.\d{4}$/);
    await click(button(t.create));
    expect(client.create.mock.calls[0][0]).toBe(`Apple profile: ${field.placeholder}`);
  });

  it('keeps the earlier profile when replacing is cancelled', async () => {
    const { client } = await signedIn();
    await click(button(t.create));
    await click(button(t.create));
    expect(page().querySelector('dialog')).toBeTruthy();
    await click(button(t.cancel, page().querySelector('dialog')!));
    expect(client.create).toHaveBeenCalledOnce();
    expect(text()).toContain('app_secret_1');
  });

  it('replaces after confirmation', async () => {
    const { client } = await signedIn();
    await click(button(t.create));
    await click(button(t.create));
    await click(button(t.replaceAction, page().querySelector('dialog')!));
    expect(client.destroy).toHaveBeenCalledWith('n1');
    expect(text()).toContain('app_secret_2');
    expect(text()).not.toContain('app_secret_1');
  });

  it('asks for at least one service', async () => {
    const { client } = await signedIn();
    for (const box of Array.from(page().querySelectorAll<HTMLInputElement>('input[type=checkbox]'))) await click(box);
    await click(button(t.create));
    expect(text()).toContain(t.noServices);
    expect(client.create).not.toHaveBeenCalled();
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
});

describe('revoking and leaving', () => {
  it('revokes after confirmation and removes the shown profile', async () => {
    const { client } = await signedIn();
    await click(button(t.create));
    await click(button(t.revoke));
    await click(button(t.revoke, page().querySelector('dialog')!));
    expect(client.entries).toHaveLength(0);
    expect(text()).not.toContain('app_secret_1');
  });

  it('leaves nothing secret on screen after sign-out', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response()));
    await signedIn();
    await click(button(t.create));
    await click(button(t.signOut));
    expect(text()).not.toContain('app_secret_1');
    expect(text()).not.toContain('alice@mail.test');
    expect(page().querySelector('input[type=email]')).toBeTruthy();
  });

  it('closes an open question when the session ends', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response()));
    const { client, store } = await signedIn();
    await click(button(t.create));
    await click(button(t.create));
    await store.signOut(t.expired);
    await settle();
    expect(page().querySelector('dialog')).toBeNull();
    expect(client.create).toHaveBeenCalledOnce();
    expect(text()).toContain(t.expired);
  });
});

describe('an unanswered question', () => {
  it('ends the session like any other inactivity', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response()));
    const { client, store } = await signedIn();
    await click(button(t.create));
    vi.useFakeTimers();
    button(t.create).click();
    await vi.advanceTimersByTimeAsync(store.guard.idleMs + 1000);
    vi.useRealTimers();
    await settle();
    expect(store.session()).toBeNull();
    expect(client.create).toHaveBeenCalledOnce();
    expect(text()).not.toContain('app_secret_1');
  });
});
