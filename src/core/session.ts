/**
 * Ends a session after inactivity. Time based, so a sleeping laptop cannot wake
 * up into a live session.
 */
export class IdleGuard {
  private deadline = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private active = false;
  private working = false;

  constructor(
    private readonly idleMs: number,
    private readonly onExpire: () => void,
  ) {}

  start(): void {
    this.active = true;
    this.extend();
  }

  stop(): void {
    this.active = false;
    clearTimeout(this.timer);
  }

  /**
   * Holds the session open while work runs, so that nothing it creates on the
   * server is left behind, and ends it right after if it became due meanwhile.
   */
  async hold<T>(work: () => Promise<T>): Promise<T> {
    this.working = true;
    try {
      return await work();
    } finally {
      this.working = false;
      this.check();
    }
  }

  /** Ends the session if it is due. */
  check(): boolean {
    if (!this.active || this.working || Date.now() < this.deadline) return false;
    this.stop();
    this.onExpire();
    return true;
  }

  /** User activity keeps a session alive, but cannot revive an expired one. */
  touch(): void {
    if (this.active && !this.check()) this.extend();
  }

  private extend(): void {
    clearTimeout(this.timer);
    this.deadline = Date.now() + this.idleMs;
    this.timer = setTimeout(() => this.check(), this.idleMs);
  }
}
