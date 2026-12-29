import { Component, inject, signal } from '@angular/core';
import QRCode from 'qrcode';
import { basePath, signIn } from '../core/auth';
import { isIos } from '../core/download';
import { t } from '../core/i18n';
import { message } from '../core/messages';
import { Store } from './store';
import { Alert, Focus } from './ui';

/** The address from a QR link, read from the fragment so it never reaches logs. */
function linkedUser(): string {
  const user = new URLSearchParams(location.hash.slice(1)).get('user') ?? '';
  if (location.hash) history.replaceState(null, '', location.pathname);
  return /^[^\s@/?#]+@[^\s@/?#]+$/.test(user) && user.length <= 254 ? user : '';
}

@Component({
  selector: 'app-sign-in',
  imports: [Alert, Focus],
  template: `
    @if (store.notice()) { <app-alert class="mb-4">{{ store.notice() }}</app-alert> }

    <section class="card">
      <p class="outline-none" appFocus>{{ t.intro }}</p>
      @if (ios) { <p class="mt-3 hint">{{ t.safari }}</p> }
      <form class="mt-5 space-y-4" (submit)="submit($event, email)">
        <label class="label">{{ t.email }}
          <input #email type="email" required autocomplete="username" class="field" [value]="user()" (input)="edit(email)" />
        </label>
        <button type="submit" class="btn-primary w-full" [disabled]="busy()">{{ t.signIn }}</button>
        @if (error()) { <app-alert>{{ error() }}</app-alert> }
      </form>
      <p class="mt-4 hint">{{ t.access }}</p>
    </section>

    @if (!ios) {
      <section class="mt-4 card flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
        <img [src]="qr()" [alt]="t.qrAlt" width="144" height="144" class="size-36 shrink-0 rounded-xl bg-white p-1" />
        <div>
          <h2 class="title">{{ t.qrTitle }}</h2>
          <p class="hint">{{ t.qrHint }}</p>
          <button type="button" class="mt-3 btn-secondary" (click)="copy()">{{ t.copy }}</button>
          <span role="status" class="ml-2 text-sm">{{ copied() ? t.copied : '' }}</span>
        </div>
      </section>
    }
  `,
})
export class SignIn {
  protected readonly store = inject(Store);
  protected readonly t = t;
  protected readonly ios = isIos();
  protected readonly user = signal(linkedUser());
  protected readonly qr = signal('');
  protected readonly copied = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private link = `${location.origin}${basePath()}`;

  constructor() {
    void this.draw(this.user());
  }

  protected edit(input: HTMLInputElement): void {
    this.copied.set(false);
    void this.draw(input.validity.valid ? input.value.trim() : '');
  }

  protected async submit(event: Event, input: HTMLInputElement): Promise<void> {
    event.preventDefault();
    this.busy.set(true);
    this.error.set('');
    try {
      await signIn(input.value.trim());
    } catch (error) {
      this.error.set(message(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.link);
      this.copied.set(true);
    } catch (error) {
      this.error.set(message(error));
    }
  }

  private async draw(user: string): Promise<void> {
    this.link = `${location.origin}${basePath()}${user ? `#user=${encodeURIComponent(user)}` : ''}`;
    this.qr.set(await QRCode.toDataURL(this.link, { margin: 2, width: 440 }));
  }
}
