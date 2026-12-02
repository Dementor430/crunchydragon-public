import {
  AnimeCandidate,
  AnimeFormat,
  CandidatesBySearchTerm,
  SearchSource,
} from './candidate';

const ENDPOINT = 'https://graphql.anilist.co';
const SEARCHES_PER_REQUEST = 24;
const RESULTS_PER_SEARCH = 25;
const DEFAULT_REQUESTS_PER_MINUTE = 30;
const DEFAULT_RETRY_AFTER_SECONDS = 60;
const MAX_ATTEMPTS_PER_REQUEST = 4;
const KNOWN_FORMATS: readonly AnimeFormat[] = [
  'TV',
  'TV_SHORT',
  'ONA',
  'MOVIE',
  'OVA',
  'SPECIAL',
  'MUSIC',
];
const MEDIA_FIELDS = `
  idMal
  format
  episodes
  startDate { year month day }
  endDate { year month day }
  title { romaji english native }
  synonyms
`;

interface FuzzyDate {
  year: number | null;
  month: number | null;
  day: number | null;
}

interface AniListMedia {
  idMal: number | null;
  format: string | null;
  episodes: number | null;
  startDate: FuzzyDate | null;
  endDate: FuzzyDate | null;
  title: {
    romaji: string | null;
    english: string | null;
    native: string | null;
  } | null;
  synonyms: string[] | null;
}

interface AniListResponseBody {
  data?: Record<string, {media: AniListMedia[]} | null> | null;
  errors?: Array<{message: string}>;
}

export interface AniListEnvironment {
  fetch: typeof fetch;
  wait: (milliseconds: number) => Promise<void>;
  onProgress?: (searchesDone: number, searchesTotal: number) => void;
}

export class AniListError extends Error {}

function isoDate(date: FuzzyDate | null): string | null {
  if (!date?.year || !date.month || !date.day) {
    return null;
  }
  const month = String(date.month).padStart(2, '0');
  const day = String(date.day).padStart(2, '0');
  return `${date.year}-${month}-${day}`;
}

function formatOf(media: AniListMedia): AnimeFormat {
  const format = media.format as AnimeFormat;
  return KNOWN_FORMATS.includes(format) ? format : 'UNKNOWN';
}

function titlesOf(media: AniListMedia): string[] {
  const names = [
    media.title?.romaji,
    media.title?.english,
    media.title?.native,
    ...(media.synonyms ?? []),
  ];
  return names.filter((name): name is string => Boolean(name));
}

function toCandidate(media: AniListMedia): AnimeCandidate | null {
  if (!media.idMal) {
    return null;
  }
  return {
    malId: media.idMal,
    format: formatOf(media),
    episodeCount: media.episodes,
    startDate: isoDate(media.startDate),
    endDate: isoDate(media.endDate),
    titles: titlesOf(media),
  };
}

export function buildSearchRequest(searchTerms: string[]): {
  query: string;
  variables: Record<string, string>;
} {
  const parameters = searchTerms.map((_, index) => `$term${index}: String`);
  const searches = searchTerms.map(
    (_, index) =>
      `search${index}: Page(perPage: ${RESULTS_PER_SEARCH}) { media(search: $term${index}, type: ANIME) { ${MEDIA_FIELDS} } }`,
  );
  const variables: Record<string, string> = {};
  searchTerms.forEach((term, index) => {
    variables[`term${index}`] = term;
  });
  return {
    query: `query (${parameters.join(', ')}) { ${searches.join(' ')} }`,
    variables,
  };
}

export function parseSearchResponse(
  searchTerms: string[],
  body: AniListResponseBody,
): CandidatesBySearchTerm {
  const results: CandidatesBySearchTerm = new Map();
  searchTerms.forEach((term, index) => {
    const media = body.data?.[`search${index}`]?.media ?? [];
    const candidates = media
      .map(toCandidate)
      .filter((candidate): candidate is AnimeCandidate => candidate !== null);
    results.set(term, candidates);
  });
  return results;
}

function headerNumber(response: Response, name: string): number | null {
  const value = Number(response.headers.get(name));
  return Number.isFinite(value) && value > 0 ? value : null;
}

async function sendBatch(
  searchTerms: string[],
  environment: AniListEnvironment,
): Promise<{results: CandidatesBySearchTerm; requestsPerMinute: number}> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS_PER_REQUEST; attempt++) {
    const response = await environment.fetch(ENDPOINT, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Accept: 'application/json'},
      body: JSON.stringify(buildSearchRequest(searchTerms)),
    });
    if (response.status === 429) {
      const retryAfterSeconds =
        headerNumber(response, 'Retry-After') ?? DEFAULT_RETRY_AFTER_SECONDS;
      await environment.wait((retryAfterSeconds + 1) * 1000);
      continue;
    }
    const body = (await response
      .json()
      .catch(() => ({}))) as AniListResponseBody;
    if (!response.ok || !body.data) {
      const reason = body.errors?.map(error => error.message).join('; ');
      throw new AniListError(
        `AniList answered HTTP ${response.status}${reason ? `: ${reason}` : ''}`,
      );
    }
    return {
      results: parseSearchResponse(searchTerms, body),
      requestsPerMinute:
        headerNumber(response, 'X-RateLimit-Limit') ??
        DEFAULT_REQUESTS_PER_MINUTE,
    };
  }
  throw new AniListError('AniList kept answering "too many requests".');
}

export function createAniListSearch(
  environment: AniListEnvironment,
): SearchSource {
  return async searchTerms => {
    const uniqueTerms = [...new Set(searchTerms)];
    const allResults: CandidatesBySearchTerm = new Map();
    for (
      let start = 0;
      start < uniqueTerms.length;
      start += SEARCHES_PER_REQUEST
    ) {
      const batch = uniqueTerms.slice(start, start + SEARCHES_PER_REQUEST);
      const {results, requestsPerMinute} = await sendBatch(batch, environment);
      results.forEach((candidates, term) => allResults.set(term, candidates));
      const done = start + batch.length;
      environment.onProgress?.(done, uniqueTerms.length);
      if (done < uniqueTerms.length) {
        await environment.wait(Math.ceil(60_000 / requestsPerMinute));
      }
    }
    return allResults;
  };
}
