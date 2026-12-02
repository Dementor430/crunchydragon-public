import {beforeAll, describe, expect, it} from 'vitest';
import {HistoryRow} from '../src/history/history_row';
import {NormalisedHistory, normaliseHistory} from '../src/history/normalise';
import {loadHistoryFixture, recordedFixturesExist} from './fixture_loader';

function row(
  overrides: Partial<HistoryRow> & {identifier?: string},
): HistoryRow {
  const identifier = overrides.identifier ?? 'SERIES|S1|E1';
  return {
    rowId: `row-${Math.random()}`,
    datePlayed: '2025-03-01T10:00:00Z',
    playheadSeconds: 0,
    fullyWatched: false,
    episode: {
      seriesId: 'SERIES',
      seriesTitle: 'A Show',
      seriesSlug: 'a-show',
      identifier,
      episodeLabel: '1',
      episodeNumber: 1,
      airDate: '2024-01-07',
      durationMs: 1_400_000,
    },
    ...overrides,
  };
}

describe('normaliseHistory', () => {
  it('counts an episode as watched when Crunchyroll says it was fully watched', () => {
    const {episodes} = normaliseHistory([row({fullyWatched: true})]);
    expect(episodes[0]?.watched).toBe(true);
  });

  it('counts an episode as watched from 85% of its duration', () => {
    const atThreshold = normaliseHistory([row({playheadSeconds: 1190})]);
    const justBelow = normaliseHistory([row({playheadSeconds: 1189})]);
    expect(atThreshold.episodes[0]?.watched).toBe(true);
    expect(justBelow.episodes[0]?.watched).toBe(false);
  });

  it('does not count an episode with unknown duration as watched by playhead', () => {
    const base = row({playheadSeconds: 5000});
    const {episodes} = normaliseHistory([
      {...base, episode: {...base.episode!, durationMs: 0}},
    ]);
    expect(episodes[0]?.watched).toBe(false);
  });

  it('merges language versions that share an identifier', () => {
    const {episodes} = normaliseHistory([
      row({datePlayed: '2025-05-02T08:00:00Z', fullyWatched: false}),
      row({datePlayed: '2025-01-10T20:00:00Z', fullyWatched: true}),
      row({datePlayed: '2025-03-01T10:00:00Z'}),
    ]);
    expect(episodes).toHaveLength(1);
    expect(episodes[0]).toMatchObject({
      watched: true,
      firstPlayed: '2025-01-10T20:00:00Z',
      lastPlayed: '2025-05-02T08:00:00Z',
    });
  });

  it('counts rows without episode data and does not process them', () => {
    const result = normaliseHistory([row({}), row({episode: null})]);
    expect(result.rowsWithoutEpisodeData).toBe(1);
    expect(result.episodes).toHaveLength(1);
  });

  it('keeps series ID, title and URL name', () => {
    const {series} = normaliseHistory([row({})]);
    expect(series).toEqual([
      {seriesId: 'SERIES', title: 'A Show', slug: 'a-show'},
    ]);
  });
});

describe.skipIf(!recordedFixturesExist)(
  'normaliseHistory on the recorded fixtures',
  () => {
    let english: NormalisedHistory;
    let german: NormalisedHistory;
    beforeAll(() => {
      english = normaliseHistory(loadHistoryFixture('en'));
      german = normaliseHistory(loadHistoryFixture('de'));
    });

    it('finds 229 series and 1,808 episodes, of which 1,629 are watched', () => {
      expect(english.series).toHaveLength(229);
      expect(english.episodes).toHaveLength(1808);
      expect(english.episodes.filter(episode => episode.watched)).toHaveLength(
        1629,
      );
      expect(english.rowsWithoutEpisodeData).toBe(46);
    });

    it('gives the same episode identifiers for the German and English site language', () => {
      const identifiers = (history: typeof english) =>
        history.episodes.map(episode => episode.identifier).sort();
      expect(identifiers(german)).toEqual(identifiers(english));
    });

    it('gives the same URL names whatever the site language is', () => {
      const slugs = (history: typeof english) =>
        history.series.map(series => series.slug).sort();
      expect(slugs(german)).toEqual(slugs(english));
    });
  },
);
