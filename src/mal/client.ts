import {refreshTokens} from './oauth';
import {
  EntryChange,
  MalBlockedError,
  MalListEntry,
  MalRequestError,
  MalStatus,
  ReconnectRequiredError,
  TokenStore,
  Tokens,
} from './types';

export const API_URL = 'https://api.myanimelist.net/v2';

const LIST_PAGE_SIZE = 1000;
const LIST_FIELDS =
  'list_status{status,num_episodes_watched,start_date,finish_date},num_episodes';
const REFRESH_WHEN_EXPIRING_WITHIN_MS = 24 * 60 * 60 * 1000;
const BLOCKED_MARKER = /request blocked/i;
const STATUSES: readonly MalStatus[] = [
  'watching',
  'completed',
  'on_hold',
  'dropped',
  'plan_to_watch',
];

export interface MalEnvironment {
  fetch: typeof fetch;
  tokenStore: TokenStore;
  now: () => number;
}

export interface MalClient {
  readUserName(): Promise<string>;
  readAnimeList(): Promise<MalListEntry[]>;
  updateEntry(malId: number, change: EntryChange): Promise<void>;
}

interface RawListItem {
  node?: {id?: number; title?: string; num_episodes?: number};
  list_status?: {
    status?: string;
    num_episodes_watched?: number;
    start_date?: string;
    finish_date?: string;
  };
}

interface RawListPage {
  data?: RawListItem[];
  paging?: {next?: string};
}

function toListEntry(item: RawListItem): MalListEntry {
  const status = item.list_status?.status as MalStatus;
  if (!item.node?.id || !STATUSES.includes(status)) {
    throw new MalRequestError(
      200,
      'the anime list contains an entry that CrunchyDragon cannot read',
    );
  }
  return {
    malId: item.node.id,
    title: item.node.title ?? `MAL entry ${item.node.id}`,
    episodeTotal: item.node.num_episodes ? item.node.num_episodes : null,
    status,
    watchedEpisodes: item.list_status?.num_episodes_watched ?? 0,
    startDate: item.list_status?.start_date || null,
    finishDate: item.list_status?.finish_date || null,
  };
}

export function formFieldsFor(change: EntryChange): URLSearchParams {
  const fields = new URLSearchParams();
  if (change.watchedEpisodes !== undefined) {
    fields.set('num_watched_episodes', String(change.watchedEpisodes));
  }
  if (change.status !== undefined) {
    fields.set('status', change.status);
  }
  if (change.startDate !== undefined) {
    fields.set('start_date', change.startDate);
  }
  if (change.finishDate !== undefined) {
    fields.set('finish_date', change.finishDate);
  }
  return fields;
}

export function createMalClient(environment: MalEnvironment): MalClient {
  async function refreshed(tokens: Tokens): Promise<Tokens> {
    try {
      const fresh = await refreshTokens(
        tokens.refreshToken,
        environment.fetch,
        environment.now(),
      );
      await environment.tokenStore.save(fresh);
      return fresh;
    } catch (error) {
      const rejected =
        error instanceof MalRequestError &&
        (error.status === 400 || error.status === 401);
      if (rejected) {
        await environment.tokenStore.clear();
        throw new ReconnectRequiredError();
      }
      throw error;
    }
  }

  async function currentTokens(): Promise<Tokens> {
    const tokens = await environment.tokenStore.load();
    if (!tokens) {
      throw new ReconnectRequiredError();
    }
    const expiresSoon =
      tokens.expiresAt - environment.now() < REFRESH_WHEN_EXPIRING_WITHIN_MS;
    return expiresSoon ? refreshed(tokens) : tokens;
  }

  function send(
    tokens: Tokens,
    method: string,
    path: string,
    form?: URLSearchParams,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${tokens.accessToken}`,
    };
    if (form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }
    return environment.fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: form,
      redirect: 'error',
    });
  }

  async function request(
    method: string,
    path: string,
    form?: URLSearchParams,
  ): Promise<unknown> {
    let tokens = await currentTokens();
    let response = await send(tokens, method, path, form);
    if (response.status === 401) {
      tokens = await refreshed(tokens);
      response = await send(tokens, method, path, form);
      if (response.status === 401) {
        await environment.tokenStore.clear();
        throw new ReconnectRequiredError();
      }
    }
    const text = await response.text();
    if (response.status >= 500) {
      throw new MalRequestError(
        response.status,
        'MyAnimeList is not available',
      );
    }
    if (BLOCKED_MARKER.test(text) || response.status === 403) {
      throw new MalBlockedError();
    }
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new MalBlockedError();
    }
    if (!response.ok) {
      const error = payload as {message?: string; error?: string} | null;
      throw new MalRequestError(
        response.status,
        error?.message || error?.error || '',
      );
    }
    return payload;
  }

  return {
    async readUserName() {
      const user = (await request('GET', '/users/@me')) as {name?: string};
      if (!user.name) {
        throw new MalRequestError(200, 'no user name returned');
      }
      return user.name;
    },

    async readAnimeList() {
      const entries: MalListEntry[] = [];
      for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
        const query = new URLSearchParams({
          fields: LIST_FIELDS,
          nsfw: 'true',
          limit: String(LIST_PAGE_SIZE),
          offset: String(offset),
        });
        const page = (await request(
          'GET',
          `/users/@me/animelist?${query}`,
        )) as RawListPage;
        const items = page.data;
        if (!Array.isArray(items)) {
          throw new MalRequestError(200, 'the anime list could not be read');
        }
        entries.push(...items.map(toListEntry));
        if (items.length === 0 || !page.paging?.next) {
          return entries;
        }
      }
    },

    async updateEntry(malId, change) {
      const form = formFieldsFor(change);
      if ([...form.keys()].length === 0) {
        return;
      }
      await request('PUT', `/anime/${malId}/my_list_status`, form);
    },
  };
}
