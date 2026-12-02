import {HistoryPageMessage, isObservedHistoryResponse} from './messages';

window.addEventListener('message', event => {
  if (event.source !== window || !isObservedHistoryResponse(event.data)) {
    return;
  }
  const message: HistoryPageMessage = {
    type: 'watchHistoryPage',
    path: event.data.path,
    query: event.data.query,
    body: event.data.body,
  };
  try {
    chrome.runtime.sendMessage(message).catch(() => undefined);
  } catch {
    return;
  }
});
