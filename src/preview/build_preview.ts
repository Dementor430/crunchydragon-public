import {
  CollectedHistory,
  isCollectedToTheEnd,
} from '../capture/collected_history';
import {normaliseHistory} from '../history/normalise';
import {SearchSource} from '../lookup/candidate';
import {LookupCache, lookUpSeries} from '../lookup/series_lookup';
import {MalListEntry} from '../mal/types';
import {todayIsoDate} from '../match/dates';
import {
  UnmatchedEpisode,
  UnmatchedReason,
  matchEpisodes,
} from '../match/matcher';
import {PlanRow, planChanges} from '../plan/planner';

export interface SkippedGroup {
  seriesTitle: string;
  reason: UnmatchedReason;
  watchedEpisodeLabels: string[];
}

export interface Preview {
  rows: PlanRow[];
  skipped: SkippedGroup[];
  unfinishedEpisodesNotPlaced: number;
  rowsWithoutEpisodeData: number;
  collectedToTheEnd: boolean;
  episodesInHistory: number;
  seriesInHistory: number;
  lookupCache: LookupCache;
}

export interface PreviewInputs {
  collected: CollectedHistory;
  lookupCache: LookupCache;
  search: SearchSource;
  malList: MalListEntry[];
  declinedMalIds: number[];
  now: Date;
}

function groupSkipped(unmatched: UnmatchedEpisode[]): SkippedGroup[] {
  const groups = new Map<string, SkippedGroup>();
  for (const episode of unmatched.filter(found => found.watched)) {
    const key = `${episode.seriesId}|${episode.reason}`;
    const group = groups.get(key) ?? {
      seriesTitle: episode.seriesTitle,
      reason: episode.reason,
      watchedEpisodeLabels: [],
    };
    group.watchedEpisodeLabels.push(episode.episodeLabel || episode.airDate);
    groups.set(key, group);
  }
  return [...groups.values()].sort((first, second) =>
    first.seriesTitle.localeCompare(second.seriesTitle),
  );
}

export async function buildPreview(inputs: PreviewInputs): Promise<Preview> {
  const history = normaliseHistory(inputs.collected.rows);
  const lookup = await lookUpSeries(
    history.series,
    inputs.lookupCache,
    inputs.search,
    inputs.now.getTime(),
  );
  const matched = matchEpisodes(
    history,
    lookup.candidates,
    todayIsoDate(inputs.now),
  );
  return {
    rows: planChanges(matched.entries, inputs.malList, inputs.declinedMalIds),
    skipped: groupSkipped(matched.unmatched),
    unfinishedEpisodesNotPlaced: matched.unmatched.filter(
      episode => !episode.watched,
    ).length,
    rowsWithoutEpisodeData: history.rowsWithoutEpisodeData,
    collectedToTheEnd: isCollectedToTheEnd(inputs.collected),
    episodesInHistory: history.episodes.length,
    seriesInHistory: history.series.length,
    lookupCache: lookup.cache,
  };
}
