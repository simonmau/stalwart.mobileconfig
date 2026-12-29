import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { t } from '../core/i18n';
import { Setup } from './setup';
import { SignIn } from './sign-in';
import { Store } from './store';

@Component({
  selector: 'app-root',
  imports: [SignIn, Setup],
  template: `
    <main class="mx-auto max-w-xl px-4 py-8 sm:py-12">
      <header class="mb-6 text-center">
        <div class="mx-auto mb-3 grid size-14 place-items-center rounded-2xl bg-blue-600 text-white shadow-lg shadow-blue-600/30">
          <svg viewBox="0 0 24 24" class="size-8" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" />
          </svg>
        </div>
        <h1 class="text-2xl font-bold tracking-tight">{{ t.title }}</h1>
        <p class="hint">{{ t.subtitle }}</p>
      </header>

      <ol class="mb-6 flex items-center justify-center gap-2 text-xs sm:text-sm">
        @for (label of steps; track label; let i = $index) {
          <li class="flex items-center gap-2" [attr.aria-current]="i === step() ? 'step' : null">
            <span class="grid size-6 place-items-center rounded-full font-semibold"
              [class]="i <= step() ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'">{{ i + 1 }}</span>
            <span [class.font-semibold]="i === step()">{{ label }}</span>
            @if (i < steps.length - 1) { <span class="h-px w-4 bg-slate-300 sm:w-10 dark:bg-slate-700" aria-hidden="true"></span> }
          </li>
        }
      </ol>

      @switch (store.view()) {
        @case ('loading') { <p class="card text-center" role="status">{{ t.loading }}</p> }
        @case ('signin') { <app-sign-in /> }
        @case ('setup') { <app-setup (profileReady)="ready.set($event)" /> }
      }
    </main>
  `,
})
export class App implements OnInit {
  protected readonly store = inject(Store);
  protected readonly t = t;
  protected readonly steps = [t.stepSignIn, t.stepChoose, t.stepInstall];
  protected readonly ready = signal(false);
  protected readonly step = computed(() => (this.store.view() !== 'setup' ? 0 : this.ready() ? 2 : 1));

  ngOnInit(): void {
    void this.store.start();
  }
}
