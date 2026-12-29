import { Component, inject, OnInit } from '@angular/core';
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
      </header>

      @switch (store.view()) {
        @case ('loading') { <p class="card text-center" role="status">{{ t.loading }}</p> }
        @case ('signin') { <app-sign-in /> }
        @case ('setup') { <app-setup /> }
      }
    </main>
  `,
})
export class App implements OnInit {
  protected readonly store = inject(Store);
  protected readonly t = t;
  ngOnInit(): void {
    void this.store.start();
  }
}
