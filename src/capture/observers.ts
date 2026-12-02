import {WATCH_HISTORY_PATH_SUFFIX} from './messages';

export type ForwardHistoryResponse = (url: URL, body: unknown) => void;

export interface FetchOwner {
  fetch: typeof fetch;
}

export interface XmlHttpRequestLike {
  status: number;
  responseURL: string;
  responseType: string;
  response: unknown;
  responseText: string;
  addEventListener(type: 'load', listener: () => void): void;
  send(...parameters: unknown[]): void;
}

function historyUrlOrNull(responseUrl: string, baseUrl: string): URL | null {
  try {
    const url = new URL(responseUrl, baseUrl);
    return url.pathname.endsWith(WATCH_HISTORY_PATH_SUFFIX) ? url : null;
  } catch {
    return null;
  }
}

export function observeFetch(
  owner: FetchOwner,
  baseUrl: string,
  forward: ForwardHistoryResponse,
): void {
  const pageFetch = owner.fetch;
  owner.fetch = function (this: unknown, ...parameters) {
    const pending = pageFetch.apply(this, parameters);
    pending
      .then(response => {
        const url = response.ok
          ? historyUrlOrNull(response.url, baseUrl)
          : null;
        if (!url) {
          return undefined;
        }
        return response
          .clone()
          .json()
          .then(body => forward(url, body));
      })
      .catch(() => undefined);
    return pending;
  } as typeof fetch;
}

function bodyOf(request: XmlHttpRequestLike): unknown {
  if (request.responseType === 'json') {
    return request.response;
  }
  if (request.responseType === '' || request.responseType === 'text') {
    return JSON.parse(request.responseText);
  }
  return null;
}

export function observeXmlHttpRequest(
  prototype: XmlHttpRequestLike,
  baseUrl: string,
  forward: ForwardHistoryResponse,
): void {
  const pageSend = prototype.send;
  prototype.send = function (this: XmlHttpRequestLike, ...parameters) {
    this.addEventListener('load', () => {
      try {
        const succeeded = this.status >= 200 && this.status < 300;
        const url = succeeded
          ? historyUrlOrNull(this.responseURL, baseUrl)
          : null;
        const body = url ? bodyOf(this) : null;
        if (url && body) {
          forward(url, body);
        }
      } catch {
        return;
      }
    });
    return pageSend.apply(this, parameters);
  };
}
