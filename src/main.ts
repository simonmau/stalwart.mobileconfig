import QRCode from 'qrcode';
import { basePath, completeSignIn, revoke, signIn, type Tokens } from './auth';
import { loadSettings } from './autoconfig';
import { download, forgetProfile, isIos, registerWorker } from './download';
import { lang, t } from './i18n';
import { Client, SetFailed, SignedOut, type AppPassword } from './jmap';
import { availableServices, buildProfile, type Service, type Settings } from './mobileconfig';
import { appPasswordPermissions, permittedServices } from './permissions';

const PREFIX = 'Apple profile: ';
const IDLE_MS = 10 * 60_000;
const app = document.querySelector<HTMLElement>('#app')!;

// Tokens stay in memory only.
let session: { tokens: Tokens; client: Client; settings: Settings; permissions: string[] } | null = null;
let idle: number | undefined;
let deadline = 0;
// Signing out while a password is being created would leave it behind.
let busy = false;

/** A message that needs no "something went wrong" in front of it. */
class Notice extends Error {}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function message(error: unknown): string {
  if (error instanceof SetFailed) {
    if (error.type === 'overQuota') return t.quota;
    if (error.type === 'forbidden') return t.forbidden;
  }
  if (error instanceof Notice) return error.message;
  return `${t.error}: ${error instanceof Error ? error.message : String(error)}`;
}

function show(...nodes: Node[]) {
  app.replaceChildren(el('h1', {}, t.title), ...nodes);
}

function alertBox(text: string) {
  return el('p', { className: 'error', role: 'alert' }, text);
}

async function guarded(button: HTMLButtonElement, work: () => Promise<void>) {
  button.disabled = true;
  app.querySelector('.error')?.remove();
  try {
    await work();
  } catch (error) {
    if (error instanceof SignedOut) await signOut(t.ended);
    else app.append(alertBox(message(error)));
  } finally {
    button.disabled = false;
  }
}

function button(label: string, onClick: () => Promise<void> | void, className = '') {
  const node = el('button', { type: 'button', className }, label);
  node.addEventListener('click', () => void guarded(node, async () => onClick()));
  return node;
}

/** The address from a QR link, read from the fragment so it never reaches logs. */
function linkedUser(): string {
  const user = new URLSearchParams(location.hash.slice(1)).get('user') ?? '';
  if (location.hash) history.replaceState(null, '', location.pathname);
  return /^[^\s@/?#]+@[^\s@/?#]+$/.test(user) && user.length <= 254 ? user : '';
}

async function showSignIn(notice?: string) {
  const email = el('input', { type: 'email', required: true, autocomplete: 'username', value: linkedUser() });
  const submit = el('button', { type: 'submit' }, t.signIn);
  const qr = el('img', { alt: '', width: 220, height: 220 });
  const link = () => {
    const user = email.value.trim();
    return `${location.origin}${basePath()}${user && email.validity.valid ? `#user=${encodeURIComponent(user)}` : ''}`;
  };
  const drawQr = async () => {
    qr.src = await QRCode.toDataURL(link(), { margin: 2, width: 440 });
  };
  const form = el('form', {}, el('label', {}, t.email, email), submit);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void guarded(submit, () => signIn(email.value.trim()));
  });
  email.addEventListener('input', () => void drawQr());

  const copy = button(t.copy, async () => {
    await navigator.clipboard.writeText(link());
    copy.textContent = t.copied;
  }, 'secondary');

  show(
    ...(notice ? [alertBox(notice)] : []),
    el('p', {}, t.intro),
    form,
    el('p', { className: 'hint' }, t.access),
    el('section', {}, el('h2', {}, t.qrTitle), el('p', {}, t.qrHint), qr, copy, el('p', { className: 'hint' }, t.safari)),
  );
  await drawQr();
}

async function signOut(notice?: string) {
  const current = session;
  if (!current) return;
  session = null;
  clearTimeout(idle);
  forgetProfile();
  const revoked = await revoke(current.tokens);
  await showSignIn(revoked ? notice : t.revokeFailed);
}

/** Time based, so a sleeping laptop cannot wake up into a live session. */
function expired(): boolean {
  if (!session || busy || Date.now() < deadline) return false;
  void signOut(t.expired);
  return true;
}

function extend() {
  clearTimeout(idle);
  if (!session) return;
  deadline = Date.now() + IDLE_MS;
  idle = window.setTimeout(expired, IDLE_MS);
}

/** User activity keeps a session alive, but cannot revive an expired one. */
function touch() {
  if (!expired()) extend();
}

async function passwordList(client: Client): Promise<HTMLElement> {
  const section = el('section', {}, el('h2', {}, t.passwords));
  const refresh = async () => section.replaceWith(await passwordList(client));
  const entries: AppPassword[] = await client.list();
  if (!entries.length) section.append(el('p', {}, t.none));
  const list = el('ul');
  for (const entry of entries) {
    const date = entry.createdAt ? new Date(entry.createdAt).toLocaleDateString(lang) : '';
    const scope = entry.permissions?.['@type'] === 'Replace' ? t.limited : t.full;
    list.append(
      el('li', {},
        el('span', {}, el('strong', {}, entry.description || '—'), el('small', {}, `${date} · ${scope}`)),
        button(t.revoke, async () => {
          if (!confirm(t.revokeConfirm)) return;
          await client.destroy(entry.id);
          await refresh();
        }, 'secondary'),
      ),
    );
  }
  section.append(list, el('p', { className: 'hint' }, t.removeNote));
  return section;
}

async function createProfile(device: string, services: Service[]) {
  const { client, settings, permissions } = session!;
  if (!services.length) throw new Notice(t.noServices);
  const description = PREFIX + device;
  const previous = (await client.list()).filter((p) => p.description === description);
  if (previous.length && !confirm(t.replace)) return null;

  const granted = appPasswordPermissions(permissions, services);
  let created;
  try {
    created = await client.create(description, granted);
  } catch (error) {
    if (!(error instanceof SetFailed && error.type === 'overQuota' && previous.length)) throw error;
    await client.destroy(previous.shift()!.id);
    created = await client.create(description, granted).catch(() => {
      throw new Notice(t.replacedLost);
    });
  }
  let xml: string;
  try {
    xml = await buildProfile({ username: client.username, password: created.secret, services, settings });
  } catch (error) {
    await client.destroy(created.id);
    throw error;
  }
  // The new password works from here on; a failed cleanup must not take it away.
  let leftover = false;
  for (const old of previous) {
    await client.destroy(old.id).catch((error) => {
      if (!(error instanceof SetFailed && error.type === 'notFound')) leftover = true;
    });
  }
  return { xml, leftover };
}

async function showSetup() {
  const { client, settings, permissions } = session!;
  const mayCreate = permissions.includes('sysAppPasswordCreate');
  const available = permittedServices(permissions, availableServices(settings));
  const boxes = available.map((service) => ({ service, input: el('input', { type: 'checkbox', checked: true }) }));
  const device = el('input', { type: 'text', maxLength: 60, value: isIos() ? 'iPhone' : 'Mac' });
  const result = el('section', { hidden: true });

  const create = button(t.create, async () => {
    const services = boxes.filter((b) => b.input.checked).map((b) => b.service);
    let profile;
    busy = true;
    leave.disabled = true;
    try {
      profile = await createProfile(device.value.trim() || 'device', services);
    } finally {
      busy = false;
      leave.disabled = false;
      extend();
    }
    if (!profile) return;
    const { xml, leftover } = profile;
    const filename = 'mail-setup.mobileconfig';
    result.hidden = false;
    result.replaceChildren(
      el('h2', {}, t.ready),
      ...(leftover ? [alertBox(t.oldKept)] : []),
      button(t.download, () => download(xml, filename)),
      button(t.retry, () => download(xml, filename, true), 'secondary'),
      el('p', {}, t.iosSteps),
      el('p', {}, t.macSteps),
      el('p', { className: 'hint' }, `${t.secret} ${t.unsigned}`),
    );
    app.querySelector('[data-list]')?.replaceChildren(await passwordList(client));
  });

  const leave = button(t.signOut, () => signOut(), 'secondary');
  const list = el('div');
  list.dataset.list = '';
  show(
    el('p', { className: 'account' }, `${t.signedInAs} `, el('strong', {}, client.username), ' ',
      leave),
    ...(mayCreate && available.length
      ? [
          el('fieldset', {}, el('legend', {}, t.choose),
            ...boxes.map((b) => el('label', { className: 'check' }, b.input, t[b.service]))),
          el('label', {}, t.device, device),
          create,
          result,
        ]
      : [alertBox(mayCreate ? t.noSettings : t.forbidden)]),
    list,
  );
  if (mayCreate) list.append(await passwordList(client));
}

async function start() {
  document.documentElement.lang = lang;
  registerWorker();
  try {
    const tokens = await completeSignIn();
    if (!tokens) return showSignIn();
    try {
      const client = await Client.connect(tokens.accessToken);
      const [settings, permissions] = await Promise.all([loadSettings(client.username), client.permissions()]);
      session = { tokens, client, settings, permissions };
      extend();
    } catch (error) {
      await revoke(tokens);
      throw error;
    }
    await showSetup();
  } catch (error) {
    if (session) app.append(alertBox(message(error)));
    else await showSignIn(message(error));
  }
}

for (const event of ['pointerdown', 'keydown']) addEventListener(event, touch);
document.addEventListener('visibilitychange', () => void expired());
addEventListener('pagehide', (event) => {
  // A page kept for "back" may return, so only a real unload ends the session.
  if (!event.persisted && session) void revoke(session.tokens);
});

void start();
