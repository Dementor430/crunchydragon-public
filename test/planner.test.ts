import {describe, expect, it} from 'vitest';
import {MalListEntry} from '../src/mal/types';
import {EntryMatch} from '../src/match/matcher';
import {PlanRow, planChanges, safetyViolation} from '../src/plan/planner';

const utcDate = (timestamp: string) => timestamp.slice(0, 10);

function matched(overrides: Partial<EntryMatch> = {}): EntryMatch {
  return {
    malId: 100,
    title: 'Lookup Title',
    format: 'TV',
    episodeTotal: 12,
    placedEpisodes: 12,
    watchedEpisodes: 12,
    firstPlayed: '2025-03-01T20:00:00Z',
    lastPlayed: '2025-03-20T21:00:00Z',
    seriesTitles: ['A Show'],
    ...overrides,
  };
}

function onList(overrides: Partial<MalListEntry> = {}): MalListEntry {
  return {
    malId: 100,
    title: 'MAL Title',
    episodeTotal: 12,
    status: 'watching',
    watchedEpisodes: 0,
    startDate: null,
    finishDate: null,
    ...overrides,
  };
}

function plan(
  match: EntryMatch,
  current?: MalListEntry,
  declined: number[] = [],
) {
  return planChanges([match], current ? [current] : [], declined, utcDate);
}

function onlyRow(match: EntryMatch, current?: MalListEntry): PlanRow {
  const rows = plan(match, current);
  expect(rows).toHaveLength(1);
  return rows[0]!;
}

describe('planChanges', () => {
  it('adds a fully watched show that is not on the list as completed with dates', () => {
    const row = onlyRow(matched());
    expect(row.current).toBeNull();
    expect(row.change).toEqual({
      watchedEpisodes: 12,
      status: 'completed',
      startDate: '2025-03-01',
      finishDate: '2025-03-20',
    });
    expect(row.malUrl).toBe('https://myanimelist.net/anime/100');
  });

  it('adds a partly watched show as watching without a finish date', () => {
    const row = onlyRow(matched({watchedEpisodes: 5}));
    expect(row.change).toEqual({
      watchedEpisodes: 5,
      status: 'watching',
      startDate: '2025-03-01',
    });
  });

  it('leaves out an entry with no finished episode', () => {
    expect(
      plan(matched({watchedEpisodes: 0, firstPlayed: null, lastPlayed: null})),
    ).toEqual([]);
  });

  it('keeps an existing higher count', () => {
    const rows = plan(
      matched({watchedEpisodes: 5}),
      onList({watchedEpisodes: 9, startDate: '2024-01-01'}),
    );
    expect(rows).toEqual([]);
  });

  it('raises a lower count and moves plan-to-watch to watching', () => {
    const row = onlyRow(
      matched({watchedEpisodes: 5}),
      onList({status: 'plan_to_watch', watchedEpisodes: 0}),
    );
    expect(row.change).toMatchObject({watchedEpisodes: 5, status: 'watching'});
  });

  it('keeps a completed entry completed and proposes nothing when dates exist', () => {
    const rows = plan(
      matched({watchedEpisodes: 4}),
      onList({
        status: 'completed',
        watchedEpisodes: 12,
        startDate: '2020-01-01',
        finishDate: '2020-02-01',
      }),
    );
    expect(rows).toEqual([]);
  });

  it('never changes the status of a completed entry, even with a higher count', () => {
    const row = onlyRow(
      matched({episodeTotal: 24, watchedEpisodes: 14}),
      onList({
        status: 'completed',
        episodeTotal: 24,
        watchedEpisodes: 12,
        startDate: '2020-01-01',
        finishDate: '2020-02-01',
      }),
    );
    expect(row.change).toEqual({watchedEpisodes: 14});
  });

  it('leaves a dropped entry dropped while raising the count', () => {
    const row = onlyRow(
      matched({watchedEpisodes: 6}),
      onList({status: 'dropped', watchedEpisodes: 2, startDate: '2024-05-05'}),
    );
    expect(row.change).toEqual({watchedEpisodes: 6});
  });

  it('leaves an on-hold entry untouched when nothing new was watched', () => {
    const rows = plan(
      matched({watchedEpisodes: 3}),
      onList({status: 'on_hold', watchedEpisodes: 3, startDate: '2024-05-05'}),
    );
    expect(rows).toEqual([]);
  });

  it('completes a dropped or on-hold entry once every episode was watched', () => {
    for (const status of ['dropped', 'on_hold'] as const) {
      const row = onlyRow(matched(), onList({status, watchedEpisodes: 2}));
      expect(row.change).toMatchObject({
        watchedEpisodes: 12,
        status: 'completed',
      });
    }
  });

  it('fills dates only where MAL has none', () => {
    const row = onlyRow(
      matched(),
      onList({watchedEpisodes: 3, startDate: '2024-12-24'}),
    );
    expect(row.change).toEqual({
      watchedEpisodes: 12,
      status: 'completed',
      finishDate: '2025-03-20',
    });
  });

  it('does not derive dates when the history covers only part of the progress on MAL', () => {
    const rows = plan(
      matched({watchedEpisodes: 3}),
      onList({status: 'completed', watchedEpisodes: 12}),
    );
    expect(rows).toEqual([]);
  });

  it('uses the episode total from MAL when it differs from the lookup', () => {
    const row = onlyRow(matched(), onList({episodeTotal: 13}));
    expect(row.episodeTotal).toBe(13);
    expect(row.change.watchedEpisodes).toBe(12);
    expect(row.change.status).toBeUndefined();
    expect(row.change.finishDate).toBeUndefined();
  });

  it('never proposes more episodes than MAL says the entry has', () => {
    const row = onlyRow(
      matched({watchedEpisodes: 12}),
      onList({episodeTotal: 11}),
    );
    expect(row.change).toMatchObject({
      watchedEpisodes: 11,
      status: 'completed',
    });
  });

  it('keeps a show without a known episode total as watching', () => {
    const row = onlyRow(matched({episodeTotal: null, watchedEpisodes: 7}));
    expect(row.change).toMatchObject({watchedEpisodes: 7, status: 'watching'});
  });

  it('drops rows where nothing would change', () => {
    const rows = plan(
      matched(),
      onList({
        status: 'completed',
        watchedEpisodes: 12,
        startDate: '2025-03-01',
        finishDate: '2025-03-20',
      }),
    );
    expect(rows).toEqual([]);
  });

  it('marks rows the person unticked earlier as declined', () => {
    expect(plan(matched(), undefined, [100])[0]?.declined).toBe(true);
    expect(plan(matched(), undefined, [7])[0]?.declined).toBe(false);
  });

  it('shows the MAL title for entries on the list and the lookup title otherwise', () => {
    expect(onlyRow(matched()).title).toBe('Lookup Title');
    expect(onlyRow(matched(), onList()).title).toBe('MAL Title');
  });

  it('never lowers a count and never contains a score, whatever the inputs are', () => {
    const statuses = [
      'watching',
      'completed',
      'on_hold',
      'dropped',
      'plan_to_watch',
    ] as const;
    for (const status of statuses) {
      for (let currentCount = 0; currentCount <= 12; currentCount += 3) {
        for (let matchedCount = 0; matchedCount <= 12; matchedCount += 2) {
          const current = onList({status, watchedEpisodes: currentCount});
          for (const row of plan(
            matched({watchedEpisodes: matchedCount}),
            current,
          )) {
            expect(
              row.change.watchedEpisodes ?? currentCount,
            ).toBeGreaterThanOrEqual(currentCount);
            expect(Object.keys(row.change)).not.toContain('score');
            expect(safetyViolation(row)).toBeNull();
            if (status === 'completed') {
              expect(row.change.status).toBeUndefined();
            }
          }
        }
      }
    }
  });
});

describe('safetyViolation', () => {
  const base: PlanRow = {
    malId: 1,
    title: 'T',
    malUrl: '',
    episodeTotal: 12,
    current: onList({watchedEpisodes: 6, status: 'watching'}),
    change: {watchedEpisodes: 8},
    declined: false,
  };

  it('accepts a normal change', () => {
    expect(safetyViolation(base)).toBeNull();
  });

  it.each<[string, Partial<PlanRow>]>([
    ['a lowered count', {change: {watchedEpisodes: 5}}],
    ['a score', {change: {watchedEpisodes: 8, score: 9} as never}],
    ['a count above the total', {change: {watchedEpisodes: 13}}],
    [
      'a downgraded completed entry',
      {
        current: onList({status: 'completed', watchedEpisodes: 12}),
        change: {status: 'watching'},
      },
    ],
    [
      'completed with episodes missing',
      {change: {watchedEpisodes: 8, status: 'completed'}},
    ],
    [
      'a replaced start date',
      {
        current: onList({startDate: '2020-01-01'}),
        change: {startDate: '2021-01-01'},
      },
    ],
    [
      'a replaced finish date',
      {
        current: onList({finishDate: '2020-01-01'}),
        change: {finishDate: '2021-01-01'},
      },
    ],
  ])('rejects %s', (_name, overrides) => {
    expect(safetyViolation({...base, ...overrides})).not.toBeNull();
  });
});
