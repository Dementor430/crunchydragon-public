import {describe, expect, it, vi} from 'vitest';
import {Series} from '../src/history/normalise';
import {AnimeCandidate, SearchSource} from '../src/lookup/candidate';
import {
  CACHE_LIFETIME_MS,
  lookUpSeries,
  searchTermsFor,
  shortenedSearchTermsFor,
} from '../src/lookup/series_lookup';

const NOW = 1_800_000_000_000;

function candidate(malId: number, title: string): AnimeCandidate {
  return {
    malId,
    format: 'TV',
    episodeCount: 12,
    startDate: '2024-01-01',
    endDate: '2024-03-20',
    titles: [title],
  };
}

function searchReturning(
  resultsByTerm: Record<string, AnimeCandidate[]>,
): SearchSource & ReturnType<typeof vi.fn> {
  return vi.fn(async (terms: string[]) => {
    return new Map(terms.map(term => [term, resultsByTerm[term] ?? []]));
  }) as SearchSource & ReturnType<typeof vi.fn>;
}

const spider: Series = {
  seriesId: 'SPIDER',
  title: "So I'm a Spider, So What?",
  slug: 'so-im-a-spider-so-what',
};

const yamada: Series = {
  seriesId: 'YAMADA',
  title: 'Yamada-kun and the Seven Witches',
  slug: 'yamada-kun-and-the-seven-witches',
};

describe('search terms', () => {
  it('searches the English name from the URL name first, then the displayed title', () => {
    expect(searchTermsFor(spider)).toEqual([
      'so im a spider so what',
      "So I'm a Spider, So What?",
    ]);
  });

  it('shortens a name to the part before a separator and to its leading words', () => {
    expect(
      shortenedSearchTermsFor({
        seriesId: 'X',
        title: 'OKITSURA - Okinawa de Suki ni Nattako',
        slug: 'okitsura---okinawa-de-suki-ni-nattako',
      }),
    ).toEqual(['OKITSURA', 'okitsura okinawa', 'OKITSURA -']);
    expect(shortenedSearchTermsFor(yamada)).toEqual([
      'yamada kun',
      'Yamada-kun and',
    ]);
  });
});

describe('lookUpSeries', () => {
  it('merges the results of both search terms by MAL ID', async () => {
    const search = searchReturning({
      'so im a spider so what': [candidate(1, "So I'm a Spider, So What?")],
      "So I'm a Spider, So What?": [
        candidate(1, "So I'm a Spider, So What?"),
        candidate(2, "So I'm a Spider, So What? Specials"),
      ],
    });
    const {candidates} = await lookUpSeries([spider], {}, search, NOW);
    expect(candidates.SPIDER?.map(c => c.malId)).toEqual([1, 2]);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('searches again with a shortened name when no result is related to the series', async () => {
    const search = searchReturning({
      'yamada kun': [
        candidate(28677, 'Yamada and the Seven Witches'),
        candidate(53126, 'My Love Story with Yamada-kun at Lv999'),
      ],
    });
    const {candidates} = await lookUpSeries([yamada], {}, search, NOW);
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1]![0]).toEqual(['yamada kun', 'Yamada-kun and']);
    expect(candidates.YAMADA?.map(c => c.malId)).toContain(28677);
  });

  it('does not ask again for a series that was looked up recently', async () => {
    const search = searchReturning({
      'so im a spider so what': [candidate(1, "So I'm a Spider, So What?")],
    });
    const first = await lookUpSeries([spider], {}, search, NOW);
    const second = await lookUpSeries(
      [spider],
      first.cache,
      search,
      NOW + 1000,
    );
    expect(search).toHaveBeenCalledTimes(1);
    expect(second.candidates).toEqual(first.candidates);
  });

  it('looks a series up again when the cached result is old or the site language changed', async () => {
    const search = searchReturning({
      'so im a spider so what': [candidate(1, "So I'm a Spider, So What?")],
    });
    const first = await lookUpSeries([spider], {}, search, NOW);
    await lookUpSeries([spider], first.cache, search, NOW + CACHE_LIFETIME_MS);
    expect(search).toHaveBeenCalledTimes(2);
    const german = {...spider, title: 'Ich bin eine Spinne, na und?'};
    await lookUpSeries([german], first.cache, search, NOW + 1000);
    expect(search).toHaveBeenCalledTimes(3);
  });
});
