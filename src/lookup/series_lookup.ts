import {Series} from '../history/normalise';
import {englishNameFromSlug, isRelated} from '../match/relatedness';
import {AnimeCandidate, SearchSource} from './candidate';

export const CACHE_LIFETIME_MS = 3 * 24 * 60 * 60 * 1000;

const TITLE_SEPARATOR = /\s+[-–—|]\s+|:\s+/;
const LEADING_ARTICLES = ['the', 'a', 'an'];
const SHORTEST_USEFUL_SEARCH_TERM = 3;

export interface CachedLookup {
  fetchedAt: number;
  title: string;
  slug: string;
  candidates: AnimeCandidate[];
}

export type LookupCache = Record<string, CachedLookup>;

export type CandidatesBySeries = Record<string, AnimeCandidate[]>;

function uniqueUsefulTerms(terms: string[], exclude: string[] = []): string[] {
  const trimmed = terms.map(term => term.trim());
  return [...new Set(trimmed)].filter(
    term =>
      term.length >= SHORTEST_USEFUL_SEARCH_TERM && !exclude.includes(term),
  );
}

export function searchTermsFor(series: Series): string[] {
  return uniqueUsefulTerms([englishNameFromSlug(series.slug), series.title]);
}

function leadingWords(name: string): string {
  const words = name.split(/\s+/);
  const wordCount = LEADING_ARTICLES.includes(words[0]?.toLowerCase() ?? '')
    ? 3
    : 2;
  return words.slice(0, wordCount).join(' ');
}

export function shortenedSearchTermsFor(series: Series): string[] {
  const slugName = englishNameFromSlug(series.slug);
  return uniqueUsefulTerms(
    [
      series.title.split(TITLE_SEPARATOR)[0] ?? '',
      leadingWords(slugName),
      leadingWords(series.title),
    ],
    searchTermsFor(series),
  );
}

function isFresh(
  cached: CachedLookup | undefined,
  series: Series,
  now: number,
): boolean {
  return (
    cached !== undefined &&
    now - cached.fetchedAt < CACHE_LIFETIME_MS &&
    cached.title === series.title &&
    cached.slug === series.slug
  );
}

function mergeByMalId(lists: AnimeCandidate[][]): AnimeCandidate[] {
  const merged = new Map<number, AnimeCandidate>();
  for (const candidate of lists.flat()) {
    if (!merged.has(candidate.malId)) {
      merged.set(candidate.malId, candidate);
    }
  }
  return [...merged.values()];
}

async function searchAll(
  seriesList: Series[],
  termsFor: (series: Series) => string[],
  search: SearchSource,
): Promise<Map<string, AnimeCandidate[]>> {
  const terms = seriesList.flatMap(termsFor);
  const found =
    terms.length > 0
      ? await search(terms)
      : new Map<string, AnimeCandidate[]>();
  const bySeries = new Map<string, AnimeCandidate[]>();
  for (const series of seriesList) {
    bySeries.set(
      series.seriesId,
      mergeByMalId(termsFor(series).map(term => found.get(term) ?? [])),
    );
  }
  return bySeries;
}

export async function lookUpSeries(
  seriesList: Series[],
  cache: LookupCache,
  search: SearchSource,
  now: number,
): Promise<{candidates: CandidatesBySeries; cache: LookupCache}> {
  const missing = seriesList.filter(
    series => !isFresh(cache[series.seriesId], series, now),
  );
  const byFullName = await searchAll(missing, searchTermsFor, search);
  const withoutRelatedCandidate = missing.filter(
    series =>
      !(byFullName.get(series.seriesId) ?? []).some(candidate =>
        isRelated(series, candidate),
      ),
  );
  const byShortenedName = await searchAll(
    withoutRelatedCandidate,
    shortenedSearchTermsFor,
    search,
  );

  const updatedCache: LookupCache = {...cache};
  for (const series of missing) {
    updatedCache[series.seriesId] = {
      fetchedAt: now,
      title: series.title,
      slug: series.slug,
      candidates: mergeByMalId([
        byFullName.get(series.seriesId) ?? [],
        byShortenedName.get(series.seriesId) ?? [],
      ]),
    };
  }
  const candidates: CandidatesBySeries = {};
  for (const series of seriesList) {
    candidates[series.seriesId] =
      updatedCache[series.seriesId]?.candidates ?? [];
  }
  return {candidates, cache: updatedCache};
}
