import type { Client } from './jmap';
import type { Service } from './mobileconfig';
import { appPasswordPermissions } from './permissions';

export const PREFIX = 'Apple profile: ';

/** The name used when the field is left empty, e.g. "iPhone 29.12.2026". */
export function suggestedName(kind: string, date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${kind === 'other' ? 'iPhone' : kind} ${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()}`;
}

/** Creates a limited app password and the profile carrying it. */
export async function createProfile(
  client: Pick<Client, 'create' | 'destroy'>,
  device: string,
  services: Service[],
  permissions: string[],
  build: (secret: string) => Promise<string>,
): Promise<string> {
  const created = await client.create(PREFIX + device, appPasswordPermissions(permissions, services));
  try {
    return await build(created.secret);
  } catch (error) {
    // Nobody will ever see this password, so do not leave it behind.
    await client.destroy(created.id).catch(() => {});
    throw error;
  }
}
