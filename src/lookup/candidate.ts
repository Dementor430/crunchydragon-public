export type AnimeFormat =
  'TV' | 'TV_SHORT' | 'ONA' | 'MOVIE' | 'OVA' | 'SPECIAL' | 'MUSIC' | 'UNKNOWN';

export interface AnimeCandidate {
  malId: number;
  format: AnimeFormat;
  episodeCount: number | null;
  startDate: string | null;
  endDate: string | null;
  titles: string[];
}

export type CandidatesBySearchTerm = Map<string, AnimeCandidate[]>;

export type SearchSource = (
  searchTerms: string[],
) => Promise<CandidatesBySearchTerm>;
