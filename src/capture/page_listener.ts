import {ObservedHistoryResponse, PAGE_MESSAGE_SOURCE} from './messages';
import {
  XmlHttpRequestLike,
  observeFetch,
  observeXmlHttpRequest,
} from './observers';

function forward(url: URL, body: unknown): void {
  const message: ObservedHistoryResponse = {
    source: PAGE_MESSAGE_SOURCE,
    path: url.pathname,
    query: url.search,
    body,
  };
  window.postMessage(message, window.location.origin);
}

observeFetch(window, window.location.href, forward);
observeXmlHttpRequest(
  XMLHttpRequest.prototype as unknown as XmlHttpRequestLike,
  window.location.href,
  forward,
);
