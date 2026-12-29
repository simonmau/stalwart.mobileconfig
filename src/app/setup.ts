import { Component, inject, OnDestroy, signal } from '@angular/core';
import QRCode from 'qrcode';
import { basePath } from '../core/auth';
import { deviceKind, forgetProfile, isIos } from '../core/download';
import { SignedOut } from '../core/errors';
import { t } from '../core/i18n';
import { message } from '../core/messages';
import { availableServices, buildProfile } from '../core/mobileconfig';
import { permittedServices } from '../core/permissions';
import { createProfile, suggestedName } from '../core/profile-password';
import { ProfileResult } from './profile-result';
import { Store } from './store';
import { Alert, Focus } from './ui';

@Component({
  selector: 'app-setup',
  imports: [Alert, Focus, ProfileResult],
  template: `
    <div class="mb-4 flex items-center justify-between gap-3">
      <p class="min-w-0 text-sm break-words">{{ t.signedInAs }} <strong>{{ session.client.username }}</strong></p>
      <button type="button" class="shrink-0 btn-secondary text-sm" [disabled]="busy()" (click)="store.signOut()">{{ t.signOut }}</button>
    </div>

    @if (mayCreate && services.length) {
      <form class="card space-y-4" (submit)="create($event, device.value)">
        <p class="outline-none" appFocus>{{ t.includes }}: <strong>{{ included }}</strong></p>
        <label class="label">{{ t.device }}
          <input #device type="text" maxlength="60" class="field" [placeholder]="suggestion" />
        </label>
        <button type="submit" class="btn-primary w-full" [disabled]="busy()">{{ t.create }}</button>
        @if (error()) { <app-alert>{{ error() }}</app-alert> }
      </form>
    } @else {
      <app-alert appFocus>{{ unavailable }}</app-alert>
    }

    <!-- a new card per profile, so focus and state start over -->
    @for (xml of profile() ? [profile()] : []; track xml) {
      <app-profile-result class="mt-4 block" [xml]="xml" />
    }

    @if (qr()) {
      <section class="mt-4 card flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
        <img [src]="qr()" [alt]="t.qrAlt" width="144" height="144" class="size-36 shrink-0 rounded-xl bg-white p-1" />
        <div>
          <h2 class="title">{{ t.qrTitle }}</h2>
          <p class="hint">{{ t.qrHint }}</p>
        </div>
      </section>
    }

    <p class="mt-4 text-center hint">
      {{ t.manage }} <a class="underline" href="/account/" target="_blank" rel="noopener">{{ t.account }}</a>
    </p>
  `,
})
export class Setup implements OnDestroy {
  protected readonly store = inject(Store);
  protected readonly t = t;
  // This component only exists while signed in.
  protected readonly session = this.store.session()!;
  protected readonly mayCreate = this.session.permissions.includes('sysAppPasswordCreate');
  private readonly offered = availableServices(this.session.settings);
  protected readonly services = permittedServices(this.session.permissions, this.offered);
  protected readonly included = this.services.map((s) => t[s]).join(', ');
  protected readonly unavailable = !this.mayCreate ? t.forbidden : this.offered.length ? t.noAccess : t.noSettings;
  protected readonly suggestion = suggestedName(deviceKind(), new Date());

  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly profile = signal('');
  protected readonly qr = signal('');

  constructor() {
    // Someone already on the phone needs no code to get there.
    if (!isIos()) {
      void QRCode.toDataURL(`${location.origin}${basePath()}`, { margin: 2, width: 440 }).then((url) => this.qr.set(url));
    }
  }

  ngOnDestroy(): void {
    forgetProfile();
  }

  protected async create(event: Event, deviceName: string): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    const { client, settings, permissions, fullName } = this.session;
    const services = this.services;
    this.busy.set(true);
    this.error.set('');
    try {
      const xml = await this.store.guard.hold(() =>
        createProfile(client, deviceName.trim() || this.suggestion, services, permissions, (password) =>
          buildProfile({ username: client.username, password, services, settings, fullName, organization: location.hostname }),
        ),
      );
      // The session may have ended while the server was answering.
      if (this.store.session() === this.session) this.profile.set(xml);
    } catch (error) {
      if (this.store.session() !== this.session) return;
      if (error instanceof SignedOut) return void this.store.signOut(t.ended);
      this.error.set(message(error));
    } finally {
      this.busy.set(false);
    }
  }
}
