import { Component, input } from '@angular/core';
import { download, isIos } from '../core/download';
import { t } from '../core/i18n';
import { Focus } from './ui';

@Component({
  selector: 'app-profile-result',
  imports: [Focus],
  template: `
    <section class="card border-emerald-300 dark:border-emerald-800">
      <h2 class="title flex items-center gap-2" appFocus>
        <span class="grid size-7 place-items-center rounded-full bg-emerald-600 text-white" aria-hidden="true">✓</span>
        {{ t.ready }}
      </h2>

      <div class="mt-4 space-y-2">
        <button type="button" class="btn-primary w-full" (click)="save(false)">{{ t.download }}</button>
        <button type="button" class="btn-secondary w-full" (click)="save(true)">{{ t.retry }}</button>
      </div>

      <h3 class="mt-6 font-semibold">{{ guide.title }}</h3>
      <ol class="mt-2 list-decimal space-y-2 pl-5">
        @for (step of guide.steps; track step) { <li>{{ step }}</li> }
      </ol>

      <p class="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{{ t.secret }} {{ t.unsigned }}</p>
    </section>
  `,
})
export class ProfileResult {
  readonly xml = input.required<string>();
  protected readonly t = t;
  protected readonly guide = isIos() ? { title: t.iosTitle, steps: t.iosSteps } : { title: t.macTitle, steps: t.macSteps };

  protected save(alternative: boolean): void {
    void download(this.xml(), 'mail-setup.mobileconfig', alternative);
  }
}
