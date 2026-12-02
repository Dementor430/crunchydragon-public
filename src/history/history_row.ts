export interface EpisodeInfo {
  seriesId: string;
  seriesTitle: string;
  seriesSlug: string;
  identifier: string;
  episodeLabel: string;
  episodeNumber: number | null;
  airDate: string;
  durationMs: number;
}

export interface HistoryRow {
  rowId: string;
  datePlayed: string;
  playheadSeconds: number;
  fullyWatched: boolean;
  episode: EpisodeInfo | null;
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function numberOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function parseEpisodeInfo(metadata: unknown): EpisodeInfo | null {
  if (!isObject(metadata)) {
    return null;
  }
  const seriesId = textOf(metadata.series_id);
  const identifier = textOf(metadata.identifier);
  const airDate = textOf(metadata.episode_air_date).slice(0, 10);
  if (!seriesId || !identifier || !/^\d{4}-\d{2}-\d{2}$/.test(airDate)) {
    return null;
  }
  return {
    seriesId,
    seriesTitle: textOf(metadata.series_title),
    seriesSlug: textOf(metadata.series_slug_title),
    identifier,
    episodeLabel: textOf(metadata.episode),
    episodeNumber:
      typeof metadata.episode_number === 'number'
        ? metadata.episode_number
        : null,
    airDate,
    durationMs: numberOf(metadata.duration_ms),
  };
}

export function parseHistoryRow(raw: unknown): HistoryRow | null {
  if (!isObject(raw)) {
    return null;
  }
  const rowId = textOf(raw.id);
  if (!rowId) {
    return null;
  }
  const panel = isObject(raw.panel) ? raw.panel : {};
  return {
    rowId,
    datePlayed: textOf(raw.date_played),
    playheadSeconds: numberOf(raw.playhead),
    fullyWatched: raw.fully_watched === true,
    episode: parseEpisodeInfo(panel.episode_metadata),
  };
}

export function parseHistoryRows(rawRows: unknown): HistoryRow[] {
  if (!Array.isArray(rawRows)) {
    return [];
  }
  return rawRows
    .map(parseHistoryRow)
    .filter((row): row is HistoryRow => row !== null);
}
