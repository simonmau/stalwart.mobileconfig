import { HttpError, SignedOut } from './errors';
import { t } from './i18n';
import { SetFailed } from './jmap';
import { FlowError } from './passwords';

/** What to tell the user about a failure. */
export function message(error: unknown): string {
  if (error instanceof SignedOut) return t.ended;
  if (error instanceof FlowError) return t[error.code];
  if (error instanceof SetFailed && error.type === 'overQuota') return t.quota;
  if (error instanceof SetFailed && error.type === 'forbidden') return t.forbidden;
  if (error instanceof HttpError && error.status === 429) return t.tooMany;
  const text = error instanceof Error ? error.message : String(error);
  const offline =
    (error instanceof TypeError && /fetch|network|load failed/i.test(text)) ||
    (error instanceof DOMException && error.name === 'TimeoutError');
  return offline ? t.offline : `${t.error}: ${text}`;
}
