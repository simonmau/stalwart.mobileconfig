import QRCode from 'qrcode';
import { basePath, completeSignIn, revoke, signIn, type Tokens } from './auth';
import { loadSettings } from './autoconfig';
import { deviceKind, download, forgetProfile, isIos, isOtherIosBrowser, registerWorker } from './download';
import { HttpError, SignedOut } from './errors';
import { lang, t } from './i18n';
import { Client, SetFailed, type AppPassword } from './jmap';
import { availableServices, buildProfile, principalUrl, type Service, type Settings } from './mobileconfig';
import { createForDevice, FlowError, PREFIX, revokeSeen } from './passwords';
import { permittedServices } from './permissions';
import { IdleGuard } from './session';

const app = document.querySelector<HTMLElement>('#app')!;

// Tokens stay in memory only.
interface Session {
  tokens: Tokens;
  client: Client;
  settings: Settings;
  permissions: string[];
}
let session: Session | null = null;
const guard = new IdleGuard(10 * 60_000, () => void signOut(t.expired));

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
  if (error instanceof SignedOut) return t.ended;
  if (error instanceof FlowError) return t[error.code];
  if (error instanceof SetFailed && error.type === 'overQuota') return t.quota;
  if (error instanceof SetFailed && error.type === 'forbidden') return t.forbidden;
  if (error instanceof HttpError && error.status === 429) return t.tooMany;
  const text = error instanceof Error ? error.message : String(error);
  const offline =
    (error instanceof TypeError && /fetch|network|load failed/i.test(text)) ||
    (error instanceof DOMException && error.name === 'TimeoutError');
  return offline ? t.offline : `${t.error}: ${text}`;
}

/** A heading that can take focus, so screen readers follow view changes. */
function heading(tag: 'h1' | 'h2', text: string): HTMLHeadingElement {
  const node = el(tag, {}, text);
  node.tabIndex = -1;
  return node;
}

function show(...nodes: Node[]) {
  const title = heading('h1', t.title);
  app.replaceChildren(title, ...nodes);
  title.focus();
}

function alertBox(text: string) {
  return el('p', { className: 'error', role: 'alert' }, text);
}

/** Runs an action and reports its failure right where the user clicked. */
async function guarded(control: HTMLButtonElement, work: () => Promise<void> | void) {
  control.disabled = true;
  app.querySelector('.error')?.remove();
  try {
    await work();
  } catch (error) {
    if (error instanceof SignedOut) return await signOut(t.ended);
    const box = alertBox(message(error));
    if (control.isConnected) control.after(box);
    else app.append(box);
    box.scrollIntoView({ block: 'nearest' });
  } finally {
    control.disabled = false;
  }
}

function button(label: string, onClick: () => Promise<void> | void, className = '') {
  const node = el('button', { type: 'button', className }, label);
  node.addEventListener('click', () => void guarded(node, onClick));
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
  const form = el('form', {}, el('label', {}, t.email, email), submit);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void guarded(submit, () => signIn(email.value.trim()));
  });
  const top = [
    ...(notice ? [alertBox(notice)] : []),
    el('p', {}, t.intro),
    ...(isIos() ? [el('p', { className: 'hint' }, t.safari)] : []),
    form,
    el('p', { className: 'hint' }, t.access),
  ];
  if (isIos()) return show(...top); // already on the phone: no QR code

  const qr = el('img', { alt: t.qrAlt, width: 220, height: 220 });
  const link = () => {
    const user = email.value.trim();
    return `${location.origin}${basePath()}${user && email.validity.valid ? `#user=${encodeURIComponent(user)}` : ''}`;
  };
  const drawQr = async () => {
    qr.src = await QRCode.toDataURL(link(), { margin: 2, width: 440 });
  };
  email.addEventListener('input', () => void drawQr());
  const copied = el('span', { role: 'status' });
  const copy = button(t.copy, async () => {
    await navigator.clipboard.writeText(link());
    copied.textContent = t.copied;
  }, 'secondary');
  show(...top, el('section', {}, el('h2', {}, t.qrTitle), el('p', {}, t.qrHint), qr, copy, copied));
  await drawQr();
}

async function signOut(notice?: string) {
  const current = session;
  if (!current) return;
  session = null;
  guard.stop();
  forgetProfile();
  const revoking = revoke(current.tokens);
  await showSignIn(notice); // nothing of the session stays on screen
  if (!(await revoking)) app.append(alertBox(t.revokeFailed));
}

function passwordEntry(client: Client, entry: AppPassword, name: string, changed: (revoked: boolean) => Promise<void>) {
  const date = entry.createdAt ? new Date(entry.createdAt).toLocaleDateString(lang) : '';
  const scope = entry.permissions?.['@type'] === 'Replace' ? t.limited : t.full;
  const revokeButton = button(t.revoke, async () => {
    if (!confirm(t.revokeConfirm.replace('{name}', name))) return;
    await changed(await revokeSeen(client, entry));
  }, 'secondary');
  revokeButton.setAttribute('aria-label', `${t.revoke}: ${name}`);
  return el('li', {}, el('span', {}, el('strong', {}, name), el('small', {}, `${date} · ${scope}`)), revokeButton);
}

/** Fills `section` with the account's app passwords: this app's first. */
async function renderPasswords(client: Client, section: HTMLElement, onRevoke: () => void, note?: string) {
  const entries = await client.list();
  const title = heading('h2', t.passwords);
  const changed = async (revoked: boolean) => {
    onRevoke();
    await renderPasswords(client, section, onRevoke, revoked ? undefined : t.gone);
    section.querySelector('h2')?.focus();
  };
  const own = entries.filter((e) => e.description.startsWith(PREFIX));
  const others = entries.filter((e) => !e.description.startsWith(PREFIX));
  section.replaceChildren(
    title,
    ...(note ? [el('p', { role: 'status' }, note)] : []),
    own.length
      ? el('ul', {}, ...own.map((e) => passwordEntry(client, e, e.description.slice(PREFIX.length), changed)))
      : el('p', {}, t.none),
    ...(others.length
      ? [el('details', {}, el('summary', {}, t.others),
          el('ul', {}, ...others.map((e) => passwordEntry(client, e, e.description || '—', changed))))]
      : []),
    el('p', { className: 'hint' }, t.removeNote),
  );
}

function instructions(): Node[] {
  const block = (title: string, steps: string[]) => [el('h2', {}, title), el('ol', {}, ...steps.map((s) => el('li', {}, s)))];
  const ios = block(t.iosTitle, t.iosSteps);
  const mac = block(t.macTitle, t.macSteps);
  const [first, second] = isIos() ? [ios, mac] : [mac, ios];
  return [...first, el('details', {}, el('summary', {}, second[0].textContent ?? ''), second[1])];
}

function manualSetup(username: string, password: string, services: Service[], settings: Settings) {
  const rows: [string, string][] = [[t.username, username], [t.password, password]];
  if (services.includes('mail')) {
    rows.push([t.incoming, `${settings.imap!.host}:${settings.imap!.port}`]);
    rows.push([t.outgoing, `${settings.smtp!.host}:${settings.smtp!.port}`]);
  }
  if (services.includes('calendar')) rows.push([t.calendarServer, principalUrl(settings.caldav!, username)]);
  if (services.includes('contacts')) rows.push([t.contactsServer, principalUrl(settings.carddav!, username)]);
  return el('details', {}, el('summary', {}, t.manual), el('p', { className: 'hint' }, t.manualHint),
    el('dl', {}, ...rows.flatMap(([term, value]) => [el('dt', {}, term), el('dd', {}, value)])));
}

async function showSetup({ client, settings, permissions }: Session) {
  const mayCreate = permissions.includes('sysAppPasswordCreate');
  const offered = availableServices(settings);
  const usable = permittedServices(permissions, offered);
  const boxes = usable.map((service) => ({ service, input: el('input', { type: 'checkbox', checked: true }) }));
  const kind = deviceKind();
  const device = el('input', { type: 'text', maxLength: 60, value: kind === 'other' ? '' : kind, placeholder: 'iPhone' });
  const fullName = el('input', { type: 'text', maxLength: 100, autocomplete: 'name' });
  const result = el('section', { hidden: true });
  const list = el('div');
  const leave = button(t.signOut, () => signOut(), 'secondary');
  const clearResult = () => {
    forgetProfile();
    result.hidden = true;
    result.replaceChildren();
  };

  const create = button(t.create, async () => {
    if (isOtherIosBrowser() && !confirm(t.safari)) return;
    clearResult();
    const services = boxes.filter((b) => b.input.checked).map((b) => b.service);
    const name = fullName.value.trim();
    leave.disabled = true;
    let profile;
    try {
      profile = await guard.run(async () => {
        try {
          return await createForDevice({
            client,
            device: device.value.trim() || 'Apple',
            services,
            permissions,
            confirmReplace: () => confirm(t.replace.replace('{name}', device.value.trim() || 'Apple')),
            overdue: () => guard.overdue(),
            build: (password) => buildProfile({
              username: client.username, password, services, settings, fullName: name, organization: location.hostname,
            }),
          });
        } finally {
          // Also after a failure: an old password may already be gone.
          if (session) await renderPasswords(client, list, clearResult).catch(() => {});
        }
      });
    } finally {
      leave.disabled = false;
    }
    if (!profile || !session) return;
    const { xml, secret, leftover } = profile;
    const filename = 'mail-setup.mobileconfig';
    const ready = heading('h2', t.ready);
    result.hidden = false;
    result.replaceChildren(
      ready,
      ...(leftover ? [alertBox(t.oldKept)] : []),
      button(t.download, () => download(xml, filename)),
      button(t.retry, () => download(xml, filename, true), 'secondary'),
      ...instructions(),
      el('p', { className: 'hint' }, `${t.secret} ${t.unsigned}`),
      manualSetup(client.username, secret, services, settings),
    );
    ready.focus();
  });

  show(
    el('p', {}, `${t.signedInAs} `, el('strong', {}, client.username), ' ', leave),
    ...(mayCreate && usable.length
      ? [
          el('fieldset', {}, el('legend', {}, t.choose),
            ...boxes.map((b) => el('label', { className: 'check' }, b.input, t[b.service]))),
          el('label', {}, t.device, device),
          ...(usable.includes('mail') ? [el('label', {}, t.fullName, fullName)] : []),
          create,
          result,
        ]
      : [alertBox(!mayCreate ? t.forbidden : offered.length ? t.noAccess : t.noSettings)]),
    list,
  );
  if (mayCreate) await renderPasswords(client, list, clearResult);
}

async function start() {
  document.documentElement.lang = lang;
  registerWorker();
  try {
    if (location.pathname === `${basePath()}oauth/callback`) show(el('p', { role: 'status' }, t.loading));
    const tokens = await completeSignIn();
    if (!tokens) return await showSignIn();
    let opened: Session;
    try {
      const client = await Client.connect(tokens.accessToken);
      const [settings, permissions] = await Promise.all([loadSettings(client.username), client.permissions()]);
      opened = { tokens, client, settings, permissions };
    } catch (error) {
      await revoke(tokens);
      throw error;
    }
    session = opened;
    guard.start();
    await showSetup(opened);
  } catch (error) {
    if (session && error instanceof SignedOut) await signOut(t.ended);
    else if (session) app.append(alertBox(message(error)));
    else await showSignIn(message(error));
  }
}

for (const event of ['pointerdown', 'keydown']) addEventListener(event, () => guard.touch());
document.addEventListener('visibilitychange', () => void guard.check());
addEventListener('pagehide', (event) => {
  // A page kept for "back" may return, so only a real unload ends the session.
  if (!event.persisted && session) void revoke(session.tokens);
});

void start();
