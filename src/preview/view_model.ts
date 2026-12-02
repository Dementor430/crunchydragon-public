import {MalListEntry, MalStatus} from '../mal/types';
import {UnmatchedReason} from '../match/matcher';
import {ApplyOutcome} from '../plan/apply';
import {PlanRow} from '../plan/planner';

const STATUS_LABELS: Record<MalStatus, string> = {
  watching: 'Watching',
  completed: 'Completed',
  on_hold: 'On hold',
  dropped: 'Dropped',
  plan_to_watch: 'Plan to watch',
};

const REASON_LABELS: Record<UnmatchedReason, string> = {
  no_match: 'No MyAnimeList entry found for this show',
  no_air_date_window: 'No season of this show aired when these episodes did',
  ambiguous: 'Several MyAnimeList entries fit equally well',
  overflow: 'The matching entry is already full (extra or recap episode)',
};

function episodesOf(count: number, total: number | null): string {
  return `${count} / ${total ?? '?'}`;
}

export function describeCurrent(
  current: MalListEntry | null,
  episodeTotal: number | null,
): string {
  if (!current) {
    return 'Not on your list';
  }
  return `${STATUS_LABELS[current.status]} · ${episodesOf(current.watchedEpisodes, episodeTotal)}`;
}

export function describeProposed(row: PlanRow): string {
  const status = row.change.status ?? row.current?.status ?? 'watching';
  const count = row.change.watchedEpisodes ?? row.current?.watchedEpisodes ?? 0;
  const parts = [
    `${STATUS_LABELS[status]} · ${episodesOf(count, row.episodeTotal)}`,
  ];
  if (row.change.startDate) {
    parts.push(`started ${row.change.startDate}`);
  }
  if (row.change.finishDate) {
    parts.push(`finished ${row.change.finishDate}`);
  }
  return parts.join(' · ');
}

export function describeReason(reason: UnmatchedReason): string {
  return REASON_LABELS[reason];
}

export function describeOutcome(outcome: ApplyOutcome): string {
  return outcome.state === 'applied' ? 'Updated' : outcome.message;
}

export function declinedAfterReview(
  previouslyDeclined: number[],
  rows: Array<{malId: number; ticked: boolean}>,
): number[] {
  const shown = new Set(rows.map(row => row.malId));
  const unticked = rows.filter(row => !row.ticked).map(row => row.malId);
  const stillDeclined = previouslyDeclined.filter(malId => !shown.has(malId));
  return [...new Set([...stillDeclined, ...unticked])];
}
