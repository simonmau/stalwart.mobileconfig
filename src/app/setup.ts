import { Component, inject, OnDestroy, output, signal, viewChild } from '@angular/core';
import { deviceKind, forgetProfile, isOtherIosBrowser } from '../core/download';
import { SignedOut } from '../core/errors';
import { t } from '../core/i18n';
import { message } from '../core/messages';
import { availableServices, buildProfile, type Service } from '../core/mobileconfig';
import { createForDevice, suggestedName } from '../core/passwords';
import { permittedServices } from '../core/permissions';
import { PasswordList } from './password-list';
import { ProfileResult, type Profile } from './profile-result';
import { Store } from './store';
import { Alert, Dialog, Focus } from './ui';

const ICONS: Record<Service, string> = {
  mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
  calendar: 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4',
  contacts: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20c0-4 3-6 7-6s7 2 7 6',
};

@Component({
  selector: 'app-setup',
  imports: [Alert, Dialog, Focus, PasswordList, ProfileResult],
  template: `
    <div class="mb-4 flex items-center justify-between gap-3">
      <p class="min-w-0 text-sm break-words">{{ t.signedInAs }} <strong>{{ session.client.username }}</strong></p>
      <button type="button" class="shrink-0 btn-secondary text-sm" [disabled]="busy()" (click)="store.signOut()">{{ t.signOut }}</button>
    </div>

    @if (mayCreate && usable.length) {
      <form class="card space-y-5" (submit)="create($event, device.value)">
        <fieldset>
          <legend class="title" appFocus>{{ t.choose }}</legend>
          <div class="mt-3 grid gap-2 sm:grid-cols-3">
            @for (service of usable; track service) {
              <label class="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-300 p-3 has-checked:border-blue-600 has-checked:bg-blue-50 has-focus-visible:outline-2 has-focus-visible:outline-blue-600 sm:flex-col sm:text-center dark:border-slate-700 dark:has-checked:bg-blue-950">
                <svg viewBox="0 0 24 24" class="size-6 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                  <path [attr.d]="icons[service]" />
                </svg>
                <span class="grow font-medium">{{ t[service] }}</span>
                <input type="checkbox" class="size-5 accent-blue-600" [checked]="selected().includes(service)" (change)="toggle(service)" />
              </label>
            }
          </div>
        </fieldset>
        <label class="label">{{ t.device }}
          <input #device type="text" maxlength="60" class="field" [placeholder]="suggestion" />
        </label>
        @if (usable.includes('mail')) {
          <label class="label">{{ t.fullName }}
            <input type="text" maxlength="100" autocomplete="name" class="field" (input)="fullName = $any($event.target).value" />
          </label>
        }
        <button type="submit" class="btn-primary w-full" [disabled]="busy()">{{ t.create }}</button>
        @if (error()) { <app-alert>{{ error() }}</app-alert> }
      </form>
    } @else {
      <app-alert appFocus>{{ unavailable }}</app-alert>
    }

    @for (ready of profile() ? [profile()!] : []; track ready.secret) {
      <app-profile-result class="mt-4 block" [profile]="ready" />
    }

    @if (mayCreate) {
      <app-password-list class="mt-4 block" [client]="session.client" (revoked)="clear()" (expired)="store.signOut(t.ended)" />
    }

    @if (question(); as ask) {
      <app-dialog [title]="t.replaceTitle" [text]="ask.text" [action]="t.replaceAction" (answered)="ask.answer($event)" />
    }
  `,
})
export class Setup implements OnDestroy {
  readonly profileReady = output<boolean>();

  protected readonly store = inject(Store);
  protected readonly t = t;
  protected readonly icons = ICONS;
  // This component only exists while signed in.
  protected readonly session = this.store.session()!;
  protected readonly mayCreate = this.session.permissions.includes('sysAppPasswordCreate');
  private readonly offered = availableServices(this.session.settings);
  protected readonly usable = permittedServices(this.session.permissions, this.offered);
  protected readonly unavailable = !this.mayCreate ? t.forbidden : this.offered.length ? t.noAccess : t.noSettings;
  protected readonly suggestion = suggestedName(deviceKind(), new Date());

  protected readonly selected = signal<Service[]>(this.usable);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly profile = signal<Profile | null>(null);
  protected readonly question = signal<{ text: string; answer: (yes: boolean) => void } | null>(null);
  protected fullName = '';
  private readonly list = viewChild(PasswordList);

  ngOnDestroy(): void {
    this.question()?.answer(false);
    this.profileReady.emit(false);
  }

  protected toggle(service: Service): void {
    this.selected.update((all) => (all.includes(service) ? all.filter((s) => s !== service) : [...all, service]));
  }

  protected clear(): void {
    forgetProfile();
    this.error.set('');
    this.profile.set(null);
    this.profileReady.emit(false);
  }

  protected async create(event: Event, deviceName: string): Promise<void> {
    event.preventDefault();
    if (this.busy() || (isOtherIosBrowser() && !confirm(t.safari))) return;
    const { client, settings, permissions } = this.session;
    const device = deviceName.trim() || this.suggestion;
    const services = this.usable.filter((s) => this.selected().includes(s));
    const signedIn = () => this.store.session() === this.session;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.store.guard.run(async () => {
        const created = await createForDevice({
          client,
          device,
          services,
          permissions,
          confirmReplace: async () => {
            const yes = await this.ask(t.replace.replace('{name}', device));
            // The old password is about to go, and with it any profile still shown.
            if (yes) this.clear();
            return yes;
          },
          overdue: () => this.store.guard.overdue(),
          build: (password) =>
            buildProfile({ username: client.username, password, services, settings, fullName: this.fullName.trim(), organization: location.hostname }),
        });
        // Backing out leaves an earlier profile on screen untouched.
        if (!created || !signedIn()) return;
        this.profile.set({ ...created, username: client.username, services, settings });
        this.profileReady.emit(true);
      });
    } catch (error) {
      if (!signedIn()) return;
      if (error instanceof SignedOut) return void this.store.signOut(t.ended);
      // An old password may already be gone, so no earlier profile can be trusted.
      this.clear();
      this.error.set(message(error));
    } finally {
      this.busy.set(false);
      if (signedIn()) void this.list()?.reload();
    }
  }

  private ask(text: string): Promise<boolean> {
    return new Promise((resolve) => {
      // An unanswered question must not hold the session open.
      const unanswered = setTimeout(() => this.question()?.answer(false), this.store.guard.idleMs);
      this.question.set({
        text,
        answer: (yes) => {
          clearTimeout(unanswered);
          this.question.set(null);
          resolve(yes);
        },
      });
    });
  }
}
