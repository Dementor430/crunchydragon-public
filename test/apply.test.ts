import {beforeEach, describe, expect, it, vi} from 'vitest';
import {
  MalBlockedError,
  MalRequestError,
  ReconnectRequiredError,
  MalListEntry,
} from '../src/mal/types';
import {
  CHANGED_ON_MAL_MESSAGE,
  DELAY_BETWEEN_WRITES_MS,
  applyRows,
} from '../src/plan/apply';
import {PlanRow} from '../src/plan/planner';

function row(malId: number, overrides: Partial<PlanRow> = {}): PlanRow {
  return {
    malId,
    title: `Anime ${malId}`,
    malUrl: `https://myanimelist.net/anime/${malId}`,
    episodeTotal: 12,
    current: null,
    change: {watchedEpisodes: 3, status: 'watching'},
    declined: false,
    ...overrides,
  };
}

const completedEntry: MalListEntry = {
  malId: 2,
  title: 'Anime 2',
  episodeTotal: 12,
  status: 'completed',
  watchedEpisodes: 12,
  startDate: null,
  finishDate: null,
};

let listOnMal: MalListEntry[] = [];

beforeEach(() => {
  listOnMal = [];
});

describe('applyRows', () => {
  it('sends rows one after another with a delay between writes', async () => {
    const events: string[] = [];
    const updateEntry = vi.fn(async (malId: number) => {
      events.push(`write ${malId}`);
    });
    const wait = vi.fn(async (milliseconds: number) => {
      events.push(`wait ${milliseconds}`);
    });
    const outcomes = await applyRows([row(1), row(2), row(3)], {
      client: {updateEntry, readAnimeList: async () => listOnMal},
      wait,
    });
    expect(events).toEqual([
      'write 1',
      `wait ${DELAY_BETWEEN_WRITES_MS}`,
      'write 2',
      `wait ${DELAY_BETWEEN_WRITES_MS}`,
      'write 3',
    ]);
    expect(outcomes.map(outcome => outcome.state)).toEqual([
      'applied',
      'applied',
      'applied',
    ]);
    expect(updateEntry).toHaveBeenCalledWith(1, {
      watchedEpisodes: 3,
      status: 'watching',
    });
  });

  it('continues with the remaining rows after an ordinary failure', async () => {
    const updateEntry = vi
      .fn()
      .mockRejectedValueOnce(new MalRequestError(404, 'anime not found'))
      .mockResolvedValue(undefined);
    const outcomes = await applyRows([row(1), row(2)], {
      client: {updateEntry, readAnimeList: async () => listOnMal},
      wait: async () => {},
    });
    expect(outcomes[0]).toMatchObject({state: 'failed'});
    expect(outcomes[1]).toMatchObject({state: 'applied'});
  });

  it.each([
    ['MAL blocks', new MalBlockedError()],
    ['the login expired', new ReconnectRequiredError()],
  ])('stops on the first response when %s', async (_name, error) => {
    const updateEntry = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(error);
    const outcomes = await applyRows([row(1), row(2), row(3), row(4)], {
      client: {updateEntry, readAnimeList: async () => listOnMal},
      wait: async () => {},
    });
    expect(updateEntry).toHaveBeenCalledTimes(2);
    expect(outcomes.map(outcome => outcome.state)).toEqual([
      'applied',
      'failed',
      'not_sent',
      'not_sent',
    ]);
  });

  it('holds back a row that breaks a safety rule and sends the others', async () => {
    const updateEntry = vi.fn(async () => {});
    listOnMal = [completedEntry];
    const unsafe = row(2, {
      current: completedEntry,
      change: {watchedEpisodes: 3, status: 'watching'},
    });
    const outcomes = await applyRows([row(1), unsafe, row(3)], {
      client: {updateEntry, readAnimeList: async () => listOnMal},
      wait: async () => {},
    });
    expect(updateEntry).toHaveBeenCalledTimes(2);
    expect(updateEntry).not.toHaveBeenCalledWith(2, expect.anything());
    expect(outcomes[1]).toMatchObject({state: 'not_sent'});
  });

  it('does not send a row whose entry changed on MAL after the preview was built', async () => {
    listOnMal = [{...completedEntry, malId: 1}];
    const updateEntry = vi.fn(async () => {});
    const outcomes = await applyRows([row(1), row(3)], {
      client: {updateEntry, readAnimeList: async () => listOnMal},
      wait: async () => {},
    });
    expect(updateEntry).toHaveBeenCalledTimes(1);
    expect(updateEntry).toHaveBeenCalledWith(3, expect.anything());
    expect(outcomes[0]).toEqual({
      malId: 1,
      state: 'not_sent',
      message: CHANGED_ON_MAL_MESSAGE,
    });
  });

  it('sends nothing when the list cannot be read again before writing', async () => {
    const updateEntry = vi.fn(async () => {});
    const outcomes = await applyRows([row(1), row(2)], {
      client: {
        updateEntry,
        readAnimeList: async () => {
          throw new MalRequestError(502, 'MyAnimeList is not available');
        },
      },
      wait: async () => {},
    });
    expect(updateEntry).not.toHaveBeenCalled();
    expect(outcomes.map(outcome => outcome.state)).toEqual([
      'not_sent',
      'not_sent',
    ]);
  });

  it('reports each outcome as it happens', async () => {
    const seen: number[] = [];
    await applyRows([row(1), row(2)], {
      client: {
        updateEntry: async () => {},
        readAnimeList: async () => listOnMal,
      },
      wait: async () => {},
      onOutcome: outcome => seen.push(outcome.malId),
    });
    expect(seen).toEqual([1, 2]);
  });
});
