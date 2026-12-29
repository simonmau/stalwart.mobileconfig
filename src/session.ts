/**
 * Ends a session after inactivity. Time based, so a sleeping laptop cannot wake
 * up into a live session. While work runs the session is not ended, and it is
 * checked again when the work is done.
 */
export class IdleGuard {
  private deadline = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private active = false;
  private running = false;

  constructor(
    private readonly idleMs: number,
    private readonly onExpire: () => void,
    private readonly now: () => number = Date.now,
  ) {}

  get busy(): boolean {
    return this.running;
  }

  start(): void {
    this.active = true;
    this.extend();
  }

  stop(): void {
    this.active = false;
    clearTimeout(this.timer);
  }

  overdue(): boolean {
    return this.active && this.now() >= this.deadline;
  }

  /** Ends the session if it is due. */
  check(): boolean {
    if (this.running || !this.overdue()) return false;
    this.stop();
    this.onExpire();
    return true;
  }

  /** User activity keeps a session alive, but cannot revive an expired one. */
  touch(): void {
    if (this.active && !this.running && !this.check()) this.extend();
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    this.running = true;
    try {
      return await work();
    } finally {
      this.running = false;
      if (!this.check() && this.active) this.extend();
    }
  }

  private extend(): void {
    clearTimeout(this.timer);
    this.deadline = this.now() + this.idleMs;
    this.timer = setTimeout(() => this.check(), this.idleMs);
  }
}
