import {HistoryRow, parseHistoryRows} from '../history/history_row';

const PROFILE_PATH = /^\/content\/v2\/([^/]+)\/watch-history$/;

export interface HistoryPage {
  profileId: string;
  rows: HistoryRow[];
  cursor: string | null;
  nextCursor: string | null;
  isLastPage: boolean;
}

export interface CollectedHistory {
  rows: HistoryRow[];
  newestPlayedInRun: string | null;
  oldestPlayedInRun: string | null;
  cursorOfNextPageInRun: string | null;
  completeUpTo: string | null;
}

export interface CollectionStatus {
  rowsCollected: number;
  rowsWithoutEpisodeData: number;
  endReached: boolean;
}

export const EMPTY_COLLECTION: CollectedHistory = {
  rows: [],
  newestPlayedInRun: null,
  oldestPlayedInRun: null,
  cursorOfNextPageInRun: null,
  completeUpTo: null,
};

function cursorIn(pathWithQuery: unknown): string | null {
  if (typeof pathWithQuery !== 'string' || !pathWithQuery.includes('?')) {
    return null;
  }
  const query = pathWithQuery.slice(pathWithQuery.indexOf('?'));
  return new URLSearchParams(query).get('page');
}

export function parseHistoryPage(
  path: string,
  query: string,
  body: unknown,
): HistoryPage | null {
  const profileId = PROFILE_PATH.exec(path)?.[1];
  if (!profileId || typeof body !== 'object' || body === null) {
    return null;
  }
  const {data, meta} = body as {data?: unknown; meta?: {next_page?: unknown}};
  if (!Array.isArray(data)) {
    return null;
  }
  const parameters = new URLSearchParams(query);
  const pageSize = Number(parameters.get('page_size'));
  const endsShort = pageSize > 0 && data.length < pageSize;
  const saysNoNextPage =
    typeof meta === 'object' &&
    meta !== null &&
    'next_page' in meta &&
    !meta.next_page;
  return {
    profileId,
    rows: parseHistoryRows(data),
    cursor: parameters.get('page'),
    nextCursor: cursorIn(meta?.next_page),
    isLastPage: endsShort || saysNoNextPage,
  };
}

function mergeRows(stored: HistoryRow[], incoming: HistoryRow[]): HistoryRow[] {
  const byId = new Map(stored.map(row => [row.rowId, row]));
  for (const row of incoming) {
    const known = byId.get(row.rowId);
    if (!known) {
      byId.set(row.rowId, row);
      continue;
    }
    const newer = row.datePlayed >= known.datePlayed ? row : known;
    byId.set(row.rowId, {
      ...newer,
      fullyWatched: row.fullyWatched || known.fullyWatched,
      playheadSeconds: Math.max(row.playheadSeconds, known.playheadSeconds),
    });
  }
  return [...byId.values()].sort((first, second) =>
    second.datePlayed.localeCompare(first.datePlayed),
  );
}

function playedRange(
  rows: HistoryRow[],
): {newest: string; oldest: string} | null {
  const dates = rows
    .map(row => row.datePlayed)
    .filter(Boolean)
    .sort();
  const oldest = dates[0];
  const newest = dates[dates.length - 1];
  return oldest && newest ? {newest, oldest} : null;
}

export function addPage(
  collected: CollectedHistory,
  page: HistoryPage,
): CollectedHistory {
  const rows = mergeRows(collected.rows, page.rows);
  const range = playedRange(page.rows);
  let {newestPlayedInRun, oldestPlayedInRun, completeUpTo} = collected;

  const startsRun = page.cursor === null;
  const continuesRun =
    page.cursor !== null && page.cursor === collected.cursorOfNextPageInRun;
  if (startsRun) {
    newestPlayedInRun = range?.newest ?? null;
    oldestPlayedInRun = range?.oldest ?? null;
  } else if (continuesRun) {
    oldestPlayedInRun = range?.oldest ?? oldestPlayedInRun;
  } else {
    return {...collected, rows};
  }

  const reachedStoredRows =
    completeUpTo !== null &&
    oldestPlayedInRun !== null &&
    oldestPlayedInRun <= completeUpTo;
  if (page.isLastPage || reachedStoredRows) {
    completeUpTo = newestPlayedInRun ?? completeUpTo;
  }
  return {
    rows,
    newestPlayedInRun,
    oldestPlayedInRun,
    cursorOfNextPageInRun: page.isLastPage ? null : page.nextCursor,
    completeUpTo,
  };
}

export function isCollectedToTheEnd(collected: CollectedHistory): boolean {
  if (collected.completeUpTo === null) {
    return false;
  }
  return (
    collected.newestPlayedInRun === null ||
    collected.completeUpTo >= collected.newestPlayedInRun
  );
}

export function collectionStatus(
  collected: CollectedHistory,
): CollectionStatus {
  return {
    rowsCollected: collected.rows.length,
    rowsWithoutEpisodeData: collected.rows.filter(row => row.episode === null)
      .length,
    endReached: isCollectedToTheEnd(collected),
  };
}
