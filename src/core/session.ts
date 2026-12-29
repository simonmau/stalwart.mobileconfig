/**
 * Ends a session after inactivity. Time based, so a sleeping laptop cannot wake
 * up into a live session.
 */
export class IdleGuard {
  private deadline = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private active = false;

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

  /** Ends the session if it is due. */
  check(): boolean {
    if (!this.active || Date.now() < this.deadline) return false;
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
