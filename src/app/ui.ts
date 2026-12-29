import { afterNextRender, Component, Directive, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { t } from '../core/i18n';

/** Moves focus here when it appears, so screen readers follow view changes. */
@Directive({ selector: '[appFocus]', host: { tabindex: '-1' } })
export class Focus {
  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() => element.nativeElement.focus());
  }
}

/** An error, scrolled into view next to whatever caused it. */
@Component({
  selector: 'app-alert',
  host: {
    role: 'alert',
    class: 'block rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200',
  },
  template: `<ng-content />`,
})
export class Alert {
  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() => element.nativeElement.scrollIntoView({ block: 'nearest' }));
  }
}

@Component({
  selector: 'app-dialog',
  template: `
    <dialog #dialog (cancel)="answered.emit(false)" aria-labelledby="dialog-title"
      class="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl bg-white p-6 text-slate-900 shadow-2xl backdrop:bg-slate-950/60 dark:bg-slate-900 dark:text-slate-100">
      <h2 id="dialog-title" class="title">{{ title() }}</h2>
      <p class="mt-2 hint">{{ text() }}</p>
      <div class="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" class="btn-secondary" (click)="answered.emit(false)" autofocus>{{ t.cancel }}</button>
        <button type="button" class="btn-danger" (click)="answered.emit(true)">{{ action() }}</button>
      </div>
    </dialog>
  `,
})
export class Dialog {
  readonly title = input.required<string>();
  readonly text = input.required<string>();
  readonly action = input.required<string>();
  readonly answered = output<boolean>();
  protected readonly t = t;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }
}
