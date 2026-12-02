import {CollectedHistory, EMPTY_COLLECTION} from '../capture/collected_history';
import {LookupCache} from '../lookup/series_lookup';
import {TokenStore, Tokens} from '../mal/types';

const TOKENS_KEY = 'malTokens';
const ACTIVE_PROFILE_KEY = 'activeProfileId';
const LOOKUP_CACHE_KEY = 'lookupCache';
const HISTORY_KEY_PREFIX = 'history:';
const DECLINED_KEY_PREFIX = 'declined:';

async function read<T>(key: string): Promise<T | undefined> {
  const stored = await chrome.storage.local.get(key);
  return stored[key] as T | undefined;
}

function write(key: string, value: unknown): Promise<void> {
  return chrome.storage.local.set({[key]: value});
}

export const tokenStore: TokenStore = {
  load: async () => (await read<Tokens>(TOKENS_KEY)) ?? null,
  save: tokens => write(TOKENS_KEY, tokens),
  clear: () => chrome.storage.local.remove(TOKENS_KEY),
};

export async function loadHistory(
  profileId: string,
): Promise<CollectedHistory> {
  const stored = await read<CollectedHistory>(HISTORY_KEY_PREFIX + profileId);
  return stored ?? EMPTY_COLLECTION;
}

export async function saveHistory(
  profileId: string,
  collected: CollectedHistory,
): Promise<void> {
  await chrome.storage.local.set({
    [HISTORY_KEY_PREFIX + profileId]: collected,
    [ACTIVE_PROFILE_KEY]: profileId,
  });
}

export async function loadActiveHistory(): Promise<CollectedHistory> {
  const profileId = await read<string>(ACTIVE_PROFILE_KEY);
  return profileId ? loadHistory(profileId) : EMPTY_COLLECTION;
}

export async function forgetCollectedData(): Promise<void> {
  const everything = await chrome.storage.local.get(null);
  const collectedKeys = Object.keys(everything).filter(
    key =>
      key.startsWith(HISTORY_KEY_PREFIX) ||
      key === ACTIVE_PROFILE_KEY ||
      key === LOOKUP_CACHE_KEY,
  );
  await chrome.storage.local.remove(collectedKeys);
}

export async function loadLookupCache(): Promise<LookupCache> {
  return (await read<LookupCache>(LOOKUP_CACHE_KEY)) ?? {};
}

export function saveLookupCache(cache: LookupCache): Promise<void> {
  return write(LOOKUP_CACHE_KEY, cache);
}

export async function loadDeclined(malUserName: string): Promise<number[]> {
  return (await read<number[]>(DECLINED_KEY_PREFIX + malUserName)) ?? [];
}

export function saveDeclined(
  malUserName: string,
  malIds: number[],
): Promise<void> {
  return write(DECLINED_KEY_PREFIX + malUserName, [...new Set(malIds)]);
}

export function onStorageChanged(listener: () => void): void {
  chrome.storage.local.onChanged.addListener(listener);
}
