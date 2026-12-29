import { Component, computed, input, signal } from '@angular/core';
import { download, isIos } from '../core/download';
import { t } from '../core/i18n';
import { principalUrl, type Service, type Settings } from '../core/mobileconfig';
import { Focus } from './ui';

export interface Profile {
  xml: string;
  secret: string;
  leftover: boolean;
  username: string;
  services: Service[];
  settings: Settings;
}

@Component({
  selector: 'app-profile-result',
  imports: [Focus],
  template: `
    <section class="card border-emerald-300 dark:border-emerald-800">
      <h2 class="title flex items-center gap-2" appFocus>
        <span class="grid size-7 place-items-center rounded-full bg-emerald-600 text-white" aria-hidden="true">✓</span>
        {{ t.ready }}
      </h2>
      @if (profile().leftover) { <p role="alert" class="mt-3 text-sm text-amber-700 dark:text-amber-300">{{ t.oldKept }}</p> }

      <div class="mt-4 space-y-2">
        <button type="button" class="btn-primary w-full" (click)="save(false)">{{ t.download }}</button>
        <button type="button" class="btn-secondary w-full" (click)="save(true)">{{ t.retry }}</button>
      </div>

      <h3 class="mt-6 font-semibold">{{ guides()[0].title }}</h3>
      <ol class="mt-2 list-decimal space-y-2 pl-5">
        @for (step of guides()[0].steps; track step) { <li>{{ step }}</li> }
      </ol>
      <details class="mt-2">
        <summary class="flex min-h-11 cursor-pointer items-center text-sm">{{ guides()[1].title }}</summary>
        <ol class="list-decimal space-y-2 pl-5">
          @for (step of guides()[1].steps; track step) { <li>{{ step }}</li> }
        </ol>
      </details>

      <p class="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{{ t.secret }} {{ t.unsigned }}</p>

      <details class="mt-2">
        <summary class="flex min-h-11 cursor-pointer items-center text-sm">{{ t.manual }}</summary>
        <p class="hint">{{ t.manualHint }}</p>
        <dl class="mt-3 space-y-3">
          @for (row of rows(); track row[0]) {
            <div class="flex items-end justify-between gap-3">
              <div class="min-w-0">
                <dt class="hint">{{ row[0] }}</dt>
                <dd class="font-mono text-sm break-all select-all">{{ row[1] }}</dd>
              </div>
              <button type="button" class="shrink-0 btn-secondary text-sm" [attr.aria-label]="t.copyValue + ': ' + row[0]"
                (click)="copy(row)">{{ copied() === row[0] ? t.copied : t.copyValue }}</button>
            </div>
          }
        </dl>
      </details>
    </section>
  `,
})
export class ProfileResult {
  readonly profile = input.required<Profile>();
  protected readonly t = t;
  protected readonly copied = signal('');
  protected readonly guides = computed(() => {
    const ios = { title: t.iosTitle, steps: t.iosSteps };
    const mac = { title: t.macTitle, steps: t.macSteps };
    return isIos() ? [ios, mac] : [mac, ios];
  });
  protected readonly rows = computed<[string, string][]>(() => {
    const { username, secret, services, settings } = this.profile();
    const rows: [string, string][] = [[t.username, username], [t.password, secret]];
    if (services.includes('mail')) {
      rows.push([t.incoming, `${settings.imap!.host}:${settings.imap!.port}`]);
      rows.push([t.outgoing, `${settings.smtp!.host}:${settings.smtp!.port}`]);
    }
    if (services.includes('calendar')) rows.push([t.calendarServer, principalUrl(settings.caldav!, username)]);
    if (services.includes('contacts')) rows.push([t.contactsServer, principalUrl(settings.carddav!, username)]);
    return rows;
  });

  protected save(alternative: boolean): void {
    void download(this.profile().xml, 'mail-setup.mobileconfig', alternative);
  }

  protected async copy([label, value]: [string, string]): Promise<void> {
    await navigator.clipboard.writeText(value).then(() => this.copied.set(label), () => {});
  }
}
