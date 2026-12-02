export const PAGE_MESSAGE_SOURCE = 'crunchydragon-page-listener';
export const WATCH_HISTORY_PATH_SUFFIX = '/watch-history';

export interface ObservedHistoryResponse {
  source: typeof PAGE_MESSAGE_SOURCE;
  path: string;
  query: string;
  body: unknown;
}

export interface HistoryPageMessage {
  type: 'watchHistoryPage';
  path: string;
  query: string;
  body: unknown;
}

export function isObservedHistoryResponse(
  data: unknown,
): data is ObservedHistoryResponse {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  const candidate = data as Partial<ObservedHistoryResponse>;
  return (
    candidate.source === PAGE_MESSAGE_SOURCE &&
    typeof candidate.path === 'string' &&
    candidate.path.endsWith(WATCH_HISTORY_PATH_SUFFIX) &&
    typeof candidate.query === 'string'
  );
}
