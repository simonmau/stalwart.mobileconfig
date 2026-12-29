import { afterNextRender, Component, Directive, ElementRef, inject } from '@angular/core';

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
