const TYPE = 'application/x-apple-aspen-config';

let registration: ServiceWorkerRegistration | undefined;

// The scope is the download URL alone: the page itself must stay uncontrolled,
// or the token revocation sent while it unloads gets lost.
export function registerWorker(): void {
  navigator.serviceWorker?.register('sw.js', { scope: './profile.mobileconfig' }).then((r) => (registration = r), () => {
    // Untrusted certificate or private mode: the blob download still works.
  });
}

export function forgetProfile(): void {
  registration?.active?.postMessage({ type: 'clear' });
}

function click(href: string, filename?: string) {
  const link = document.createElement('a');
  link.href = href;
  if (filename) link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
}

function viaBlob(xml: string, filename: string) {
  const url = URL.createObjectURL(new Blob([xml], { type: TYPE }));
  click(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function viaWorker(xml: string, filename: string): Promise<boolean> {
  const worker = registration?.active;
  if (!worker) return false;
  const channel = new MessageChannel();
  const ready = new Promise<boolean>((resolve) => {
    channel.port1.onmessage = () => resolve(true);
    setTimeout(() => resolve(false), 2000);
  });
  worker.postMessage({ type: 'profile', xml, filename }, [channel.port2]);
  if (!(await ready)) return false;
  click('profile.mobileconfig');
  return true;
}

export function deviceKind(): 'iPhone' | 'iPad' | 'Mac' | 'other' {
  const agent = navigator.userAgent;
  if (/iPhone|iPod/.test(agent)) return 'iPhone';
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return 'iPad';
  return /Macintosh/.test(agent) ? 'Mac' : 'other';
}

/** Browsers on iOS other than Safari may not install profiles. */
export function isOtherIosBrowser(): boolean {
  return isIos() && /CriOS|FxiOS|EdgiOS|OPiOS|GSA|FBAN|FBAV|Instagram|Line\//.test(navigator.userAgent);
}

export function isIos(): boolean {
  const kind = deviceKind();
  return kind === 'iPhone' || kind === 'iPad';
}

/** iOS gets the server-like response first; `alternative` switches to the other way. */
export async function download(xml: string, filename: string, alternative = false): Promise<void> {
  if (isIos() !== alternative && (await viaWorker(xml, filename))) return;
  viaBlob(xml, filename);
}
