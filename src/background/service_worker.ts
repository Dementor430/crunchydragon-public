import {
  CollectedHistory,
  addPage,
  collectionStatus,
  parseHistoryPage,
} from '../capture/collected_history';
import {HistoryPageMessage} from '../capture/messages';
import {loadHistory, saveHistory} from '../storage/storage';

const CRUNCHYROLL_ORIGIN = 'https://www.crunchyroll.com';
const BADGE_COLOUR_COLLECTING = '#f47521';
const BADGE_COLOUR_COMPLETE = '#2e7d32';

let lastWrite: Promise<void> = Promise.resolve();

function isHistoryPageMessage(message: unknown): message is HistoryPageMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as HistoryPageMessage).type === 'watchHistoryPage'
  );
}

function badgeTextFor(rowCount: number): string {
  return rowCount >= 1000
    ? `${Math.floor(rowCount / 100) / 10}k`
    : `${rowCount}`;
}

async function storePage(
  message: HistoryPageMessage,
  tabId: number | undefined,
): Promise<void> {
  const page = parseHistoryPage(message.path, message.query, message.body);
  if (!page) {
    return;
  }
  const collected = addPage(await loadHistory(page.profileId), page);
  await saveHistory(page.profileId, collected);
  await showCounter(collected, tabId).catch(() => undefined);
}

async function showCounter(
  collected: CollectedHistory,
  tabId: number | undefined,
): Promise<void> {
  const status = collectionStatus(collected);
  await chrome.action.setBadgeBackgroundColor({
    tabId,
    color: status.endReached ? BADGE_COLOUR_COMPLETE : BADGE_COLOUR_COLLECTING,
  });
  await chrome.action.setBadgeText({
    tabId,
    text: badgeTextFor(status.rowsCollected),
  });
}

chrome.runtime.onMessage.addListener((message, sender) => {
  const fromCrunchyrollTab =
    sender.id === chrome.runtime.id &&
    sender.url?.startsWith(`${CRUNCHYROLL_ORIGIN}/`) === true;
  if (!fromCrunchyrollTab || !isHistoryPageMessage(message)) {
    return;
  }
  lastWrite = lastWrite
    .then(() => storePage(message, sender.tab?.id))
    .catch(error =>
      console.error('CrunchyDragon could not store a page', error),
    );
});
