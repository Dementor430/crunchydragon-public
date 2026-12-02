import {readFileSync} from 'node:fs';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {CollectedHistory} from '../../src/capture/collected_history';
import {HistoryRow} from '../../src/history/history_row';
import {FakeChrome, installFakeChrome} from './fake_chrome';

const NOW = Date.now();
const TOKENS = {
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  expiresAt: NOW + 20 * 24 * 60 * 60 * 1000,
};

function episodeRow(series: string, title: string, number: number): HistoryRow {
  return {
    rowId: `${series}-${number}`,
    datePlayed: `2025-02-${String(number).padStart(2, '0')}T20:00:00Z`,
    playheadSeconds: 1400,
    fullyWatched: true,
    episode: {
      seriesId: series,
      seriesTitle: title,
      seriesSlug: title.toLowerCase().replace(/ /g, '-'),
      identifier: `${series}|S1|E${number}`,
      episodeLabel: String(number),
      episodeNumber: number,
      airDate: `2024-01-${String(7 * number).padStart(2, '0')}`,
      durationMs: 1_420_000,
    },
  };
}

const collected: CollectedHistory = {
  rows: [
    episodeRow('ALPHA', 'Alpha Show', 1),
    episodeRow('ALPHA', 'Alpha Show', 2),
    episodeRow('ALPHA', 'Alpha Show', 3),
    episodeRow('BETA', 'Beta Show', 1),
    episodeRow('GONE', 'Unknown Show', 1),
    {
      rowId: 'removed',
      datePlayed: '2025-01-01T00:00:00Z',
      playheadSeconds: 5,
      fullyWatched: false,
      episode: null,
    },
  ],
  newestPlayedInRun: '2025-02-03T20:00:00Z',
  oldestPlayedInRun: '2025-01-01T00:00:00Z',
  cursorOfNextPageInRun: null,
  completeUpTo: '2025-02-03T20:00:00Z',
};

const STORAGE_WITH_HISTORY = {
  activeProfileId: 'profile-1',
  'history:profile-1': collected,
};

function media(idMal: number, title: string, episodes: number) {
  return {
    idMal,
    format: 'TV',
    episodes,
    startDate: {year: 2024, month: 1, day: 7},
    endDate: {year: 2024, month: 3, day: 24},
    title: {romaji: title, english: title, native: null},
    synonyms: [],
  };
}

interface SentRequest {
  url: string;
  method: string;
  body: Record<string, string> | null;
  authorization: string | undefined;
}

function installFakeNetwork(options: {blockWrites?: boolean} = {}) {
  const requests: SentRequest[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      const headers = (init.headers ?? {}) as Record<string, string>;
      const isForm = init.body instanceof URLSearchParams;
      requests.push({
        url,
        method: init.method ?? 'GET',
        body: isForm ? Object.fromEntries(init.body as URLSearchParams) : null,
        authorization: headers.Authorization,
      });
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {status});

      if (url === 'https://graphql.anilist.co') {
        const {variables} = JSON.parse(init.body as string) as {
          variables: Record<string, string>;
        };
        const data: Record<string, unknown> = {};
        Object.values(variables).forEach((term, index) => {
          const found = /alpha/i.test(term)
            ? [media(11, 'Alpha Show', 3)]
            : /beta/i.test(term)
              ? [media(22, 'Beta Show', 12)]
              : [];
          data[`search${index}`] = {media: found};
        });
        return json({data});
      }
      if (url === 'https://myanimelist.net/v1/oauth2/token') {
        return json({
          access_token: 'access-1',
          refresh_token: 'refresh-1',
          expires_in: 2_592_000,
        });
      }
      if (url === 'https://api.myanimelist.net/v2/users/@me') {
        return json({name: 'tester'});
      }
      if (
        url.startsWith('https://api.myanimelist.net/v2/users/@me/animelist')
      ) {
        return json({
          data: [
            {
              node: {id: 22, title: 'Beta Show', num_episodes: 12},
              list_status: {
                status: 'dropped',
                num_episodes_watched: 0,
                score: 4,
              },
            },
          ],
          paging: {},
        });
      }
      if (init.method === 'PUT') {
        return options.blockWrites
          ? new Response('<html>Request blocked</html>', {status: 200})
          : json({status: 'ok'});
      }
      return json({error: 'unexpected'}, 404);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return requests;
}

function loadPage(name: 'preview' | 'popup'): void {
  const html = readFileSync(`src/${name}/${name}.html`, 'utf8');
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1]!;
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, '');
}

function text(id: string): string {
  return document.getElementById(id)?.textContent ?? '';
}

function isVisible(id: string): boolean {
  return document.getElementById(id)?.hidden === false;
}

function click(id: string): void {
  document.getElementById(id)!.click();
}

async function until(condition: () => boolean): Promise<void> {
  await vi.waitFor(() => expect(condition()).toBe(true), {timeout: 2000});
}

function changeRows(): string[][] {
  return [...document.querySelectorAll('#changeRows tr')].map(row =>
    [...row.querySelectorAll('td')].map(cell => cell.textContent ?? ''),
  );
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({toFake: ['setTimeout']});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openPreview(
  storage: Record<string, unknown>,
): Promise<FakeChrome> {
  const fakeChrome = installFakeChrome(storage);
  loadPage('preview');
  await import('../../src/preview/preview');
  return fakeChrome;
}

describe('preview page', () => {
  it('asks to connect first and writes nothing', async () => {
    const requests = installFakeNetwork();
    await openPreview(STORAGE_WITH_HISTORY);
    await until(() => isVisible('connectPanel'));
    expect(isVisible('previewPanel')).toBe(false);
    expect(requests).toEqual([]);
  });

  it('connects through the Chrome login window and then shows the preview', async () => {
    installFakeNetwork();
    const fakeChrome = await openPreview(STORAGE_WITH_HISTORY);
    fakeChrome.launchWebAuthFlow.mockImplementation(
      async ({url}: {url: string}) => {
        const state = new URL(url).searchParams.get('state');
        return `https://lamnnmppfjplhgghinjhkjiacbfbdikh.chromiumapp.org/?code=abc&state=${state}`;
      },
    );
    await until(() => isVisible('connectPanel'));
    click('connect');
    await until(() => isVisible('previewPanel'));
    expect(text('account')).toBe('Connected to MyAnimeList as tester.');
    expect(fakeChrome.stored.malTokens).toMatchObject({
      accessToken: 'access-1',
    });
  });

  it('lists changes and skipped shows, and writes only after Apply and only ticked rows', async () => {
    const requests = installFakeNetwork();
    const fakeChrome = await openPreview({
      ...STORAGE_WITH_HISTORY,
      malTokens: TOKENS,
    });
    await until(() => isVisible('previewPanel'));

    const rows = changeRows();
    expect(rows.map(cells => cells.slice(1, 4))).toEqual([
      [
        'Alpha Show',
        'Not on your list',
        expect.stringMatching(
          /^Completed · 3 \/ 3 · started 2025-02-0\d · finished 2025-02-0\d$/,
        ),
      ],
      [
        'Beta Show',
        'Dropped · 0 / 12',
        expect.stringMatching(/^Dropped · 1 \/ 12 · started /),
      ],
    ]);
    expect(document.querySelector('#changeRows a')?.getAttribute('href')).toBe(
      'https://myanimelist.net/anime/11',
    );
    expect(text('skippedRows')).toContain('Unknown Show');
    expect(text('skippedNotes')).toContain(
      '1 history rows belong to shows that Crunchyroll removed',
    );
    expect(isVisible('incomplete')).toBe(false);
    expect(
      requests.filter(
        request => request.method !== 'GET' && !request.url.includes('anilist'),
      ),
    ).toEqual([]);

    const checkboxes = [
      ...document.querySelectorAll<HTMLInputElement>('#changeRows input'),
    ];
    checkboxes[1]!.checked = false;
    checkboxes[1]!.dispatchEvent(new Event('change'));
    await until(() => text('apply') === 'Apply 1 ticked change');
    await until(() => Array.isArray(fakeChrome.stored['declined:tester']));
    expect(fakeChrome.stored['declined:tester']).toEqual([22]);

    const applyButton = document.getElementById('apply') as HTMLButtonElement;
    const buttonStates: string[] = [];
    const recordState = () =>
      buttonStates.push(
        `${applyButton.textContent}|${applyButton.classList.contains('busy')}`,
      );
    const observer = new MutationObserver(recordState);
    observer.observe(applyButton, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
    });
    click('apply');
    await until(() => text('status').startsWith('Done.'));
    observer.disconnect();
    expect(buttonStates).toContain('Writing 0 of 1…|true');
    expect(buttonStates).toContain('Writing 1 of 1…|true');
    expect(applyButton.classList.contains('busy')).toBe(false);
    expect(text('apply')).toBe('Finished');
    expect(isVisible('applyResult')).toBe(true);
    expect(text('applyResult')).toContain('1 updated, 0 not updated');
    const writes = requests.filter(request => request.method === 'PUT');
    expect(writes).toHaveLength(1);
    expect(writes[0]!.url).toBe(
      'https://api.myanimelist.net/v2/anime/11/my_list_status',
    );
    expect(writes[0]!.body).toMatchObject({
      num_watched_episodes: '3',
      status: 'completed',
    });
    expect(writes[0]!.body).not.toHaveProperty('score');
    expect(changeRows()[0]![4]).toBe('Updated');
    expect(text('status')).toContain('1 updated, 0 not updated');
  });

  it('unticks and ticks all rows with the box in the table head and remembers it', async () => {
    const requests = installFakeNetwork();
    const fakeChrome = await openPreview({
      ...STORAGE_WITH_HISTORY,
      malTokens: TOKENS,
    });
    await until(() => isVisible('previewPanel'));
    const tickAll = document.getElementById('tickAll') as HTMLInputElement;
    expect(tickAll.checked).toBe(true);
    tickAll.checked = false;
    tickAll.dispatchEvent(new Event('change'));
    await until(() => text('apply') === 'Apply 0 ticked changes');
    expect(
      (document.getElementById('apply') as HTMLButtonElement).disabled,
    ).toBe(true);
    await until(() => Array.isArray(fakeChrome.stored['declined:tester']));
    expect(fakeChrome.stored['declined:tester']).toEqual([11, 22]);
    click('apply');
    expect(requests.filter(request => request.method === 'PUT')).toEqual([]);
    tickAll.checked = true;
    tickAll.dispatchEvent(new Event('change'));
    await until(() => text('apply') === 'Apply 2 ticked changes');
    await until(
      () => (fakeChrome.stored['declined:tester'] as number[]).length === 0,
    );
  });

  it('writes each row once when Apply is pressed twice', async () => {
    const requests = installFakeNetwork();
    await openPreview({...STORAGE_WITH_HISTORY, malTokens: TOKENS});
    await until(() => isVisible('previewPanel'));
    click('apply');
    click('apply');
    await until(() => text('status').startsWith('Done.'));
    const written = requests
      .filter(request => request.method === 'PUT')
      .map(request => request.url);
    expect(written).toEqual([
      'https://api.myanimelist.net/v2/anime/11/my_list_status',
      'https://api.myanimelist.net/v2/anime/22/my_list_status',
    ]);
  });

  it('shows a previously declined row unticked', async () => {
    installFakeNetwork();
    await openPreview({
      ...STORAGE_WITH_HISTORY,
      malTokens: TOKENS,
      'declined:tester': [11],
    });
    await until(() => isVisible('previewPanel'));
    const checkboxes = [
      ...document.querySelectorAll<HTMLInputElement>('#changeRows input'),
    ];
    expect(checkboxes.map(checkbox => checkbox.checked)).toEqual([false, true]);
  });

  it('stops writing when MyAnimeList blocks and marks the remaining rows as not sent', async () => {
    const requests = installFakeNetwork({blockWrites: true});
    await openPreview({...STORAGE_WITH_HISTORY, malTokens: TOKENS});
    await until(() => isVisible('previewPanel'));
    click('apply');
    await until(() => text('status').startsWith('Done.'));
    expect(requests.filter(request => request.method === 'PUT')).toHaveLength(
      1,
    );
    expect(changeRows().map(cells => cells[4])).toEqual([
      expect.stringContaining('blocked'),
      expect.stringContaining('Not sent'),
    ]);
  });

  it('warns when the history was not collected to the end', async () => {
    installFakeNetwork();
    await openPreview({
      ...STORAGE_WITH_HISTORY,
      'history:profile-1': {...collected, completeUpTo: null},
      malTokens: TOKENS,
    });
    await until(() => isVisible('previewPanel'));
    expect(isVisible('incomplete')).toBe(true);
  });

  it('refuses to start when the extension was loaded with another ID', async () => {
    const requests = installFakeNetwork();
    installFakeChrome(
      {...STORAGE_WITH_HISTORY, malTokens: TOKENS},
      'abcdefghijklmnopabcdefghijklmnop',
    );
    loadPage('preview');
    await import('../../src/preview/preview');
    await until(() => isVisible('problem'));
    expect(text('problem')).toContain('lamnnmppfjplhgghinjhkjiacbfbdikh');
    expect(isVisible('connectPanel')).toBe(false);
    expect(isVisible('previewPanel')).toBe(false);
    expect(requests).toEqual([]);
  });

  it('explains what to do when no history was collected', async () => {
    installFakeNetwork();
    await openPreview({malTokens: TOKENS});
    await until(() =>
      text('status').includes('No watch history was collected yet'),
    );
    expect(isVisible('previewPanel')).toBe(false);
  });

  it('sends the MAL token only to MyAnimeList', async () => {
    const requests = installFakeNetwork();
    await openPreview({...STORAGE_WITH_HISTORY, malTokens: TOKENS});
    await until(() => isVisible('previewPanel'));
    for (const request of requests) {
      const host = new URL(request.url).host;
      expect(['api.myanimelist.net', 'graphql.anilist.co']).toContain(host);
      if (host !== 'api.myanimelist.net') {
        expect(request.authorization).toBeUndefined();
      }
    }
    expect(requests.some(request => request.url.includes('crunchyroll'))).toBe(
      false,
    );
  });
});

describe('popup', () => {
  async function openPopup(
    storage: Record<string, unknown>,
  ): Promise<FakeChrome> {
    const fakeChrome = installFakeChrome(storage);
    loadPage('popup');
    await import('../../src/popup/popup');
    return fakeChrome;
  }

  it('shows rows collected, rows without episode data and whether the end was reached', async () => {
    await openPopup(STORAGE_WITH_HISTORY);
    await until(() => text('rowsCollected') === '6');
    expect(text('rowsWithoutEpisodeData')).toBe('1');
    expect(text('endReached')).toBe('yes');
    expect(text('account')).toContain('not connected');
  });

  it('follows the counter while rows arrive', async () => {
    const fakeChrome = await openPopup({});
    await until(() => text('rowsCollected') === '0');
    expect(text('hint')).toContain('scroll to the bottom');
    await chrome.storage.local.set({
      activeProfileId: 'profile-1',
      'history:profile-1': {...collected, completeUpTo: null},
    });
    await until(() => text('rowsCollected') === '6');
    expect(text('endReached')).toBe('no');
    expect(fakeChrome.stored.activeProfileId).toBe('profile-1');
  });

  it('forgets collected data but keeps the MyAnimeList login', async () => {
    const fakeChrome = await openPopup({
      ...STORAGE_WITH_HISTORY,
      lookupCache: {ALPHA: {}},
      malTokens: TOKENS,
      'declined:tester': [1],
    });
    await until(() => text('rowsCollected') === '6');
    click('forget');
    await until(() => text('rowsCollected') === '0');
    expect(Object.keys(fakeChrome.stored).sort()).toEqual([
      'declined:tester',
      'malTokens',
    ]);
  });

  it('opens the preview page and the Crunchyroll History page in tabs', async () => {
    const fakeChrome = await openPopup({});
    click('review');
    click('openHistory');
    await until(() => fakeChrome.openedTabs.length === 2);
    expect(fakeChrome.openedTabs).toEqual([
      'chrome-extension://test/preview.html',
      'https://www.crunchyroll.com/history',
    ]);
  });
});
