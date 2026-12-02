import {readFileSync} from 'node:fs';
import {beforeAll, describe, expect, it} from 'vitest';
import {
  Episode,
  NormalisedHistory,
  normaliseHistory,
} from '../src/history/normalise';
import {AnimeCandidate} from '../src/lookup/candidate';
import {CandidatesBySeries} from '../src/lookup/series_lookup';
import {MatchResult, matchEpisodes} from '../src/match/matcher';
import {
  FixtureLanguage,
  candidatesPath,
  loadHistoryFixture,
  recordedFixturesExist,
} from './fixture_loader';

const TODAY = '2026-11-18';
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function daysAfter(isoDate: string, days: number): string {
  return new Date(Date.parse(isoDate) + days * MS_PER_DAY)
    .toISOString()
    .slice(0, 10);
}

function weeklyEpisodes(
  season: string,
  firstAirDate: string,
  count: number,
  firstLabel = 1,
): Episode[] {
  return Array.from({length: count}, (_, index) => ({
    identifier: `SHOW|${season}|E${index + 1}`,
    seriesId: 'SHOW',
    episodeLabel: String(firstLabel + index),
    episodeNumber: firstLabel + index,
    airDate: daysAfter(firstAirDate, 7 * index),
    watched: true,
    firstPlayed: `2025-06-${String(index + 1).padStart(2, '0')}T10:00:00Z`,
    lastPlayed: `2025-06-${String(index + 1).padStart(2, '0')}T10:00:00Z`,
  }));
}

function historyOf(episodes: Episode[], title = 'A Show'): NormalisedHistory {
  return {
    series: [{seriesId: 'SHOW', title, slug: 'a-show'}],
    episodes,
    rowsWithoutEpisodeData: 0,
  };
}

function candidate(overrides: Partial<AnimeCandidate>): AnimeCandidate {
  return {
    malId: 1,
    format: 'TV',
    episodeCount: 12,
    startDate: '2024-01-07',
    endDate: '2024-03-24',
    titles: ['A Show'],
    ...overrides,
  };
}

function match(episodes: Episode[], candidates: AnimeCandidate[]): MatchResult {
  return matchEpisodes(historyOf(episodes), {SHOW: candidates}, TODAY);
}

function entry(result: MatchResult, malId: number) {
  return result.entries.find(found => found.malId === malId);
}

const firstCour = candidate({malId: 1});
const secondCour = candidate({
  malId: 2,
  startDate: '2024-07-07',
  endDate: '2024-09-22',
  titles: ['A Show Season 2'],
});

describe('matchEpisodes', () => {
  it('places each episode into the entry whose air-date window contains its air date', () => {
    const result = match(
      [
        ...weeklyEpisodes('S1', '2024-01-07', 12),
        ...weeklyEpisodes('S2', '2024-07-07', 12, 13),
      ],
      [firstCour, secondCour],
    );
    expect(entry(result, 1)?.watchedEpisodes).toBe(12);
    expect(entry(result, 2)?.watchedEpisodes).toBe(12);
    expect(result.unmatched).toEqual([]);
  });

  it('counts position inside an entry by matched episodes, not by the Crunchyroll episode number', () => {
    const result = match(weeklyEpisodes('S2', '2024-07-07', 5, 25), [
      firstCour,
      secondCour,
    ]);
    expect(entry(result, 2)?.watchedEpisodes).toBe(5);
    expect(entry(result, 1)).toBeUndefined();
  });

  it('accepts an air date a few days outside the window', () => {
    const [episode] = weeklyEpisodes('S1', '2024-01-03', 1);
    expect(entry(match([episode!], [firstCour]), 1)?.placedEpisodes).toBe(1);
  });

  it('prefers a TV entry over an ONA, film, OVA or special in the same window', () => {
    const result = match(weeklyEpisodes('S1', '2024-01-07', 3), [
      candidate({malId: 9, format: 'ONA', titles: ['A Show Mini']}),
      candidate({malId: 8, format: 'SPECIAL', titles: ['A Show Specials']}),
      firstCour,
    ]);
    expect(entry(result, 1)?.placedEpisodes).toBe(3);
    expect(result.entries).toHaveLength(1);
  });

  it('prefers the entry with the closer title when the format is the same', () => {
    const result = match(weeklyEpisodes('S1', '2024-01-07', 3), [
      candidate({malId: 9, titles: ['A Show Mini']}),
      firstCour,
    ]);
    expect(entry(result, 1)?.placedEpisodes).toBe(3);
  });

  it('marks an episode ambiguous when two entries fit equally well', () => {
    const result = match(weeklyEpisodes('S1', '2024-01-07', 1), [
      candidate({malId: 1, titles: ['A Show Alpha']}),
      candidate({malId: 2, titles: ['A Show Omega']}),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.unmatched[0]?.reason).toBe('ambiguous');
  });

  it('reports no match when no lookup result is related to the series name', () => {
    const result = match(weeklyEpisodes('S1', '2024-01-07', 1), [
      candidate({titles: ['Something Else Entirely']}),
    ]);
    expect(result.unmatched[0]?.reason).toBe('no_match');
  });

  it('places a first episode that streamed up to two weeks early with the rest of its season', () => {
    const season = weeklyEpisodes('S1', '2024-01-07', 12);
    season[0]!.airDate = '2023-12-28';
    const result = match(season, [firstCour]);
    expect(entry(result, 1)?.placedEpisodes).toBe(12);
  });

  it('places an early first episode even when it is the only one in the history', () => {
    const [premiere] = weeklyEpisodes('S1', '2023-12-28', 1);
    expect(entry(match([premiere!], [firstCour]), 1)?.placedEpisodes).toBe(1);
  });

  it('does not place an episode that predates every window by more than two weeks', () => {
    const [episode] = weeklyEpisodes('S1', '2023-12-10', 1);
    const result = match([episode!], [firstCour]);
    expect(result.unmatched[0]?.reason).toBe('no_air_date_window');
  });

  it('places a finale that aired shortly after the listed end date with the rest of its season', () => {
    const season = weeklyEpisodes('S1', '2024-01-07', 12);
    season[11]!.airDate = '2024-04-01';
    const result = match(season, [firstCour]);
    expect(entry(result, 1)?.placedEpisodes).toBe(12);
  });

  it('does not place a late episode that has no season-mates in the entry', () => {
    const [episode] = weeklyEpisodes('S9', '2024-04-01', 1);
    const result = match([episode!], [firstCour]);
    expect(result.unmatched[0]?.reason).toBe('no_air_date_window');
  });

  it('never gives an entry more episodes than it has and reports the overflow', () => {
    const season = weeklyEpisodes('S1', '2024-01-07', 12);
    const extra: Episode = {
      ...season[5]!,
      identifier: 'SHOW|EXTRA|E1',
      episodeLabel: 'EX',
      episodeNumber: null,
    };
    const result = match([...season, extra], [firstCour]);
    expect(entry(result, 1)?.placedEpisodes).toBe(12);
    expect(entry(result, 1)?.watchedEpisodes).toBe(12);
    expect(result.unmatched).toHaveLength(1);
    expect(result.unmatched[0]).toMatchObject({
      identifier: 'SHOW|EXTRA|E1',
      reason: 'overflow',
    });
  });

  it('treats an entry without an end date as still airing', () => {
    const airing = candidate({startDate: '2026-10-02', endDate: null});
    const result = match(weeklyEpisodes('S1', '2026-10-02', 6), [airing]);
    expect(entry(result, 1)?.placedEpisodes).toBe(6);
  });

  it('counts only watched episodes and takes play dates from them', () => {
    const season = weeklyEpisodes('S1', '2024-01-07', 4);
    season[3]!.watched = false;
    const result = match(season, [firstCour]);
    expect(entry(result, 1)).toMatchObject({
      placedEpisodes: 4,
      watchedEpisodes: 3,
      firstPlayed: '2025-06-01T10:00:00Z',
      lastPlayed: '2025-06-03T10:00:00Z',
      episodeTotal: 12,
    });
  });
});

function matchFixture(language: FixtureLanguage) {
  const history = normaliseHistory(loadHistoryFixture(language));
  const candidates: CandidatesBySeries = JSON.parse(
    readFileSync(candidatesPath(language), 'utf8'),
  );
  return {history, result: matchEpisodes(history, candidates, TODAY)};
}

function placedShare(history: NormalisedHistory, result: MatchResult): number {
  const placed = result.entries.reduce(
    (sum, found) => sum + found.placedEpisodes,
    0,
  );
  return placed / history.episodes.length;
}

describe.skipIf(!recordedFixturesExist)(
  'matchEpisodes on the recorded English history with AniList lookups',
  () => {
    let history: NormalisedHistory;
    let result: MatchResult;
    beforeAll(() => {
      ({history, result} = matchFixture('en'));
    });

    it('places at least 98% of the distinct episodes', () => {
      expect(placedShare(history, result)).toBeGreaterThanOrEqual(0.98);
    });

    it('accounts for every episode exactly once', () => {
      const placed = result.entries.reduce(
        (sum, found) => sum + found.placedEpisodes,
        0,
      );
      expect(placed + result.unmatched.length).toBe(history.episodes.length);
    });

    it('gives no entry more episodes than it has', () => {
      const over = result.entries.filter(
        found =>
          found.episodeTotal !== null &&
          found.placedEpisodes > found.episodeTotal,
      );
      expect(over).toEqual([]);
    });

    it.each([
      ['Apothecary Diaries season 1', 54492, 24],
      ['Apothecary Diaries episodes 25 to 48', 58514, 24],
      ['Let This Grieving Soul Retire, first part', 58172, 13],
      ['Let This Grieving Soul Retire, second part', 60619, 11],
      ['Dr. Stone New World', 48549, 11],
      ['Dr. Stone New World Part 2', 55644, 11],
      ['Spy x Family', 50265, 12],
      ['Spy x Family Part 2', 50602, 13],
      ['Spy x Family Season 2 (episodes 26 to 37)', 53887, 12],
      ['Horimiya', 42897, 13],
      ['Horimiya: Piece', 54856, 13],
    ])('%s fills MAL entry %i with %i episodes', (_name, malId, episodes) => {
      expect(entry(result, malId)?.placedEpisodes).toBe(episodes);
    });
  },
);

describe.skipIf(!recordedFixturesExist)(
  'matchEpisodes on the recorded German history with AniList lookups',
  () => {
    let history: NormalisedHistory;
    let result: MatchResult;
    beforeAll(() => {
      ({history, result} = matchFixture('de'));
    });

    it('places at least 98% of the distinct episodes', () => {
      expect(placedShare(history, result)).toBeGreaterThanOrEqual(0.98);
    });

    it('gives no entry more episodes than it has', () => {
      const over = result.entries.filter(
        found =>
          found.episodeTotal !== null &&
          found.placedEpisodes > found.episodeTotal,
      );
      expect(over).toEqual([]);
    });
  },
);
