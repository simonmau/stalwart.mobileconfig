import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignedOut } from './errors';
import { Client } from './jmap';
import { createProfile, suggestedName } from './profile-password';
import { IdleGuard } from './session';

describe('profile password', () => {
  const client = () => ({ create: vi.fn(async () => ({ id: 'n', secret: 's' })), destroy: vi.fn(async () => {}) });

  it('creates a limited password for the device and builds with its secret', async () => {
    const fake = client();
    const xml = await createProfile(fake, 'iPhone', ['mail'], ['imapFetch', 'sysApiKeyCreate'], async (s) => `xml ${s}`);
    expect(xml).toBe('xml s');
    expect(fake.create).toHaveBeenCalledWith('Apple profile: iPhone', { imapFetch: true });
  });

  it('removes the password if the profile cannot be built', async () => {
    const fake = client();
    fake.destroy.mockRejectedValue(new Error('offline'));
    await expect(createProfile(fake, 'x', ['mail'], [], async () => Promise.reject(new Error('build')))).rejects.toThrow('build');
    expect(fake.destroy).toHaveBeenCalledWith('n');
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

  it('waits for running work, then ends at once', async () => {
    const { guard, ended } = setup();
    await guard.hold(async () => {
      vi.advanceTimersByTime(2000);
      expect(ended).not.toHaveBeenCalled();
    });
    expect(ended).toHaveBeenCalledOnce();
  });

  it('cannot be revived after sleeping past the deadline', () => {
    const { guard, ended } = setup();
    vi.setSystemTime(Date.now() + 5000);
    guard.touch();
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
    await expect(client.create('d', {})).rejects.toThrow(SignedOut);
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

describe('full name', () => {
  afterEach(() => vi.unstubAllGlobals());
  const fullName = async (list: object[]) => {
    vi.stubGlobal('location', { origin: 'https://a.test' });
    let first = true;
    vi.stubGlobal('fetch', async () => {
      if (!first) return Response.json({ methodResponses: [['Identity/get', { list }, '0']] });
      first = false;
      return Response.json({ apiUrl: 'https://a.test/jmap/', username: 'u@a.test', accounts: { c: {} } });
    });
    return (await Client.connect('token')).fullName();
  };

  it('takes the identity of the signed-in address', async () => {
    const list = [{ email: 'alias@a.test', name: 'Alias' }, { email: 'U@a.test', name: 'Real Name' }];
    expect(await fullName(list)).toBe('Real Name');
  });

  it('falls back to the address', async () => {
    expect(await fullName([{ email: 'u@a.test', name: ' ' }])).toBe('u@a.test');
    expect(await fullName([])).toBe('u@a.test');
  });
});
