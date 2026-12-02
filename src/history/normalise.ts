import {HistoryRow} from './history_row';

export const WATCHED_FRACTION = 0.85;

export interface Series {
  seriesId: string;
  title: string;
  slug: string;
}

export interface Episode {
  identifier: string;
  seriesId: string;
  episodeLabel: string;
  episodeNumber: number | null;
  airDate: string;
  watched: boolean;
  firstPlayed: string;
  lastPlayed: string;
}

export interface NormalisedHistory {
  series: Series[];
  episodes: Episode[];
  rowsWithoutEpisodeData: number;
}

export function isWatched(row: HistoryRow): boolean {
  if (row.fullyWatched) {
    return true;
  }
  const durationSeconds = (row.episode?.durationMs ?? 0) / 1000;
  return (
    durationSeconds > 0 &&
    row.playheadSeconds >= WATCHED_FRACTION * durationSeconds
  );
}

function earlier(first: string, second: string): string {
  if (!first || !second) {
    return first || second;
  }
  return first < second ? first : second;
}

function later(first: string, second: string): string {
  return first > second ? first : second;
}

export function normaliseHistory(rows: HistoryRow[]): NormalisedHistory {
  const seriesById = new Map<string, Series>();
  const episodesByIdentifier = new Map<string, Episode>();
  let rowsWithoutEpisodeData = 0;

  for (const row of rows) {
    const info = row.episode;
    if (!info) {
      rowsWithoutEpisodeData += 1;
      continue;
    }
    if (!seriesById.has(info.seriesId)) {
      seriesById.set(info.seriesId, {
        seriesId: info.seriesId,
        title: info.seriesTitle,
        slug: info.seriesSlug,
      });
    }
    const known = episodesByIdentifier.get(info.identifier);
    if (!known) {
      episodesByIdentifier.set(info.identifier, {
        identifier: info.identifier,
        seriesId: info.seriesId,
        episodeLabel: info.episodeLabel,
        episodeNumber: info.episodeNumber,
        airDate: info.airDate,
        watched: isWatched(row),
        firstPlayed: row.datePlayed,
        lastPlayed: row.datePlayed,
      });
      continue;
    }
    known.watched = known.watched || isWatched(row);
    known.firstPlayed = earlier(known.firstPlayed, row.datePlayed);
    known.lastPlayed = later(known.lastPlayed, row.datePlayed);
  }

  return {
    series: [...seriesById.values()],
    episodes: [...episodesByIdentifier.values()],
    rowsWithoutEpisodeData,
  };
}
