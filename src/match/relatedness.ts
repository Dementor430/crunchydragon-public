import {Series} from '../history/normalise';
import {AnimeCandidate} from '../lookup/candidate';
import {titleRelatedness} from './title_similarity';

export const RELATEDNESS_THRESHOLD = 0.8;

const FRANCHISE_SUFFIX = /\s+series$/i;

export function englishNameFromSlug(slug: string): string {
  return slug.replace(/-+/g, ' ').trim();
}

export function seriesNames(series: Series): string[] {
  const names = [series.title.trim(), englishNameFromSlug(series.slug)];
  const withoutFranchiseSuffix = names.map(name =>
    name.replace(FRANCHISE_SUFFIX, ''),
  );
  return [...new Set([...names, ...withoutFranchiseSuffix])].filter(Boolean);
}

export function relatednessTo(
  series: Series,
  candidate: AnimeCandidate,
): number {
  return titleRelatedness(seriesNames(series), candidate.titles);
}

export function isRelated(series: Series, candidate: AnimeCandidate): boolean {
  return relatednessTo(series, candidate) >= RELATEDNESS_THRESHOLD;
}
