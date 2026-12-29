import { SignedOut } from './errors';
import { SetFailed, type AppPassword, type Client } from './jmap';
import type { Service } from './mobileconfig';
import { appPasswordPermissions } from './permissions';

export const PREFIX = 'Apple profile: ';

/** The name used when the field is left empty, e.g. "iPhone 29.12.2026". */
export function suggestedName(kind: string, date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${kind === 'other' ? 'iPhone' : kind} ${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()}`;
}

export class FlowError extends Error {
  constructor(readonly code: 'noServices' | 'replacedLost') {
    super(code);
  }
}

type Passwords = Pick<Client, 'list' | 'create' | 'destroy'>;

export interface CreateOptions {
  client: Passwords;
  device: string;
  services: Service[];
  permissions: string[];
  confirmReplace: () => boolean | Promise<boolean>;
  /** True once the session ran out while this was waiting. */
  overdue: () => boolean;
  build: (secret: string) => Promise<string>;
}

export interface Created {
  xml: string;
  secret: string;
  /** An earlier password for this device could not be revoked. */
  leftover: boolean;
}

/** Creates the device's app password and profile; null if the user backs out. */
export async function createForDevice(options: CreateOptions): Promise<Created | null> {
  const { client, services, overdue } = options;
  if (!services.length) throw new FlowError('noServices');
  const description = PREFIX + options.device;
  const previous = (await client.list()).filter((p) => p.description === description);
  if (previous.length && !(await options.confirmReplace())) return null;
  if (overdue()) throw new SignedOut();

  const granted = appPasswordPermissions(options.permissions, services);
  let created;
  try {
    created = await client.create(description, granted);
  } catch (error) {
    if (!(error instanceof SetFailed && error.type === 'overQuota' && previous.length)) throw error;
    await client.destroy(previous.shift()!.id);
    created = await client.create(description, granted).catch((retry) => {
      throw retry instanceof SignedOut ? retry : new FlowError('replacedLost');
    });
  }

  let xml: string;
  try {
    if (overdue()) throw new SignedOut();
    xml = await options.build(created.secret);
  } catch (error) {
    await client.destroy(created.id);
    throw error;
  }

  // The new password works from here on; a failed cleanup must not take it away.
  let leftover = false;
  for (const old of previous) {
    await client.destroy(old.id).catch((error) => {
      if (!(error instanceof SetFailed && error.type === 'notFound')) leftover = true;
    });
  }
  return { xml, secret: created.secret, leftover };
}

/**
 * Revokes exactly the entry the user saw. The server reuses ids, so a stale list
 * could otherwise hit a newer password.
 */
export async function revokeSeen(client: Passwords, seen: AppPassword): Promise<boolean> {
  const current = (await client.list()).find((p) => p.id === seen.id);
  if (current?.createdAt !== seen.createdAt || current?.description !== seen.description) return false;
  await client.destroy(seen.id);
  return true;
}
