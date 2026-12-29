import { Injectable, signal } from '@angular/core';
import { basePath, completeSignIn, revoke, type Tokens } from '../core/auth';
import { loadSettings } from '../core/autoconfig';
import { forgetProfile, registerWorker } from '../core/download';
import { t } from '../core/i18n';
import { Client } from '../core/jmap';
import { message } from '../core/messages';
import type { Settings } from '../core/mobileconfig';
import { IdleGuard } from '../core/session';

export interface Session {
  tokens: Tokens;
  client: Client;
  settings: Settings;
  permissions: string[];
  fullName: string;
}

export type View = 'loading' | 'signin' | 'setup';

/** Holds the signed-in session. Tokens stay in memory only. */
@Injectable({ providedIn: 'root' })
export class Store {
  readonly view = signal<View>('loading');
  readonly session = signal<Session | null>(null);
  readonly notice = signal('');
  readonly guard = new IdleGuard(10 * 60_000, () => void this.signOut(t.expired));

  async start(): Promise<void> {
    registerWorker();
    this.listen();
    try {
      if (location.pathname !== `${basePath()}oauth/callback`) this.view.set('signin');
      const tokens = await completeSignIn();
      if (!tokens) return this.view.set('signin');
      try {
        const client = await Client.connect(tokens.accessToken);
        const [settings, permissions, fullName] = await Promise.all([
          loadSettings(client.username),
          client.permissions(),
          client.fullName(),
        ]);
        this.session.set({ tokens, client, settings, permissions, fullName });
      } catch (error) {
        await revoke(tokens);
        throw error;
      }
      this.guard.start();
      this.view.set('setup');
    } catch (error) {
      this.notice.set(message(error));
      this.view.set('signin');
    }
  }

  async signOut(notice = ''): Promise<void> {
    const current = this.session();
    if (!current) return;
    this.guard.stop();
    forgetProfile();
    const revoking = revoke(current.tokens);
    // Nothing of the session stays on screen while the server answers.
    this.session.set(null);
    this.notice.set(notice);
    this.view.set('signin');
    if (!(await revoking)) this.notice.set(t.revokeFailed);
  }

  private listen(): void {
    for (const event of ['pointerdown', 'keydown']) addEventListener(event, () => this.guard.touch());
    document.addEventListener('visibilitychange', () => void this.guard.check());
    addEventListener('pagehide', (event) => {
      // A page kept for "back" may return, so only a real unload ends the session.
      const current = this.session();
      if (!event.persisted && current) void revoke(current.tokens);
    });
  }
}
