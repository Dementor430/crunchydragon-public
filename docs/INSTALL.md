# CrunchyDragon: install and use

CrunchyDragon brings your MyAnimeList (MAL) anime list up to date from your Crunchyroll watch history. It only listens to what your own Crunchyroll History page loads. It does not need your Crunchyroll password, and it sends nothing to Crunchyroll.

You need Google Chrome on a computer, a Crunchyroll account and a MyAnimeList account. The whole run takes about ten minutes.

## 1. Install

1. Unzip `crunchydragon-<version>.zip`. You get a folder named `crunchydragon`. Put it somewhere it can stay, because Chrome loads the extension from this folder every time it starts.
2. In Chrome, open `chrome://extensions`.
3. Turn on **Developer mode** (switch at the top right).
4. Press **Load unpacked** and choose the `crunchydragon` folder (the one that contains `manifest.json`).
5. Check the ID on the CrunchyDragon card. It must be exactly:

   `lamnnmppfjplhgghinjhkjiacbfbdikh`

   The MyAnimeList login only works with this ID. If the ID is different, remove the extension, unzip the file again and load the folder without changing anything in it.
6. Press the puzzle icon in Chrome's toolbar and pin CrunchyDragon, so its icon stays visible.

Chrome may show a "Disable developer mode extensions" message when it starts. Close the message. Do not press Disable.

## 2. Connect MyAnimeList

1. Press the CrunchyDragon icon, then **Review changes**. A new tab opens.
2. Press **Connect MyAnimeList**. A MyAnimeList window opens.
3. Log in if asked, then press **Allow**.
4. The tab now shows "Connected to MyAnimeList as <your name>".

## 3. Collect your Crunchyroll history

1. Press the CrunchyDragon icon, then **Open Crunchyroll History**. Log in to Crunchyroll if asked.
2. Scroll down the History page. Each time more rows load, the number on the CrunchyDragon icon rises.
3. Keep scrolling until no more rows load. The number on the icon turns green, and the popup shows "End of history reached: yes".

If the counter stays at 0, reload the History page once and scroll again. If it still stays at 0, Crunchyroll has changed its page. Tell Lars.

## 4. Review and apply

1. Press the CrunchyDragon icon, then **Review changes**. The first time, looking up your shows takes about a minute.
2. Read the list **Proposed changes**. Each row shows what MyAnimeList says now and what it would say after Apply. The show name links to its MyAnimeList page.
3. Untick every row you do not agree with. CrunchyDragon remembers these rows and shows them unticked next time.
4. Read the list **Skipped**. These episodes could not be matched. Add them by hand on MyAnimeList if you want them.
5. Press **Apply ticked changes**. Each row shows "Updated" when it is done. A long list takes a few minutes, because the changes are sent one at a time.
6. Press **Refresh preview**. The rows you applied are gone.

CrunchyDragon never changes a score, never lowers an episode count and never changes a show you marked as completed. Shows where you did not finish a single episode are left out.

## Later runs

Open the Crunchyroll History page and scroll until the number on the icon turns green. This happens after a few pages, because the older rows are already stored. Then press **Review changes** again. Only new changes are proposed.

## Remove CrunchyDragon

1. In the Review tab, press **Disconnect MyAnimeList**. This deletes the login from the extension.
2. Open `chrome://extensions` and press **Remove** on the CrunchyDragon card. This deletes the collected history too.

MyAnimeList did not offer a page to revoke an app's access when this guide was written. After the two steps above, no copy of the login exists any more. If you want MyAnimeList itself to cancel the access, check **Account Settings** on MyAnimeList for a list of connected apps, or ask MyAnimeList support.

## Good to know

- Any Crunchyroll site language works. English gives the cleanest show names.
- Shows that Crunchyroll removed from your region have no details in the history and cannot be matched. The Skipped section tells you how many rows this affects.
- **Forget collected data** in the popup deletes the stored history. Your MyAnimeList login stays.
- For live tracking while you watch, use MAL-Sync next to CrunchyDragon.
