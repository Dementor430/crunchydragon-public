import {collectionStatus} from '../capture/collected_history';
import {extensionIdProblem} from '../mal/oauth';
import {
  forgetCollectedData,
  loadActiveHistory,
  onStorageChanged,
  tokenStore,
} from '../storage/storage';
import {byId} from '../ui/dom';

const CRUNCHYROLL_HISTORY_URL = 'https://www.crunchyroll.com/history';

function hintFor(rowsCollected: number, endReached: boolean): string {
  if (rowsCollected === 0) {
    return 'Open Crunchyroll, go to History and scroll to the bottom. This counter rises while you scroll.';
  }
  if (!endReached) {
    return 'Keep scrolling the History page until no more rows load.';
  }
  return 'The history is collected to the end. Press "Review changes".';
}

async function render(): Promise<void> {
  const status = collectionStatus(await loadActiveHistory());
  const connected = (await tokenStore.load()) !== null;
  byId('account').textContent = connected
    ? 'MyAnimeList is connected.'
    : 'MyAnimeList is not connected yet. Press "Review changes" to connect.';
  byId('rowsCollected').textContent = String(status.rowsCollected);
  byId('rowsWithoutEpisodeData').textContent = String(
    status.rowsWithoutEpisodeData,
  );
  byId('endReached').textContent = status.endReached ? 'yes' : 'no';
  byId('hint').textContent =
    extensionIdProblem(chrome.runtime.id) ??
    hintFor(status.rowsCollected, status.endReached);
}

function openTab(url: string): void {
  void chrome.tabs.create({url});
}

byId('review').addEventListener('click', () =>
  openTab(chrome.runtime.getURL('preview.html')),
);
byId('openHistory').addEventListener('click', () =>
  openTab(CRUNCHYROLL_HISTORY_URL),
);
byId('forget').addEventListener('click', () => {
  void forgetCollectedData().then(render);
});
onStorageChanged(() => void render());
void render();
