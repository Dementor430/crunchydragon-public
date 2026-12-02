import {describe, expect, it, vi} from 'vitest';
import {API_URL, createMalClient, formFieldsFor} from '../src/mal/client';
import {
  AUTHORIZE_URL,
  MAL_CLIENT_ID,
  TOKEN_URL,
  authorizationCodeFrom,
  exchangeCodeForTokens,
  startLoginAttempt,
} from '../src/mal/oauth';
import {
  MalBlockedError,
  MalRequestError,
  ReconnectRequiredError,
  TokenStore,
  Tokens,
} from '../src/mal/types';

const NOW = 1_800_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const REDIRECT = 'https://lamnnmppfjplhgghinjhkjiacbfbdikh.chromiumapp.org/';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {status});
}

function memoryTokenStore(
  initial: Tokens | null,
): TokenStore & {current: Tokens | null} {
  const store = {
    current: initial,
    load: async () => store.current,
    save: async (tokens: Tokens) => {
      store.current = tokens;
    },
    clear: async () => {
      store.current = null;
    },
  };
  return store;
}

const validTokens: Tokens = {
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  expiresAt: NOW + 20 * DAY_MS,
};

const freshTokenPayload = {
  access_token: 'access-2',
  refresh_token: 'refresh-2',
  expires_in: 2_592_000,
};

type FetchMock = ReturnType<typeof vi.fn>;

function clientWith(fetchMock: FetchMock, tokens: Tokens | null = validTokens) {
  const tokenStore = memoryTokenStore(tokens);
  const client = createMalClient({
    fetch: fetchMock as unknown as typeof fetch,
    tokenStore,
    now: () => NOW,
  });
  return {client, tokenStore};
}

function callOf(fetchMock: FetchMock, index: number) {
  const [url, init] = fetchMock.mock.calls[index] as [string, RequestInit];
  return {
    url,
    method: init.method,
    headers: init.headers as Record<string, string>,
    body: init.body ? Object.fromEntries(init.body as URLSearchParams) : null,
  };
}

describe('MAL login', () => {
  it('builds an authorization-code request with a plain PKCE challenge and no secret', () => {
    const attempt = startLoginAttempt(REDIRECT);
    const url = new URL(attempt.authorizeUrl);
    expect(`${url.origin}${url.pathname}`).toBe(AUTHORIZE_URL);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: MAL_CLIENT_ID,
      state: attempt.state,
      redirect_uri: REDIRECT,
      code_challenge: attempt.verifier,
      code_challenge_method: 'plain',
    });
    expect(attempt.verifier).toMatch(/^[A-Za-z0-9\-._~]{64}$/);
  });

  it('accepts the returned code only together with the state it sent', () => {
    const attempt = startLoginAttempt(REDIRECT);
    expect(
      authorizationCodeFrom(
        `${REDIRECT}?code=abc&state=${attempt.state}`,
        attempt,
      ),
    ).toBe('abc');
    expect(() =>
      authorizationCodeFrom(`${REDIRECT}?code=abc&state=other`, attempt),
    ).toThrow();
    expect(() =>
      authorizationCodeFrom(`${REDIRECT}?error=access_denied`, attempt),
    ).toThrow();
  });

  it('exchanges the code at the MAL token address and computes the expiry time', async () => {
    const attempt = startLoginAttempt(REDIRECT);
    const fetchMock = vi.fn(async () => json(freshTokenPayload));
    const tokens = await exchangeCodeForTokens(
      'the-code',
      attempt,
      fetchMock as unknown as typeof fetch,
      NOW,
    );
    const call = callOf(fetchMock, 0);
    expect(call.url).toBe(TOKEN_URL);
    expect(call.body).toEqual({
      client_id: MAL_CLIENT_ID,
      grant_type: 'authorization_code',
      code: 'the-code',
      code_verifier: attempt.verifier,
      redirect_uri: REDIRECT,
    });
    expect(tokens).toEqual({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
      expiresAt: NOW + 2_592_000_000,
    });
  });
});

describe('MAL client', () => {
  it('sends the access token only to the MAL API', async () => {
    const fetchMock = vi.fn(async () => json({name: 'someone'}));
    const {client} = clientWith(fetchMock);
    expect(await client.readUserName()).toBe('someone');
    const call = callOf(fetchMock, 0);
    expect(call.url).toBe(`${API_URL}/users/@me`);
    expect(call.headers.Authorization).toBe('Bearer access-1');
  });

  it('asks to reconnect when no tokens are stored', async () => {
    const fetchMock = vi.fn();
    const {client} = clientWith(fetchMock, null);
    await expect(client.readUserName()).rejects.toThrow(ReconnectRequiredError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refreshes a token that is about to expire before using it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(freshTokenPayload))
      .mockResolvedValueOnce(json({name: 'someone'}));
    const {client, tokenStore} = clientWith(fetchMock, {
      ...validTokens,
      expiresAt: NOW + 1000,
    });
    await client.readUserName();
    expect(callOf(fetchMock, 0).url).toBe(TOKEN_URL);
    expect(callOf(fetchMock, 0).body).toEqual({
      client_id: MAL_CLIENT_ID,
      grant_type: 'refresh_token',
      refresh_token: 'refresh-1',
    });
    expect(callOf(fetchMock, 1).headers.Authorization).toBe('Bearer access-2');
    expect(tokenStore.current?.refreshToken).toBe('refresh-2');
  });

  it('refreshes once and repeats the request when MAL answers 401', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({error: 'invalid_token'}, 401))
      .mockResolvedValueOnce(json(freshTokenPayload))
      .mockResolvedValueOnce(json({name: 'someone'}));
    const {client} = clientWith(fetchMock);
    expect(await client.readUserName()).toBe('someone');
    expect(callOf(fetchMock, 2).headers.Authorization).toBe('Bearer access-2');
  });

  it('forgets the tokens and asks to reconnect when the refresh is rejected', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({error: 'invalid_token'}, 401))
      .mockResolvedValueOnce(json({error: 'invalid_grant'}, 400));
    const {client, tokenStore} = clientWith(fetchMock);
    await expect(client.readUserName()).rejects.toThrow(ReconnectRequiredError);
    expect(tokenStore.current).toBeNull();
  });

  it('keeps the tokens when the refresh fails because MAL is down', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({error: 'invalid_token'}, 401))
      .mockResolvedValueOnce(json({}, 503));
    const {client, tokenStore} = clientWith(fetchMock);
    await expect(client.readUserName()).rejects.toThrow(MalRequestError);
    expect(tokenStore.current).toEqual(validTokens);
  });

  it('reads the whole list page by page', async () => {
    const item = (id: number) => ({
      node: {id, title: `Anime ${id}`, num_episodes: 12},
      list_status: {status: 'watching', num_episodes_watched: 3, score: 8},
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        json({data: [item(1), item(2)], paging: {next: 'https://x'}}),
      )
      .mockResolvedValueOnce(
        json({
          data: [
            {
              node: {id: 3, title: 'Anime 3', num_episodes: 0},
              list_status: {
                status: 'completed',
                num_episodes_watched: 24,
                start_date: '2024-01-05',
                finish_date: '2024-03-01',
              },
            },
          ],
          paging: {},
        }),
      );
    const {client} = clientWith(fetchMock);
    const list = await client.readAnimeList();

    const firstUrl = new URL(callOf(fetchMock, 0).url);
    expect(firstUrl.pathname).toBe('/v2/users/@me/animelist');
    expect(firstUrl.searchParams.get('nsfw')).toBe('true');
    expect(firstUrl.searchParams.get('offset')).toBe('0');
    expect(firstUrl.searchParams.get('fields')).toContain('list_status');
    expect(firstUrl.searchParams.get('fields')).toContain('num_episodes');
    expect(new URL(callOf(fetchMock, 1).url).searchParams.get('offset')).toBe(
      '1000',
    );
    expect(list).toHaveLength(3);
    expect(list[0]).toEqual({
      malId: 1,
      title: 'Anime 1',
      episodeTotal: 12,
      status: 'watching',
      watchedEpisodes: 3,
      startDate: null,
      finishDate: null,
    });
    expect(list[2]).toMatchObject({
      episodeTotal: null,
      startDate: '2024-01-05',
      finishDate: '2024-03-01',
    });
    expect(JSON.stringify(list)).not.toContain('score');
  });

  it('fails instead of returning a partial list when a page or an entry is unreadable', async () => {
    const withoutData = clientWith(vi.fn(async () => json({paging: {}})));
    await expect(withoutData.client.readAnimeList()).rejects.toThrow(
      MalRequestError,
    );
    const unknownStatus = clientWith(
      vi.fn(async () =>
        json({
          data: [
            {node: {id: 5, title: 'X'}, list_status: {status: 'rewatching'}},
          ],
          paging: {},
        }),
      ),
    );
    await expect(unknownStatus.client.readAnimeList()).rejects.toThrow(
      /cannot read/,
    );
  });

  it('keeps the tokens when the refresh itself is blocked', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({error: 'invalid_token'}, 401))
      .mockResolvedValueOnce(json({}, 403));
    const {client, tokenStore} = clientWith(fetchMock);
    await expect(client.readUserName()).rejects.toThrow(MalRequestError);
    expect(tokenStore.current).toEqual(validTokens);
  });

  it('does not follow redirects with the access token', async () => {
    const fetchMock = vi.fn(async () => json({name: 'someone'}));
    const {client} = clientWith(fetchMock);
    await client.readUserName();
    expect(
      (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].redirect,
    ).toBe('error');
  });

  it('reports a gateway error page as unavailable, not as a block', async () => {
    const {client} = clientWith(
      vi.fn(
        async () => new Response('<html>Bad gateway</html>', {status: 502}),
      ),
    );
    const failure = client.updateEntry(1, {watchedEpisodes: 1});
    await expect(failure).rejects.toThrow(MalRequestError);
    await expect(failure).rejects.not.toThrow(MalBlockedError);
  });

  it('updates an entry with PUT and only the changed fields', async () => {
    const fetchMock = vi.fn(async () => json({status: 'watching'}));
    const {client} = clientWith(fetchMock);
    await client.updateEntry(52991, {
      watchedEpisodes: 7,
      startDate: '2025-01-02',
    });
    const call = callOf(fetchMock, 0);
    expect(call.method).toBe('PUT');
    expect(call.url).toBe(`${API_URL}/anime/52991/my_list_status`);
    expect(call.headers['Content-Type']).toBe(
      'application/x-www-form-urlencoded',
    );
    expect(call.body).toEqual({
      num_watched_episodes: '7',
      start_date: '2025-01-02',
    });
  });

  it('never sends a score, even when one is smuggled into a change', () => {
    const fields = formFieldsFor({
      watchedEpisodes: 3,
      status: 'watching',
      finishDate: '2025-01-02',
      score: 10,
    } as never);
    expect([...fields.keys()].sort()).toEqual([
      'finish_date',
      'num_watched_episodes',
      'status',
    ]);
  });

  it('sends nothing for an empty change', async () => {
    const fetchMock = vi.fn();
    const {client} = clientWith(fetchMock);
    await client.updateEntry(1, {});
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a non-JSON body',
      new Response('<html>Request blocked</html>', {status: 200}),
    ],
    ['a "Request blocked" message', json({message: 'Request blocked'}, 200)],
    ['HTTP 403', json({error: 'forbidden'}, 403)],
  ])('treats %s as a block', async (_name, response) => {
    const {client} = clientWith(vi.fn(async () => response));
    await expect(client.updateEntry(1, {watchedEpisodes: 1})).rejects.toThrow(
      MalBlockedError,
    );
  });

  it('reports other failures with status and message', async () => {
    const {client} = clientWith(
      vi.fn(async () =>
        json({error: 'not_found', message: 'anime not found'}, 404),
      ),
    );
    await expect(client.updateEntry(1, {watchedEpisodes: 1})).rejects.toThrow(
      /HTTP 404: anime not found/,
    );
  });
});
