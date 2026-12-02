import {readFileSync} from 'node:fs';
import {beforeAll, describe, expect, it} from 'vitest';
import {CollectedHistory} from '../src/capture/collected_history';
import {normaliseHistory} from '../src/history/normalise';
import {AnimeCandidate} from '../src/lookup/candidate';
import {LookupCache} from '../src/lookup/series_lookup';
import {EntryChange, MalListEntry} from '../src/mal/types';
import {applyRows} from '../src/plan/apply';
import {safetyViolation} from '../src/plan/planner';
import {Preview, buildPreview} from '../src/preview/build_preview';
import {
  declinedAfterReview,
  describeCurrent,
  describeProposed,
  describeReason,
} from '../src/preview/view_model';
import {
  candidatesPath,
  loadHistoryFixture,
  recordedFixturesExist,
} from './fixture_loader';

const NOW = new Date('2026-11-18T12:00:00Z');

let recordedCandidates: Record<string, AnimeCandidate[]> = {};
let collected: CollectedHistory;

function loadRecordedCapture(): void {
  recordedCandidates = JSON.parse(readFileSync(candidatesPath('en'), 'utf8'));
  collected = {
    rows: loadHistoryFixture('en'),
    newestPlayedInRun: '2026-11-18T00:18:46Z',
    oldestPlayedInRun: '2024-08-03T15:42:42Z',
    cursorOfNextPageInRun: null,
    completeUpTo: '2026-11-18T00:18:46Z',
  };
}

function recordedLookupCache(): LookupCache {
  const cache: LookupCache = {};
  for (const series of normaliseHistory(collected.rows).series) {
    cache[series.seriesId] = {
      fetchedAt: NOW.getTime(),
      title: series.title,
      slug: series.slug,
      candidates: recordedCandidates[series.seriesId] ?? [],
    };
  }
  return cache;
}

function previewAgainst(
  malList: MalListEntry[],
  declined: number[] = [],
): Promise<Preview> {
  return buildPreview({
    collected,
    lookupCache: recordedLookupCache(),
    search: async () => {
      throw new Error('the recorded lookups should cover every series');
    },
    malList,
    declinedMalIds: declined,
    now: NOW,
  });
}

class FakeMyAnimeList {
  readonly entries = new Map<number, MalListEntry>();
  private readonly totals = new Map<number, number | null>();

  constructor() {
    for (const candidate of Object.values(recordedCandidates).flat()) {
      this.totals.set(candidate.malId, candidate.episodeCount);
    }
  }

  list(): MalListEntry[] {
    return [...this.entries.values()];
  }

  readAnimeList = async (): Promise<MalListEntry[]> => this.list();

  updateEntry = async (malId: number, change: EntryChange): Promise<void> => {
    const known = this.entries.get(malId) ?? {
      malId,
      title: `Anime ${malId}`,
      episodeTotal: this.totals.get(malId) ?? null,
      status: 'watching' as const,
      watchedEpisodes: 0,
      startDate: null,
      finishDate: null,
    };
    this.entries.set(malId, {
      ...known,
      watchedEpisodes: change.watchedEpisodes ?? known.watchedEpisodes,
      status: change.status ?? known.status,
      startDate: change.startDate ?? known.startDate,
      finishDate: change.finishDate ?? known.finishDate,
    });
  };
}

describe.skipIf(!recordedFixturesExist)(
  'preview of the recorded history against an empty MyAnimeList',
  () => {
    beforeAll(loadRecordedCapture);

    it('proposes one safe row per entry with a finished episode and lists what was skipped', async () => {
      const preview = await previewAgainst([]);
      expect(preview.seriesInHistory).toBe(229);
      expect(preview.episodesInHistory).toBe(1808);
      expect(preview.rowsWithoutEpisodeData).toBe(46);
      expect(preview.collectedToTheEnd).toBe(true);
      expect(preview.rows.length).toBe(174);
      expect(new Set(preview.rows.map(row => row.malId)).size).toBe(
        preview.rows.length,
      );
      for (const row of preview.rows) {
        expect(safetyViolation(row)).toBeNull();
        expect(row.change.watchedEpisodes).toBeGreaterThan(0);
      }
      const frieren = preview.rows.find(row => row.malId === 52991);
      expect(frieren?.change).toMatchObject({
        watchedEpisodes: 28,
        status: 'completed',
      });
      expect(preview.skipped.length).toBeGreaterThan(0);
      for (const group of preview.skipped) {
        expect(group.watchedEpisodeLabels.length).toBeGreaterThan(0);
      }
    });

    it('proposes nothing more after every row was applied', async () => {
      const myAnimeList = new FakeMyAnimeList();
      const first = await previewAgainst(myAnimeList.list());
      const outcomes = await applyRows(first.rows, {
        client: myAnimeList,
        wait: async () => {},
      });
      expect(outcomes.every(outcome => outcome.state === 'applied')).toBe(true);
      const second = await previewAgainst(myAnimeList.list());
      expect(second.rows).toEqual([]);
    });

    it('shows only the rows that were not applied on the next run, and keeps them unticked when declined', async () => {
      const myAnimeList = new FakeMyAnimeList();
      const first = await previewAgainst([]);
      const [declinedRow, ...applied] = first.rows;
      await applyRows(applied, {client: myAnimeList, wait: async () => {}});
      const second = await previewAgainst(myAnimeList.list(), [
        declinedRow!.malId,
      ]);
      expect(second.rows.map(row => row.malId)).toEqual([declinedRow!.malId]);
      expect(second.rows[0]?.declined).toBe(true);
    });

    it('keeps hand-made entries: higher counts, scores and completed states are not touched', async () => {
      const byHand: MalListEntry = {
        malId: 52991,
        title: 'Sousou no Frieren',
        episodeTotal: 28,
        status: 'completed',
        watchedEpisodes: 28,
        startDate: '2023-10-01',
        finishDate: '2024-03-23',
      };
      const preview = await previewAgainst([byHand]);
      expect(preview.rows.find(row => row.malId === 52991)).toBeUndefined();
    });
  },
);

describe('preview texts', () => {
  const row = {
    malId: 1,
    title: 'T',
    malUrl: '',
    episodeTotal: 12,
    current: null,
    change: {
      watchedEpisodes: 12,
      status: 'completed' as const,
      startDate: '2025-01-01',
      finishDate: '2025-02-01',
    },
    declined: false,
  };

  it('describes the current and the proposed state', () => {
    expect(describeCurrent(null, 12)).toBe('Not on your list');
    expect(
      describeCurrent(
        {
          malId: 1,
          title: 'T',
          episodeTotal: null,
          status: 'on_hold',
          watchedEpisodes: 3,
          startDate: null,
          finishDate: null,
        },
        null,
      ),
    ).toBe('On hold · 3 / ?');
    expect(describeProposed(row)).toBe(
      'Completed · 12 / 12 · started 2025-01-01 · finished 2025-02-01',
    );
  });

  it('has a text for every reason', () => {
    for (const reason of [
      'no_match',
      'no_air_date_window',
      'ambiguous',
      'overflow',
    ] as const) {
      expect(describeReason(reason).length).toBeGreaterThan(10);
    }
  });

  it('remembers unticked rows as declined and forgets rows that were ticked again', () => {
    expect(
      declinedAfterReview(
        [1, 2, 99],
        [
          {malId: 1, ticked: true},
          {malId: 2, ticked: false},
          {malId: 3, ticked: false},
        ],
      ).sort(),
    ).toEqual([2, 3, 99]);
  });
});
