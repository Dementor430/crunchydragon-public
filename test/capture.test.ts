import {readFileSync, readdirSync} from 'node:fs';
import {describe, expect, it, vi} from 'vitest';
import {
  CollectedHistory,
  EMPTY_COLLECTION,
  HistoryPage,
  addPage,
  collectionStatus,
  parseHistoryPage,
} from '../src/capture/collected_history';
import {isObservedHistoryResponse} from '../src/capture/messages';
import {
  XmlHttpRequestLike,
  observeFetch,
  observeXmlHttpRequest,
} from '../src/capture/observers';
import {HistoryRow} from '../src/history/history_row';

const BASE = 'https://www.crunchyroll.com/history';
const HISTORY_URL =
  'https://www.crunchyroll.com/content/v2/profile-1/watch-history?page_size=100&locale=en-US';

function responseAt(url: string, body: unknown, status = 200): Response {
  const response = new Response(JSON.stringify(body), {status});
  Object.defineProperty(response, 'url', {value: url});
  return response;
}

async function settle(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 0));
}

describe('observeFetch', () => {
  it('forwards the body of a watch-history response and leaves the call untouched', async () => {
    const original = responseAt(HISTORY_URL, {data: [{id: 'a'}]});
    const pageFetch = vi.fn(async () => original);
    const owner = {fetch: pageFetch as unknown as typeof fetch};
    const forward = vi.fn();
    observeFetch(owner, BASE, forward);

    const init = {headers: {Authorization: 'Bearer page-token'}};
    const received = await owner.fetch(HISTORY_URL, init);
    await settle();

    expect(pageFetch).toHaveBeenCalledTimes(1);
    expect(pageFetch).toHaveBeenCalledWith(HISTORY_URL, init);
    expect(received).toBe(original);
    expect(await received.json()).toEqual({data: [{id: 'a'}]});
    expect(forward).toHaveBeenCalledTimes(1);
    const [url, body] = forward.mock.calls[0]!;
    expect(url.pathname).toBe('/content/v2/profile-1/watch-history');
    expect(body).toEqual({data: [{id: 'a'}]});
    expect(JSON.stringify(forward.mock.calls)).not.toContain('page-token');
  });

  it.each([
    [
      'another Crunchyroll address',
      'https://www.crunchyroll.com/content/v2/profile-1/watchlist',
    ],
    ['an account address', 'https://www.crunchyroll.com/accounts/v1/me'],
    ['a token address', 'https://www.crunchyroll.com/auth/v1/token'],
  ])('forwards nothing for %s', async (_name, url) => {
    const owner = {
      fetch: (async () =>
        responseAt(url, {access_token: 'secret'})) as unknown as typeof fetch,
    };
    const forward = vi.fn();
    observeFetch(owner, BASE, forward);
    await owner.fetch(url);
    await settle();
    expect(forward).not.toHaveBeenCalled();
  });

  it('forwards nothing for a failed watch-history response', async () => {
    const owner = {
      fetch: (async () =>
        responseAt(HISTORY_URL, {}, 401)) as unknown as typeof fetch,
    };
    const forward = vi.fn();
    observeFetch(owner, BASE, forward);
    await owner.fetch(HISTORY_URL);
    await settle();
    expect(forward).not.toHaveBeenCalled();
  });

  it('passes a failure of the page request on to the page', async () => {
    const owner = {
      fetch: (async () => {
        throw new TypeError('network down');
      }) as unknown as typeof fetch,
    };
    observeFetch(owner, BASE, vi.fn());
    await expect(owner.fetch(HISTORY_URL)).rejects.toThrow('network down');
  });
});

class FakeRequest implements XmlHttpRequestLike {
  status = 200;
  responseURL = '';
  responseType = '';
  response: unknown = null;
  responseText = '';
  sent: unknown[][] = [];
  private listeners: Array<() => void> = [];

  addEventListener(_type: 'load', listener: () => void): void {
    this.listeners.push(listener);
  }

  send(...parameters: unknown[]): void {
    this.sent.push(parameters);
  }

  finish(): void {
    this.listeners.forEach(listener => listener());
  }
}

describe('observeXmlHttpRequest', () => {
  function observed() {
    class PageRequest extends FakeRequest {}
    const forward = vi.fn();
    observeXmlHttpRequest(PageRequest.prototype, BASE, forward);
    return {request: new PageRequest(), forward};
  }

  it('forwards a watch-history text response and still sends the page request', () => {
    const {request, forward} = observed();
    request.send('payload');
    request.responseURL = HISTORY_URL;
    request.responseText = JSON.stringify({data: []});
    request.finish();
    expect(request.sent).toEqual([['payload']]);
    expect(forward).toHaveBeenCalledTimes(1);
    expect(forward.mock.calls[0]![1]).toEqual({data: []});
  });

  it('forwards a watch-history JSON response', () => {
    const {request, forward} = observed();
    request.send();
    request.responseURL = HISTORY_URL;
    request.responseType = 'json';
    request.response = {data: [1]};
    request.finish();
    expect(forward.mock.calls[0]![1]).toEqual({data: [1]});
  });

  it('forwards nothing for other addresses, failures or unreadable bodies', () => {
    const other = observed();
    other.request.send();
    other.request.responseURL = 'https://www.crunchyroll.com/accounts/v1/me';
    other.request.responseText = '{"email":"x"}';
    other.request.finish();
    expect(other.forward).not.toHaveBeenCalled();

    const failed = observed();
    failed.request.send();
    failed.request.status = 500;
    failed.request.responseURL = HISTORY_URL;
    failed.request.finish();
    expect(failed.forward).not.toHaveBeenCalled();

    const broken = observed();
    broken.request.send();
    broken.request.responseURL = HISTORY_URL;
    broken.request.responseText = '<html>';
    expect(() => broken.request.finish()).not.toThrow();
    expect(broken.forward).not.toHaveBeenCalled();
  });
});

describe('capture source code', () => {
  const sources = readdirSync('src/capture').map(name =>
    readFileSync(`src/capture/${name}`, 'utf8'),
  );
  const relayAndListener = sources.join('\n');

  it('never reads cookies, storage or request headers and never starts a request', () => {
    expect(relayAndListener).not.toMatch(
      /document\.cookie|localStorage|sessionStorage|\.headers|setRequestHeader|getResponseHeader|new XMLHttpRequest|\.open\(/,
    );
    expect(relayAndListener.match(/\bfetch\(/g)).toBeNull();
  });
});

describe('isObservedHistoryResponse', () => {
  it('accepts only messages from the page listener for a watch-history path', () => {
    const good = {
      source: 'crunchydragon-page-listener',
      path: '/content/v2/p/watch-history',
      query: '?page_size=100',
      body: {},
    };
    expect(isObservedHistoryResponse(good)).toBe(true);
    expect(isObservedHistoryResponse({...good, source: 'someone-else'})).toBe(
      false,
    );
    expect(isObservedHistoryResponse({...good, path: '/accounts/v1/me'})).toBe(
      false,
    );
    expect(isObservedHistoryResponse(null)).toBe(false);
  });
});

function rawRow(id: string, datePlayed: string, withEpisode = true) {
  return {
    id,
    date_played: datePlayed,
    playhead: 100,
    fully_watched: true,
    account_id: 'must-not-be-kept',
    panel: withEpisode
      ? {
          streams_link: '/must/not/be/kept',
          episode_metadata: {
            series_id: 'S',
            series_title: 'Show',
            series_slug_title: 'show',
            identifier: `S|S1|${id}`,
            episode: '1',
            episode_number: 1,
            episode_air_date: '2024-01-07T00:00:00Z',
            duration_ms: 1000,
            versions: [{guid: 'must-not-be-kept'}],
          },
        }
      : undefined,
  };
}

describe('parseHistoryPage', () => {
  const path = '/content/v2/profile-1/watch-history';

  it('takes the profile from the path and keeps only the listed fields of each row', () => {
    const page = parseHistoryPage(path, '?page_size=2&locale=en-US', {
      data: [
        rawRow('a', '2025-01-02T00:00:00Z'),
        rawRow('b', '2025-01-01T00:00:00Z', false),
      ],
      meta: {
        next_page:
          '/content/v2/profile-1/watch-history?page=next-cursor&page_size=2',
      },
    });
    expect(page?.profileId).toBe('profile-1');
    expect(page?.cursor).toBeNull();
    expect(page?.nextCursor).toBe('next-cursor');
    expect(page?.isLastPage).toBe(false);
    expect(page?.rows).toHaveLength(2);
    expect(page?.rows[1]?.episode).toBeNull();
    expect(JSON.stringify(page)).not.toContain('must-not-be-kept');
    expect(JSON.stringify(page)).not.toContain('must/not/be/kept');
  });

  it('recognises a following page by its page cursor', () => {
    const page = parseHistoryPage(path, '?page=abc&page_size=1', {
      data: [rawRow('a', '2025-01-02T00:00:00Z')],
      meta: {
        next_page:
          '/content/v2/profile-1/watch-history?page=next-cursor&page_size=2',
      },
    });
    expect(page?.cursor).toBe('abc');
  });

  it('recognises the last page when it ends short of its page size or has no next page', () => {
    const short = parseHistoryPage(path, '?page_size=100', {
      data: [rawRow('a', '2025-01-02T00:00:00Z')],
      meta: {
        next_page:
          '/content/v2/profile-1/watch-history?page=next-cursor&page_size=2',
      },
    });
    const noNext = parseHistoryPage(path, '?page_size=1', {
      data: [rawRow('a', '2025-01-02T00:00:00Z')],
      meta: {next_page: ''},
    });
    expect(short?.isLastPage).toBe(true);
    expect(noNext?.isLastPage).toBe(true);
  });

  it('does not take a missing next-page field as the end', () => {
    const full = parseHistoryPage(path, '?page_size=1', {
      data: [rawRow('a', '2025-01-02T00:00:00Z')],
      meta: {total: 5000},
    });
    expect(full?.isLastPage).toBe(false);
    expect(full?.nextCursor).toBeNull();
  });

  it('rejects a changed response shape or an unexpected path', () => {
    expect(parseHistoryPage(path, '', {items: []})).toBeNull();
    expect(parseHistoryPage('/other/watch-history', '', {data: []})).toBeNull();
  });
});

function row(id: string, datePlayed: string): HistoryRow {
  return {
    rowId: id,
    datePlayed,
    playheadSeconds: 0,
    fullyWatched: true,
    episode: null,
  };
}

function page(
  rows: HistoryRow[],
  position: {cursor?: string; next?: string; last?: boolean} = {},
): HistoryPage {
  return {
    profileId: 'p',
    rows,
    cursor: position.cursor ?? null,
    nextCursor: position.next ?? null,
    isLastPage: position.last ?? false,
  };
}

function collect(
  pages: HistoryPage[],
  start: CollectedHistory = EMPTY_COLLECTION,
) {
  return pages.reduce(addPage, start);
}

const day = (number: number) =>
  `2025-01-${String(number).padStart(2, '0')}T00:00:00Z`;

describe('addPage', () => {
  const firstPage = page([row('f', day(20)), row('e', day(19))], {next: 'c2'});
  const middlePage = page([row('d', day(18)), row('c', day(17))], {
    cursor: 'c2',
    next: 'c3',
  });
  const lastPage = page([row('b', day(16))], {cursor: 'c3', last: true});

  it('accumulates rows and reports the end only after the last page', () => {
    const partly = collect([firstPage, middlePage]);
    expect(collectionStatus(partly)).toEqual({
      rowsCollected: 4,
      rowsWithoutEpisodeData: 4,
      endReached: false,
    });
    const whole = collect([lastPage], partly);
    expect(collectionStatus(whole).rowsCollected).toBe(5);
    expect(collectionStatus(whole).endReached).toBe(true);
  });

  it('does not count a row twice when a page is seen again', () => {
    const collected = collect([firstPage, firstPage, middlePage, middlePage]);
    expect(collected.rows).toHaveLength(4);
  });

  it('stays incomplete when the first page is reloaded before the end was reached', () => {
    const collected = collect([firstPage, middlePage, firstPage]);
    expect(collectionStatus(collected).endReached).toBe(false);
  });

  it('does not report the end when a page in between was lost', () => {
    const collected = collect([firstPage, lastPage]);
    expect(collected.rows).toHaveLength(3);
    expect(collectionStatus(collected).endReached).toBe(false);
  });

  it('reports the end when the last page is empty', () => {
    const emptyLastPage = page([], {cursor: 'c3', last: true});
    const collected = collect([firstPage, middlePage, emptyLastPage]);
    expect(collectionStatus(collected).endReached).toBe(true);
  });

  it('is complete on a later run as soon as a page reaches rows already stored', () => {
    const earlier = collect([firstPage, middlePage, lastPage]);
    const newFirstPage = page([row('h', day(25)), row('g', day(24))], {
      next: 'n2',
    });
    const afterNewest = collect([newFirstPage], earlier);
    expect(collectionStatus(afterNewest).endReached).toBe(false);
    const overlapping = page([row('f', day(20)), row('e', day(19))], {
      cursor: 'n2',
      next: 'n3',
    });
    const connected = collect([overlapping], afterNewest);
    expect(collectionStatus(connected)).toMatchObject({
      rowsCollected: 7,
      endReached: true,
    });
  });

  it('is complete at once when the first page of a later run already overlaps', () => {
    const earlier = collect([firstPage, middlePage, lastPage]);
    const sameDayReturn = page([row('g', day(21)), row('f', day(20))], {
      next: 'n2',
    });
    expect(collectionStatus(collect([sameDayReturn], earlier)).endReached).toBe(
      true,
    );
  });

  it('does not treat a page that skips ahead as reaching the end', () => {
    const collected = collect([lastPage]);
    expect(collectionStatus(collected).endReached).toBe(false);
    expect(collected.rows).toHaveLength(1);
  });

  it('keeps the newer play date and the watched state when an episode was started again', () => {
    const earlier = collect([firstPage, middlePage, lastPage]);
    const restarted: HistoryRow = {...row('b', day(26)), fullyWatched: false};
    const collected = collect([page([restarted], {next: 'n2'})], earlier);
    expect(collected.rows).toHaveLength(5);
    expect(collected.rows[0]).toMatchObject({
      rowId: 'b',
      datePlayed: day(26),
      fullyWatched: true,
    });
  });
});
