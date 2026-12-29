import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignedOut } from './errors';
import { Client, SetFailed, type AppPassword } from './jmap';
import { createForDevice, revokeSeen, suggestedName, type CreateOptions } from './passwords';
import { IdleGuard } from './session';

const old: AppPassword = { id: 'o', description: 'Apple profile: iPhone', createdAt: '2026-01-01' };

function fake(entries: AppPassword[], create: (() => unknown)[] = [() => ({ id: 'n', secret: 's' })]) {
  const calls: string[] = [];
  const client = {
    list: async () => entries,
    create: async () => {
      calls.push('create');
      return (create.length > 1 ? create.shift()! : create[0])() as { id: string; secret: string };
    },
    destroy: async (id: string) => void calls.push(`destroy ${id}`),
  };
  return { client, calls };
}

const run = (client: CreateOptions['client'], more: Partial<CreateOptions> = {}) =>
  createForDevice({
    client, device: 'iPhone', services: ['mail'], permissions: ['authenticate', 'imapFetch'],
    confirmReplace: () => true, overdue: () => false, build: async () => 'xml', ...more,
  });

const full = () => {
  throw new SetFailed('overQuota');
};

describe('replacing a device password', () => {
  it('creates the new one before removing the old one', async () => {
    const { client, calls } = fake([old]);
    expect(await run(client)).toMatchObject({ xml: 'xml', secret: 's', leftover: false });
    expect(calls).toEqual(['create', 'destroy o']);
  });

  it('does nothing when the user backs out', async () => {
    const { client, calls } = fake([old]);
    expect(await run(client, { confirmReplace: () => false })).toBeNull();
    expect(calls).toEqual([]);
  });

  it('frees a slot first only when the quota is full', async () => {
    const { client, calls } = fake([old], [full, () => ({ id: 'n', secret: 's' })]);
    await run(client);
    expect(calls).toEqual(['create', 'destroy o', 'create']);
  });

  it('says so when the old one is gone and no new one could be made', async () => {
    const { client } = fake([old], [full]);
    await expect(run(client)).rejects.toMatchObject({ code: 'replacedLost' });
  });

  it('removes the new one if the profile cannot be built', async () => {
    const { client, calls } = fake([old]);
    await expect(run(client, { build: async () => Promise.reject(new Error('x')) })).rejects.toThrow('x');
    expect(calls).toEqual(['create', 'destroy n']);
  });

  it('keeps the new one if only the cleanup fails', async () => {
    const { client } = fake([old]);
    client.destroy = async () => Promise.reject(new Error('offline'));
    expect(await run(client)).toMatchObject({ leftover: true });
  });

  it('creates nothing after the session ran out in the dialog', async () => {
    const { client, calls } = fake([old]);
    await expect(run(client, { overdue: () => true })).rejects.toThrow(SignedOut);
    expect(calls).toEqual([]);
  });

  it('does not revoke a password that reuses the id of the one shown', async () => {
    const { client, calls } = fake([{ ...old, createdAt: '2026-02-02' }]);
    expect(await revokeSeen(client, old)).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe('idle timeout', () => {
  afterEach(() => vi.useRealTimers());
  const setup = () => {
    vi.useFakeTimers();
    const ended = vi.fn();
    const guard = new IdleGuard(1000, ended);
    guard.start();
    return { guard, ended };
  };

  it('ends after inactivity, and activity postpones it', () => {
    const { guard, ended } = setup();
    vi.advanceTimersByTime(900);
    guard.touch();
    vi.advanceTimersByTime(900);
    expect(ended).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(ended).toHaveBeenCalledOnce();
  });

  it('cannot be revived after sleeping past the deadline', () => {
    const { guard, ended } = setup();
    vi.setSystemTime(Date.now() + 5000);
    guard.touch();
    expect(ended).toHaveBeenCalledOnce();
  });

  it('waits for running work, then ends at once', async () => {
    const { guard, ended } = setup();
    await guard.run(async () => {
      vi.advanceTimersByTime(2000);
      expect(ended).not.toHaveBeenCalled();
    });
    expect(ended).toHaveBeenCalledOnce();
  });
});

describe('server errors', () => {
  afterEach(() => vi.unstubAllGlobals());
  const connect = async (next: () => Response) => {
    vi.stubGlobal('location', { origin: 'https://a.test' });
    let first = true;
    vi.stubGlobal('fetch', async () => {
      if (!first) return next();
      first = false;
      return Response.json({ apiUrl: 'https://a.test/jmap/', username: 'u', accounts: { c: {} } });
    });
    return Client.connect('token');
  };

  it('recognises a dead token', async () => {
    const client = await connect(() => new Response(null, { status: 401 }));
    await expect(client.list()).rejects.toThrow(SignedOut);
  });

  it('passes on why a password was refused', async () => {
    const client = await connect(() =>
      Response.json({ methodResponses: [['x:AppPassword/set', { notCreated: { new: { type: 'overQuota' } } }, '0']] }),
    );
    await expect(client.create('d', {})).rejects.toMatchObject({ type: 'overQuota' });
  });
});

describe('suggested name', () => {
  it('is the device and the date', () => {
    expect(suggestedName('iPad', new Date(2026, 0, 5))).toBe('iPad 05.01.2026');
    expect(suggestedName('other', new Date(2026, 11, 29))).toBe('iPhone 29.12.2026');
  });
});
