import {vi} from 'vitest';

export interface FakeChrome {
  stored: Record<string, unknown>;
  openedTabs: string[];
  launchWebAuthFlow: ReturnType<typeof vi.fn>;
}

export function installFakeChrome(
  initial: Record<string, unknown> = {},
  extensionId = 'lamnnmppfjplhgghinjhkjiacbfbdikh',
): FakeChrome {
  const stored: Record<string, unknown> = structuredClone(initial);
  const changeListeners: Array<() => void> = [];
  const notify = () => changeListeners.forEach(listener => listener());
  const openedTabs: string[] = [];
  const launchWebAuthFlow = vi.fn();

  const local = {
    get: async (key: string | null) =>
      key === null ? {...stored} : key in stored ? {[key]: stored[key]} : {},
    set: async (items: Record<string, unknown>) => {
      Object.assign(stored, structuredClone(items));
      notify();
    },
    remove: async (keys: string | string[]) => {
      for (const key of [keys].flat()) {
        delete stored[key];
      }
      notify();
    },
    onChanged: {
      addListener: (listener: () => void) => changeListeners.push(listener),
    },
  };

  vi.stubGlobal('chrome', {
    storage: {local},
    identity: {
      getRedirectURL: () =>
        'https://lamnnmppfjplhgghinjhkjiacbfbdikh.chromiumapp.org/',
      launchWebAuthFlow,
    },
    runtime: {
      id: extensionId,
      getURL: (path: string) => `chrome-extension://test/${path}`,
    },
    tabs: {
      create: async ({url}: {url: string}) => {
        openedTabs.push(url);
      },
    },
  });
  return {stored, openedTabs, launchWebAuthFlow};
}
