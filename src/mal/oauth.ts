import {MalRequestError, Tokens} from './types';

export const MAL_CLIENT_ID = '94dce4aa63ba2628d571c4a45bb8b876';
export const AUTHORIZE_URL = 'https://myanimelist.net/v1/oauth2/authorize';
export const TOKEN_URL = 'https://myanimelist.net/v1/oauth2/token';
export const EXPECTED_EXTENSION_ID = 'lamnnmppfjplhgghinjhkjiacbfbdikh';

export function extensionIdProblem(loadedExtensionId: string): string | null {
  if (loadedExtensionId === EXPECTED_EXTENSION_ID) {
    return null;
  }
  return (
    `This copy of CrunchyDragon was loaded with the ID ${loadedExtensionId}, ` +
    `but the MyAnimeList login only works with the ID ${EXPECTED_EXTENSION_ID}. ` +
    'Remove it and load the unzipped "crunchydragon" folder again without changing its files.'
  );
}

const VERIFIER_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
const VERIFIER_LENGTH = 64;
const STATE_LENGTH = 16;

export interface LoginAttempt {
  authorizeUrl: string;
  verifier: string;
  state: string;
  redirectUri: string;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  message?: string;
  hint?: string;
}

export function randomUrlSafeString(length: number): string {
  const values = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(
    values,
    value => VERIFIER_ALPHABET[value % VERIFIER_ALPHABET.length],
  ).join('');
}

export function startLoginAttempt(redirectUri: string): LoginAttempt {
  const verifier = randomUrlSafeString(VERIFIER_LENGTH);
  const state = randomUrlSafeString(STATE_LENGTH);
  const parameters = new URLSearchParams({
    response_type: 'code',
    client_id: MAL_CLIENT_ID,
    state,
    redirect_uri: redirectUri,
    code_challenge: verifier,
    code_challenge_method: 'plain',
  });
  return {
    authorizeUrl: `${AUTHORIZE_URL}?${parameters}`,
    verifier,
    state,
    redirectUri,
  };
}

export function authorizationCodeFrom(
  returnedUrl: string,
  attempt: LoginAttempt,
): string {
  const parameters = new URL(returnedUrl).searchParams;
  const code = parameters.get('code');
  if (!code || parameters.get('state') !== attempt.state) {
    throw new Error(
      'MyAnimeList did not return a usable login code. Please try to connect again.',
    );
  }
  return code;
}

async function requestTokens(
  fields: Record<string, string>,
  fetchFunction: typeof fetch,
  now: number,
): Promise<Tokens> {
  const response = await fetchFunction(TOKEN_URL, {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({client_id: MAL_CLIENT_ID, ...fields}),
  });
  const payload = (await response.json().catch(() => ({}))) as TokenResponse;
  if (
    !response.ok ||
    !payload.access_token ||
    !payload.refresh_token ||
    !payload.expires_in
  ) {
    throw new MalRequestError(
      response.status,
      payload.message ?? payload.hint ?? payload.error ?? 'no token returned',
    );
  }
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresAt: now + payload.expires_in * 1000,
  };
}

export function exchangeCodeForTokens(
  code: string,
  attempt: LoginAttempt,
  fetchFunction: typeof fetch,
  now: number,
): Promise<Tokens> {
  return requestTokens(
    {
      grant_type: 'authorization_code',
      code,
      code_verifier: attempt.verifier,
      redirect_uri: attempt.redirectUri,
    },
    fetchFunction,
    now,
  );
}

export function refreshTokens(
  refreshToken: string,
  fetchFunction: typeof fetch,
  now: number,
): Promise<Tokens> {
  return requestTokens(
    {grant_type: 'refresh_token', refresh_token: refreshToken},
    fetchFunction,
    now,
  );
}
