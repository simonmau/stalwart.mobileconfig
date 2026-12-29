import { Component, inject, signal } from '@angular/core';
import { signIn } from '../core/auth';
import { isIos } from '../core/download';
import { t } from '../core/i18n';
import { message } from '../core/messages';
import { Store } from './store';
import { Alert, Focus } from './ui';

@Component({
  selector: 'app-sign-in',
  imports: [Alert, Focus],
  template: `
    @if (store.notice()) { <app-alert class="mb-4">{{ store.notice() }}</app-alert> }

    <section class="card">
      <p class="outline-none" appFocus>{{ t.intro }}</p>
      @if (ios) { <p class="mt-3 hint">{{ t.safari }}</p> }
      <form class="mt-5 space-y-4" (submit)="submit($event, email.value)">
        <label class="label">{{ t.email }}
          <input #email type="email" required autocomplete="username" class="field" />
        </label>
        <button type="submit" class="btn-primary w-full" [disabled]="busy()">{{ t.signIn }}</button>
        @if (error()) { <app-alert>{{ error() }}</app-alert> }
      </form>
      <p class="mt-4 hint">{{ t.access }}</p>
    </section>
  `,
})
export class SignIn {
  protected readonly store = inject(Store);
  protected readonly t = t;
  protected readonly ios = isIos();
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected async submit(event: Event, email: string): Promise<void> {
    event.preventDefault();
    this.busy.set(true);
    this.error.set('');
    try {
      await signIn(email.trim());
    } catch (error) {
      this.error.set(message(error));
    } finally {
      this.busy.set(false);
    }
  }
}
