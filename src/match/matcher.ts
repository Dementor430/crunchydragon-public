import {Episode, NormalisedHistory, Series} from '../history/normalise';
import {AnimeCandidate, AnimeFormat} from '../lookup/candidate';
import {CandidatesBySeries} from '../lookup/series_lookup';
import {dayNumber} from './dates';
import {RELATEDNESS_THRESHOLD, relatednessTo} from './relatedness';

export const AIR_DATE_TOLERANCE_DAYS = 4;
export const EARLY_PREMIERE_DAYS = 14;
export const LATE_FINALE_DAYS = 14;

const FORMAT_PREFERENCE: readonly AnimeFormat[] = [
  'TV',
  'TV_SHORT',
  'ONA',
  'MOVIE',
  'OVA',
  'SPECIAL',
  'MUSIC',
  'UNKNOWN',
];

export type UnmatchedReason =
  'no_match' | 'no_air_date_window' | 'ambiguous' | 'overflow';

export interface UnmatchedEpisode {
  identifier: string;
  seriesId: string;
  seriesTitle: string;
  episodeLabel: string;
  airDate: string;
  watched: boolean;
  reason: UnmatchedReason;
}

export interface EntryMatch {
  malId: number;
  title: string;
  format: AnimeFormat;
  episodeTotal: number | null;
  placedEpisodes: number;
  watchedEpisodes: number;
  firstPlayed: string | null;
  lastPlayed: string | null;
  seriesTitles: string[];
}

export interface MatchResult {
  entries: EntryMatch[];
  unmatched: UnmatchedEpisode[];
}

interface DatedCandidate {
  candidate: AnimeCandidate;
  relatedness: number;
  startDay: number;
  endDay: number;
}

function airingWindow(
  candidate: AnimeCandidate,
  today: number,
): {startDay: number; endDay: number} | null {
  if (!candidate.startDate) {
    return null;
  }
  const startDay = dayNumber(candidate.startDate);
  if (candidate.endDate) {
    return {startDay, endDay: dayNumber(candidate.endDate)};
  }
  if (candidate.episodeCount === 1) {
    return {startDay, endDay: startDay};
  }
  return {startDay, endDay: Math.max(startDay, today)};
}

function relatedDatedCandidates(
  series: Series,
  candidates: AnimeCandidate[],
  today: number,
): DatedCandidate[] {
  const related: DatedCandidate[] = [];
  for (const candidate of candidates) {
    const window = airingWindow(candidate, today);
    const relatedness = relatednessTo(series, candidate);
    if (window && relatedness >= RELATEDNESS_THRESHOLD) {
      related.push({candidate, relatedness, ...window});
    }
  }
  return related;
}

function formatRank(dated: DatedCandidate): number {
  return FORMAT_PREFERENCE.indexOf(dated.candidate.format);
}

function mostPreferredFormat(hits: DatedCandidate[]): DatedCandidate[] {
  const bestRank = Math.min(...hits.map(formatRank));
  return hits.filter(hit => formatRank(hit) === bestRank);
}

function closestTitle(hits: DatedCandidate[]): DatedCandidate[] {
  const best = Math.max(...hits.map(hit => hit.relatedness));
  return hits.filter(hit => hit.relatedness === best);
}

function onlyBestFit(hits: DatedCandidate[]): DatedCandidate | null {
  if (hits.length === 0) {
    return null;
  }
  const best = closestTitle(mostPreferredFormat(hits));
  return best.length === 1 ? best[0]! : null;
}

function seasonOf(episode: Episode): string {
  return episode.identifier.split('|').slice(0, 2).join('|');
}

function daysOutsideWindow(airDay: number, dated: DatedCandidate): number {
  return Math.max(dated.startDay - airDay, airDay - dated.endDay, 0);
}

class Placements {
  private readonly episodesByMalId = new Map<number, Episode[]>();
  private readonly candidateByMalId = new Map<number, AnimeCandidate>();
  private readonly malIdsBySeason = new Map<string, Map<number, number>>();

  place(episode: Episode, dated: DatedCandidate): void {
    const malId = dated.candidate.malId;
    this.candidateByMalId.set(malId, dated.candidate);
    this.episodesByMalId.set(malId, [
      ...(this.episodesByMalId.get(malId) ?? []),
      episode,
    ]);
    const season = seasonOf(episode);
    const counts = this.malIdsBySeason.get(season) ?? new Map<number, number>();
    counts.set(malId, (counts.get(malId) ?? 0) + 1);
    this.malIdsBySeason.set(season, counts);
  }

  episodesOfSeasonIn(episode: Episode, malId: number): number {
    return this.malIdsBySeason.get(seasonOf(episode))?.get(malId) ?? 0;
  }

  entries(): Array<{candidate: AnimeCandidate; episodes: Episode[]}> {
    return [...this.episodesByMalId.entries()].map(([malId, episodes]) => ({
      candidate: this.candidateByMalId.get(malId)!,
      episodes,
    }));
  }
}

function pickByAirDate(
  episode: Episode,
  related: DatedCandidate[],
): DatedCandidate | UnmatchedReason {
  const airDay = dayNumber(episode.airDate);
  const hits = related.filter(
    dated => daysOutsideWindow(airDay, dated) <= AIR_DATE_TOLERANCE_DAYS,
  );
  if (hits.length === 0) {
    return 'no_air_date_window';
  }
  return onlyBestFit(hits) ?? 'ambiguous';
}

function pickJustOutsideWindow(
  episode: Episode,
  related: DatedCandidate[],
  placements: Placements,
): DatedCandidate | null {
  const airDay = dayNumber(episode.airDate);
  const holdsTheSeason = (dated: DatedCandidate) =>
    placements.episodesOfSeasonIn(episode, dated.candidate.malId) > 0;
  const startsSoonAfter = (dated: DatedCandidate) =>
    dated.startDay > airDay && dated.startDay - airDay <= EARLY_PREMIERE_DAYS;
  const endedShortlyBefore = (dated: DatedCandidate) =>
    airDay > dated.endDay && airDay - dated.endDay <= LATE_FINALE_DAYS;

  const withRestOfSeason = related.filter(
    dated =>
      holdsTheSeason(dated) &&
      (startsSoonAfter(dated) || endedShortlyBefore(dated)),
  );
  if (withRestOfSeason.length > 0) {
    return onlyBestFit(withRestOfSeason);
  }
  return onlyBestFit(related.filter(startsSoonAfter));
}

function splitOverflow(
  candidate: AnimeCandidate,
  episodes: Episode[],
  today: number,
): {kept: Episode[]; overflow: Episode[]} {
  const total = candidate.episodeCount;
  if (total === null || episodes.length <= total) {
    return {kept: episodes, overflow: []};
  }
  const window = airingWindow(candidate, today)!;
  const dated: DatedCandidate = {candidate, relatedness: 1, ...window};
  const seasonSizes = new Map<string, number>();
  for (const episode of episodes) {
    const season = seasonOf(episode);
    seasonSizes.set(season, (seasonSizes.get(season) ?? 0) + 1);
  }
  const fitOrder = (episode: Episode): number[] => [
    daysOutsideWindow(dayNumber(episode.airDate), dated),
    -(seasonSizes.get(seasonOf(episode)) ?? 0),
    episode.episodeNumber === null ? 1 : 0,
    episode.watched ? 0 : 1,
    dayNumber(episode.airDate),
  ];
  const bestFitFirst = [...episodes].sort((first, second) => {
    const firstOrder = fitOrder(first);
    const secondOrder = fitOrder(second);
    const differing = firstOrder.findIndex(
      (value, index) => value !== secondOrder[index],
    );
    return differing < 0 ? 0 : firstOrder[differing]! - secondOrder[differing]!;
  });
  return {
    kept: bestFitFirst.slice(0, total),
    overflow: bestFitFirst.slice(total),
  };
}

function earliest(values: string[]): string | null {
  return values.length > 0 ? values.reduce((a, b) => (a < b ? a : b)) : null;
}

function latest(values: string[]): string | null {
  return values.length > 0 ? values.reduce((a, b) => (a > b ? a : b)) : null;
}

export function matchEpisodes(
  history: NormalisedHistory,
  candidatesBySeries: CandidatesBySeries,
  todayIso: string,
): MatchResult {
  const today = dayNumber(todayIso);
  const seriesById = new Map(history.series.map(s => [s.seriesId, s]));
  const relatedBySeries = new Map<string, DatedCandidate[]>();
  for (const series of history.series) {
    relatedBySeries.set(
      series.seriesId,
      relatedDatedCandidates(
        series,
        candidatesBySeries[series.seriesId] ?? [],
        today,
      ),
    );
  }

  const placements = new Placements();
  const unmatched: UnmatchedEpisode[] = [];
  const report = (episode: Episode, reason: UnmatchedReason) =>
    unmatched.push({
      identifier: episode.identifier,
      seriesId: episode.seriesId,
      seriesTitle: seriesById.get(episode.seriesId)?.title ?? '',
      episodeLabel: episode.episodeLabel,
      airDate: episode.airDate,
      watched: episode.watched,
      reason,
    });

  const outsideEveryWindow: Episode[] = [];
  for (const episode of history.episodes) {
    const related = relatedBySeries.get(episode.seriesId) ?? [];
    if (related.length === 0) {
      report(episode, 'no_match');
      continue;
    }
    const pick = pickByAirDate(episode, related);
    if (pick === 'no_air_date_window') {
      outsideEveryWindow.push(episode);
    } else if (typeof pick === 'string') {
      report(episode, pick);
    } else {
      placements.place(episode, pick);
    }
  }

  for (const episode of outsideEveryWindow) {
    const related = relatedBySeries.get(episode.seriesId) ?? [];
    const pick = pickJustOutsideWindow(episode, related, placements);
    if (pick) {
      placements.place(episode, pick);
    } else {
      report(episode, 'no_air_date_window');
    }
  }

  const entries: EntryMatch[] = [];
  for (const {candidate, episodes} of placements.entries()) {
    const {kept, overflow} = splitOverflow(candidate, episodes, today);
    overflow.forEach(episode => report(episode, 'overflow'));
    const watched = kept.filter(episode => episode.watched);
    entries.push({
      malId: candidate.malId,
      title: candidate.titles[0] ?? `MAL entry ${candidate.malId}`,
      format: candidate.format,
      episodeTotal: candidate.episodeCount,
      placedEpisodes: kept.length,
      watchedEpisodes: watched.length,
      firstPlayed: earliest(watched.map(e => e.firstPlayed).filter(Boolean)),
      lastPlayed: latest(watched.map(e => e.lastPlayed).filter(Boolean)),
      seriesTitles: [
        ...new Set(
          kept.map(episode => seriesById.get(episode.seriesId)?.title ?? ''),
        ),
      ],
    });
  }
  return {entries, unmatched};
}
