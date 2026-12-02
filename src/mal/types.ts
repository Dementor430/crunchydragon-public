export type MalStatus =
  'watching' | 'completed' | 'on_hold' | 'dropped' | 'plan_to_watch';

export interface MalListEntry {
  malId: number;
  title: string;
  episodeTotal: number | null;
  status: MalStatus;
  watchedEpisodes: number;
  startDate: string | null;
  finishDate: string | null;
}

export interface EntryChange {
  watchedEpisodes?: number;
  status?: MalStatus;
  startDate?: string;
  finishDate?: string;
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface TokenStore {
  load(): Promise<Tokens | null>;
  save(tokens: Tokens): Promise<void>;
  clear(): Promise<void>;
}

export class ReconnectRequiredError extends Error {
  constructor() {
    super('MyAnimeList needs to be connected again.');
  }
}

export class MalBlockedError extends Error {
  constructor() {
    super('MyAnimeList blocked the request. Wait a while before trying again.');
  }
}

export class MalRequestError extends Error {
  constructor(
    readonly status: number,
    detail: string,
  ) {
    super(`MyAnimeList answered HTTP ${status}${detail ? `: ${detail}` : ''}`);
  }
}
