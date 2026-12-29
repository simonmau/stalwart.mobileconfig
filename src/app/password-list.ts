import { Component, computed, input, OnInit, output, signal } from '@angular/core';
import { lang, t } from '../core/i18n';
import type { AppPassword, Client } from '../core/jmap';
import { message } from '../core/messages';
import { PREFIX, revokeSeen } from '../core/passwords';
import { SignedOut } from '../core/errors';
import { Alert, Dialog } from './ui';

@Component({
  selector: 'app-password-list',
  imports: [Alert, Dialog],
  template: `
    <section class="card">
      <h2 class="title" tabindex="-1" #title>{{ t.passwords }}</h2>
      @if (note()) { <p role="status" class="mt-2 hint">{{ note() }}</p> }
      @if (error()) { <app-alert class="mt-3">{{ error() }}</app-alert> }

      @if (loaded() && !own().length) { <p class="mt-2 hint">{{ t.none }}</p> }
      <ul class="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
        @for (entry of own(); track entry.id) {
          <li class="flex items-center justify-between gap-3 py-3">
            <span class="min-w-0 break-words">
              <strong class="block">{{ name(entry) }}</strong>
              <span class="hint">{{ details(entry) }}</span>
            </span>
            <button type="button" class="shrink-0 btn-secondary" [attr.aria-label]="t.revoke + ': ' + name(entry)" [disabled]="busy()"
              (click)="pending.set(entry)">{{ t.revoke }}</button>
          </li>
        }
      </ul>

      @if (others().length) {
        <details class="mt-2">
          <summary class="flex min-h-11 cursor-pointer items-center text-sm">{{ t.others }} ({{ others().length }})</summary>
          <ul class="divide-y divide-slate-200 dark:divide-slate-800">
            @for (entry of others(); track entry.id) {
              <li class="flex items-center justify-between gap-3 py-3">
                <span class="min-w-0 break-words">
                  <strong class="block">{{ name(entry) }}</strong>
                  <span class="hint">{{ details(entry) }}</span>
                </span>
                <button type="button" class="shrink-0 btn-secondary" [attr.aria-label]="t.revoke + ': ' + name(entry)" [disabled]="busy()"
                  (click)="pending.set(entry)">{{ t.revoke }}</button>
              </li>
            }
          </ul>
        </details>
      }
      <p class="mt-3 hint">{{ t.removeNote }}</p>
    </section>

    @if (pending(); as entry) {
      <app-dialog [title]="t.revokeTitle" [text]="t.revokeConfirm.replace('{name}', name(entry))" [action]="t.revoke"
        (answered)="answer($event, entry, title)" />
    }
  `,
})
export class PasswordList implements OnInit {
  readonly client = input.required<Client>();
  /** A password was revoked (or had changed): anything showing one is stale. */
  readonly revoked = output<void>();
  readonly expired = output<void>();

  protected readonly t = t;
  protected readonly entries = signal<AppPassword[]>([]);
  protected readonly loaded = signal(false);
  protected readonly busy = signal(false);
  protected readonly note = signal('');
  protected readonly error = signal('');
  protected readonly pending = signal<AppPassword | null>(null);
  protected readonly own = computed(() => this.entries().filter((e) => e.description.startsWith(PREFIX)));
  protected readonly others = computed(() => this.entries().filter((e) => !e.description.startsWith(PREFIX)));

  ngOnInit(): void {
    void this.reload();
  }

  async reload(): Promise<void> {
    try {
      this.entries.set(await this.client().list());
      this.error.set('');
      this.loaded.set(true);
    } catch (error) {
      this.fail(error);
    }
  }

  protected name(entry: AppPassword): string {
    return entry.description.startsWith(PREFIX) ? entry.description.slice(PREFIX.length) : entry.description || '—';
  }

  protected details(entry: AppPassword): string {
    const date = entry.createdAt ? new Date(entry.createdAt).toLocaleDateString(lang) : '';
    return `${date} · ${entry.permissions?.['@type'] === 'Replace' ? t.limited : t.full}`;
  }

  protected async answer(yes: boolean, entry: AppPassword, title: HTMLElement): Promise<void> {
    this.pending.set(null);
    if (!yes) return;
    this.note.set('');
    this.error.set('');
    this.busy.set(true);
    try {
      const done = await revokeSeen(this.client(), entry);
      if (!done) this.note.set(t.gone);
      this.revoked.emit();
      await this.reload();
      title.focus();
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  private fail(error: unknown): void {
    if (error instanceof SignedOut) this.expired.emit();
    else this.error.set(message(error));
  }
}
