import {describe, expect, it, vi} from 'vitest';
import {
  AniListError,
  buildSearchRequest,
  createAniListSearch,
  parseSearchResponse,
} from '../src/lookup/anilist';

function media(overrides: Record<string, unknown> = {}) {
  return {
    idMal: 52991,
    format: 'TV',
    episodes: 28,
    startDate: {year: 2023, month: 9, day: 29},
    endDate: {year: 2024, month: 3, day: 22},
    title: {romaji: 'Sousou no Frieren', english: 'Frieren', native: null},
    synonyms: ['Frieren at the Funeral'],
    ...overrides,
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {status, headers});
}

function bodyFor(terms: string[]) {
  const data: Record<string, unknown> = {};
  terms.forEach((_, index) => {
    data[`search${index}`] = {media: [media({idMal: index + 1})]};
  });
  return {data};
}

function sentTerms(call: unknown[]): string[] {
  const request = JSON.parse((call[1] as RequestInit).body as string);
  return Object.values(request.variables);
}

describe('buildSearchRequest', () => {
  it('asks for every term through a Page alias, which tolerates terms without a match', () => {
    const {query, variables} = buildSearchRequest(['dr stone', 'horimiya']);
    expect(query).toContain('search0: Page(');
    expect(query).toContain('search1: Page(');
    expect(query).toContain('media(search: $term1, type: ANIME)');
    expect(query).not.toMatch(/\bMedia\(/);
    expect(variables).toEqual({term0: 'dr stone', term1: 'horimiya'});
  });
});

describe('parseSearchResponse', () => {
  it('returns MAL ID, format, episode count, dates and all titles', () => {
    const results = parseSearchResponse(['frieren'], {
      data: {search0: {media: [media()]}},
    });
    expect(results.get('frieren')).toEqual([
      {
        malId: 52991,
        format: 'TV',
        episodeCount: 28,
        startDate: '2023-09-29',
        endDate: '2024-03-22',
        titles: ['Sousou no Frieren', 'Frieren', 'Frieren at the Funeral'],
      },
    ]);
  });

  it('leaves out entries that have no MAL ID', () => {
    const results = parseSearchResponse(['x'], {
      data: {search0: {media: [media({idMal: null})]}},
    });
    expect(results.get('x')).toEqual([]);
  });

  it('treats an incomplete date as unknown', () => {
    const results = parseSearchResponse(['x'], {
      data: {
        search0: {
          media: [
            media({
              startDate: {year: 2027, month: 4, day: null},
              endDate: null,
              format: null,
              episodes: null,
            }),
          ],
        },
      },
    });
    expect(results.get('x')?.[0]).toMatchObject({
      startDate: null,
      endDate: null,
      format: 'UNKNOWN',
      episodeCount: null,
    });
  });

  it('gives an empty list for a term without results', () => {
    const results = parseSearchResponse(['a', 'b'], {
      data: {search0: {media: []}},
    });
    expect(results.get('a')).toEqual([]);
    expect(results.get('b')).toEqual([]);
  });
});

describe('createAniListSearch', () => {
  it('sends many searches per request and paces requests by the rate limit header', async () => {
    const terms = Array.from({length: 30}, (_, index) => `term ${index}`);
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const request = JSON.parse(init!.body as string);
      return jsonResponse(bodyFor(Object.values(request.variables)), 200, {
        'X-RateLimit-Limit': '30',
        'X-RateLimit-Remaining': '29',
      });
    });
    const wait = vi.fn(async () => {});
    const search = createAniListSearch({
      fetch: fetchMock as typeof fetch,
      wait,
    });

    const results = await search(terms);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentTerms(fetchMock.mock.calls[0]!)).toHaveLength(24);
    expect(sentTerms(fetchMock.mock.calls[1]!)).toHaveLength(6);
    expect(fetchMock.mock.calls[0]![0]).toBe('https://graphql.anilist.co');
    expect(wait).toHaveBeenCalledTimes(1);
    expect(wait).toHaveBeenCalledWith(2000);
    expect(results.size).toBe(30);
  });

  it('waits for Retry-After and tries again when AniList answers 429', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, 429, {'Retry-After': '30'}))
      .mockResolvedValueOnce(jsonResponse(bodyFor(['a'])));
    const wait = vi.fn(async () => {});
    const search = createAniListSearch({
      fetch: fetchMock as typeof fetch,
      wait,
    });

    const results = await search(['a']);

    expect(wait).toHaveBeenCalledWith(31_000);
    expect(results.get('a')).toHaveLength(1);
  });

  it('reports an error answer instead of returning empty results', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({errors: [{message: 'Max query complexity'}]}, 400),
    );
    const search = createAniListSearch({
      fetch: fetchMock as typeof fetch,
      wait: async () => {},
    });
    await expect(search(['a'])).rejects.toThrow(AniListError);
    await expect(search(['a'])).rejects.toThrow(/HTTP 400.*complexity/);
  });

  it('sends each distinct term once', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(bodyFor(['a', 'b'])));
    const search = createAniListSearch({
      fetch: fetchMock as typeof fetch,
      wait: async () => {},
    });
    await search(['a', 'b', 'a']);
    expect(sentTerms(fetchMock.mock.calls[0]!)).toEqual(['a', 'b']);
  });
});
