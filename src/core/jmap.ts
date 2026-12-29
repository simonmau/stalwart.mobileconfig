import { HttpError, SignedOut, timeout } from './errors';

const USING = ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap'];

export class SetFailed extends Error {
  constructor(readonly type: string, description?: string) {
    super(description ?? type);
  }
}

function check(response: Response, what: string) {
  if (response.status === 401) throw new SignedOut();
  if (!response.ok) throw new HttpError(what, response.status);
}

export class Client {
  private constructor(
    private token: string,
    readonly username: string,
    private accountId: string,
    private apiPath: string,
  ) {}

  private static async get(path: string, token: string) {
    const response = await fetch(path, { credentials: 'omit', signal: timeout(), headers: { Authorization: `Bearer ${token}` } });
    check(response, path);
    return response.json();
  }

  static async connect(token: string): Promise<Client> {
    const session = await Client.get('/jmap/session', token);
    const accountId = session.primaryAccounts?.['urn:stalwart:jmap'] ?? Object.keys(session.accounts)[0];
    // The session advertises the configured public URL; stay on this origin.
    const apiPath = new URL(session.apiUrl, location.origin).pathname;
    return new Client(token, session.username, accountId, apiPath);
  }

  async permissions(): Promise<string[]> {
    return (await Client.get('/api/account', this.token)).permissions;
  }

  /**
   * The sender name for outgoing mail. Never empty, or Apple devices ask for one
   * while installing: without a name on the account it is the address.
   */
  async fullName(): Promise<string> {
    try {
      const { list } = await this.call('Identity/get', { ids: null }, 'urn:ietf:params:jmap:submission');
      const own = list.find((i: { email: string }) => i.email.toLowerCase() === this.username.toLowerCase()) ?? list[0];
      return own?.name?.trim() || this.username;
    } catch (error) {
      if (error instanceof SignedOut) throw error;
      return this.username;
    }
  }

  private async call(method: string, args: object, capability?: string) {
    const response = await fetch(this.apiPath, {
      method: 'POST',
      credentials: 'omit',
      signal: timeout(),
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ using: capability ? [...USING, capability] : USING, methodCalls: [[method, { accountId: this.accountId, ...args }, '0']] }),
    });
    check(response, method);
    const [name, result] = (await response.json()).methodResponses[0];
    if (name === 'error') throw new SetFailed(result.type, result.description);
    return result;
  }

  async create(description: string, permissions: Record<string, true>): Promise<{ id: string; secret: string }> {
    const result = await this.call('x:AppPassword/set', {
      create: { new: { description, permissions: { '@type': 'Replace', permissions } } },
    });
    if (result.created?.new?.secret) return result.created.new;
    const error = result.notCreated?.new ?? { type: 'serverFail' };
    throw new SetFailed(error.type, error.description);
  }

  async destroy(id: string): Promise<void> {
    const result = await this.call('x:AppPassword/set', { destroy: [id] });
    const error = result.notDestroyed?.[id];
    if (error) throw new SetFailed(error.type, error.description);
  }
}
