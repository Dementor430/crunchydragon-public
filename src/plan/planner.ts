import {EntryChange, MalListEntry, MalStatus} from '../mal/types';
import {EntryMatch} from '../match/matcher';

export interface PlanRow {
  malId: number;
  title: string;
  malUrl: string;
  episodeTotal: number | null;
  current: MalListEntry | null;
  change: EntryChange;
  declined: boolean;
}

export type DateOfTimestamp = (isoTimestamp: string) => string;

export function localDateOf(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function proposedCount(
  match: EntryMatch,
  current: MalListEntry | null,
  episodeTotal: number | null,
): number {
  const currentCount = current?.watchedEpisodes ?? 0;
  const matchedCount =
    episodeTotal === null
      ? match.watchedEpisodes
      : Math.min(match.watchedEpisodes, episodeTotal);
  return Math.max(currentCount, matchedCount);
}

function proposedStatus(
  current: MalListEntry | null,
  count: number,
  episodeTotal: number | null,
): MalStatus {
  if (current?.status === 'completed') {
    return 'completed';
  }
  if (episodeTotal !== null && count >= episodeTotal) {
    return 'completed';
  }
  if (current?.status === 'dropped' || current?.status === 'on_hold') {
    return current.status;
  }
  return 'watching';
}

function planRowFor(
  match: EntryMatch,
  current: MalListEntry | null,
  dateOf: DateOfTimestamp,
): PlanRow | null {
  if (match.watchedEpisodes === 0) {
    return null;
  }
  const episodeTotal = current?.episodeTotal ?? match.episodeTotal;
  const count = proposedCount(match, current, episodeTotal);
  const status = proposedStatus(current, count, episodeTotal);
  const historyCoversProgress = match.watchedEpisodes >= count;

  const change: EntryChange = {};
  if (count !== (current?.watchedEpisodes ?? 0)) {
    change.watchedEpisodes = count;
  }
  if (status !== current?.status) {
    change.status = status;
  }
  if (!current?.startDate && historyCoversProgress && match.firstPlayed) {
    change.startDate = dateOf(match.firstPlayed);
  }
  if (
    !current?.finishDate &&
    historyCoversProgress &&
    status === 'completed' &&
    match.lastPlayed
  ) {
    change.finishDate = dateOf(match.lastPlayed);
  }
  if (Object.keys(change).length === 0) {
    return null;
  }
  return {
    malId: match.malId,
    title: current?.title ?? match.title,
    malUrl: `https://myanimelist.net/anime/${match.malId}`,
    episodeTotal,
    current,
    change,
    declined: false,
  };
}

export function planChanges(
  matches: EntryMatch[],
  malList: MalListEntry[],
  declinedMalIds: number[],
  dateOf: DateOfTimestamp = localDateOf,
): PlanRow[] {
  const currentById = new Map(malList.map(entry => [entry.malId, entry]));
  const rows: PlanRow[] = [];
  for (const match of matches) {
    const row = planRowFor(match, currentById.get(match.malId) ?? null, dateOf);
    if (row) {
      rows.push({...row, declined: declinedMalIds.includes(row.malId)});
    }
  }
  return rows.sort((first, second) => first.title.localeCompare(second.title));
}

function sameEntryState(
  first: MalListEntry | null,
  second: MalListEntry | null,
): boolean {
  if (first === null || second === null) {
    return first === second;
  }
  return (
    first.watchedEpisodes === second.watchedEpisodes &&
    first.status === second.status &&
    first.episodeTotal === second.episodeTotal &&
    first.startDate === second.startDate &&
    first.finishDate === second.finishDate
  );
}

export function rowsChangedOnMal(
  rows: PlanRow[],
  freshMalList: MalListEntry[],
): Set<number> {
  const freshById = new Map(freshMalList.map(entry => [entry.malId, entry]));
  const changed = rows.filter(
    row => !sameEntryState(row.current, freshById.get(row.malId) ?? null),
  );
  return new Set(changed.map(row => row.malId));
}

export function safetyViolation(row: PlanRow): string | null {
  const {change, current, episodeTotal} = row;
  const currentCount = current?.watchedEpisodes ?? 0;
  const count = change.watchedEpisodes ?? currentCount;
  if ('score' in change) {
    return 'a change must never contain a score';
  }
  if (count < currentCount) {
    return 'a change must never lower an episode count';
  }
  if (episodeTotal !== null && count > episodeTotal) {
    return 'a change must never exceed the number of episodes';
  }
  if (
    current?.status === 'completed' &&
    change.status !== undefined &&
    change.status !== 'completed'
  ) {
    return 'a change must never downgrade a completed entry';
  }
  if (
    change.status === 'completed' &&
    (episodeTotal === null || count < episodeTotal)
  ) {
    return 'an entry is completed only when every episode was watched';
  }
  if (current?.startDate && change.startDate !== undefined) {
    return 'a change must never replace an existing start date';
  }
  if (current?.finishDate && change.finishDate !== undefined) {
    return 'a change must never replace an existing finish date';
  }
  return null;
}
