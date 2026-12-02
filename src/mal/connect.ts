import {
  authorizationCodeFrom,
  exchangeCodeForTokens,
  startLoginAttempt,
} from './oauth';
import {TokenStore} from './types';

export async function connectMyAnimeList(
  tokenStore: TokenStore,
): Promise<void> {
  const attempt = startLoginAttempt(chrome.identity.getRedirectURL());
  const returnedUrl = await chrome.identity.launchWebAuthFlow({
    url: attempt.authorizeUrl,
    interactive: true,
  });
  if (!returnedUrl) {
    throw new Error('The MyAnimeList login window was closed.');
  }
  const code = authorizationCodeFrom(returnedUrl, attempt);
  const tokens = await exchangeCodeForTokens(code, attempt, fetch, Date.now());
  await tokenStore.save(tokens);
}
