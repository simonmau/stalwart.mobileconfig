import { HttpError, timeout } from './errors';

const STORE = 'mobileconfig-oauth';
const SCOPE = 'urn:stalwart:oauth:scope:security';

export interface Tokens {
  accessToken: string;
  clientId: string;
  revocationEndpoint: string;
}

interface Pending {
  verifier: string;
  state: string;
  tokenEndpoint: string;
  revocationEndpoint: string;
  clientId: string;
}

export function basePath(): string {
  return new URL(document.baseURI).pathname;
}

function redirectUri(): string {
  return `${location.origin}${basePath()}oauth/callback`;
}

/** OAuth endpoints must live on this server: tokens never go anywhere else. */
export function sameOrigin(url: unknown, origin = location.origin): string {
  if (typeof url === 'string') {
    const parsed = new URL(url, origin);
    if (parsed.origin === origin) return parsed.href;
  }
  throw new Error('This server uses an external sign-in provider, which is not supported.');
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function random(length: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(length)));
}

export async function signIn(username: string): Promise<void> {
  const response = await fetch(`/api/discover/${encodeURIComponent(username)}`, { credentials: 'omit', signal: timeout() });
  if (!response.ok) throw new HttpError('discovery', response.status);
  const discovery = await response.json();

  const configured = document.querySelector<HTMLMetaElement>('meta[name="oauth-client-id"]')?.content;
  const pending: Pending = {
    verifier: random(48),
    state: random(16),
    tokenEndpoint: sameOrigin(discovery.token_endpoint),
    revocationEndpoint: sameOrigin(discovery.revocation_endpoint ?? '/auth/revoke'),
    clientId: configured || `${location.origin}${basePath()}oauth-client.json`,
  };
  const challenge = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pending.verifier));
  const target = new URL(sameOrigin(discovery.authorization_endpoint));
  const params = {
    response_type: 'code',
    client_id: pending.clientId,
    redirect_uri: redirectUri(),
    code_challenge: base64Url(new Uint8Array(challenge)),
    code_challenge_method: 'S256',
    state: pending.state,
    scope: SCOPE,
    login_hint: username,
  };
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
  sessionStorage.setItem(STORE, JSON.stringify(pending));
  location.assign(target.href);
}

/** Exchanges the code after the redirect back; null when this is not a callback. */
export async function completeSignIn(): Promise<Tokens | null> {
  if (location.pathname !== `${basePath()}oauth/callback`) return null;
  const query = new URLSearchParams(location.search);
  const stored = sessionStorage.getItem(STORE);
  sessionStorage.removeItem(STORE);
  history.replaceState(null, '', basePath());

  const pending: Pending | null = stored ? JSON.parse(stored) : null;
  const code = query.get('code');
  if (!pending || !code || query.get('state') !== pending.state) {
    throw new Error('Sign-in was not completed. Please try again.');
  }
  const response = await fetch(pending.tokenEndpoint, {
    method: 'POST',
    credentials: 'omit',
    signal: timeout(),
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: pending.verifier,
      client_id: pending.clientId,
      redirect_uri: redirectUri(),
    }),
  });
  if (!response.ok) throw new HttpError('token exchange', response.status);
  const tokens = await response.json();
  return {
    accessToken: tokens.access_token,
    clientId: pending.clientId,
    revocationEndpoint: pending.revocationEndpoint,
  };
}

/** Ends the whole grant, including the refresh token this page never keeps. */
export async function revoke(tokens: Tokens): Promise<boolean> {
  try {
    const response = await fetch(tokens.revocationEndpoint, {
      method: 'POST',
      keepalive: true,
      credentials: 'omit',
      signal: timeout(),
      body: new URLSearchParams({ token: tokens.accessToken, client_id: tokens.clientId }),
    });
    return response.ok;
  } catch {
    return false;
  }
}
