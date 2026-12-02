# CrunchyDragon: PR/FAQ

Status: draft for a build / don't build decision. Written 18 November 2026.
The press release describes the finished product as if it had shipped. The quotes in it are illustrative, not real. Every number in the FAQ comes from tests run on one account (Germany, 2,006 history rows) unless stated otherwise.

---

## Press release

### CrunchyDragon brings your whole Crunchyroll history to MyAnimeList in one sitting

*A small Chrome extension for people whose anime list fell years behind what they actually watched. No cookie copying, no scripts, no account risk.*

**Target date: to be set.** CrunchyDragon is a Chrome extension that reads the watch history Crunchyroll already shows you and uses it to bring your MyAnimeList up to date. You open your History page, scroll to the bottom, review a list of proposed changes, and press Apply.

Most people who watch on Crunchyroll and keep a list on MyAnimeList end up with a list that is wrong. Crunchyroll knows every episode they have watched; MyAnimeList only knows what they remembered to type in. One list we looked at held 115 entries while the Crunchyroll account behind it had 229 series and 1,629 finished episodes. Recommendations built on that list suggested shows the owner had already watched or abandoned.

The existing ways to fix this are unattractive. Entering two years of history by hand takes hours. MAL-Sync tracks only what you watch from now on. Export scripts need you to copy a login cookie out of your browser and call Crunchyroll's private interface from outside it, which Crunchyroll's terms prohibit.

CrunchyDragon takes a different route. It only listens to the data your own browser loads when you look at your History page. It works out which MyAnimeList entry each episode belongs to using the episode's original air date, which turns out to be far more reliable than Crunchyroll's season names. Then it shows you every change before making it.

"I wanted my list to be true without spending a weekend on it or handing my login to a script," said the project's maintainer. "The data was already on my screen. It just needed carrying across."

**How it works**

1. Install the extension and log in to MyAnimeList through it once.
2. Open Crunchyroll's History page and scroll to the end. A counter shows what has been collected.
3. Review the preview: one row per show, with what your list says now and what would change.
4. Untick anything you disagree with and press Apply.

CrunchyDragon never changes your scores, never lowers an episode count, and never downgrades a show you marked completed.

"It found forty shows I'd forgotten I finished," said one early user. "I unticked three rows and pressed the button."

CrunchyDragon is shared privately as a zip file among friends. It is not on the Chrome Web Store.

---

## Customer FAQ

**Does it need my Crunchyroll password or cookie?**
No. It reads responses your browser receives while you are logged in and looking at your own History page.

**Can Crunchyroll ban me for using it?**
It makes no requests to Crunchyroll, so from their side it looks like you scrolling your history. That is the same approach MAL-Sync has used for years. It is still an unofficial tool, and nobody can promise zero risk.

**Will it get everything right?**
No. In our test, 1,784 of 1,808 episodes (98.7%) were placed into exactly one MyAnimeList entry. The remaining 24 are listed as skipped for you to add by hand. "Placed" means one entry fit; a few specials still landed in the wrong entry, which is why there is a preview.

**What can't it see?**
Shows Crunchyroll has removed from your region. In the test account, 46 of 2,006 history rows came back empty for that reason. Anything you watched elsewhere is also invisible to it.

**What happens to shows I started and abandoned?**
Undecided. The current proposal is to add partly watched shows as "watching" and to skip shows where you never finished an episode.

**Do I have to switch Crunchyroll to English?**
No. It works in any language. English gives slightly cleaner names.

**Does it keep my list in sync afterwards?**
No. Run it again whenever you like and it proposes only what is new. For live tracking, use MAL-Sync alongside it.

**Does it work with AniList, Firefox, or manga?**
No.

---

## Internal FAQ

**What have we actually proven?**
- Crunchyroll's History page delivers the complete history (2,006 rows back to August 2024) in the page's own requests, 100 rows at a time.
- Each row carries the original air date, a language-independent season key, and an English URL name.
- Matching by URL name plus air date placed 98.7% of episodes, using the Tenrai API for lookups.
- An English and a German capture of the same account contain the same rows.

**What have we not proven?**
- **Writing to MyAnimeList.** Nothing has been tested: the login flow from an extension, the update calls, the rate limits. This is the largest unknown.
- **Capturing inside an extension.** MAL-Sync's code shows it can be done; we have only done it with a manually saved file.
- **AniList as the lookup service.** It is the preferred choice, but the full run used Tenrai. Later seasons and split seasons are untested on AniList.
- **Other accounts.** One account, one region. A friend's history may hit cases this one doesn't.
- **Correctness of the 98.7%.** Nobody has checked the placements by hand. Three entries received one episode more than they contain.

**What does it depend on?**
- Crunchyroll keeping its History responses in their current shape. MAL-Sync's issue tracker shows Crunchyroll changes things without notice, and its maintainer calls their data consistency bad.
- A free public anime API (AniList or Tenrai) staying up and keeping its rate limits.
- A MyAnimeList API client that one person registers and everyone's copy uses.

**What does it cost?**
No money. The cost is time: building it, and fixing it when Crunchyroll changes something. I can't give a reliable estimate before the MyAnimeList write path has been tried; reading and matching are largely worked out, writing and the preview screen are not started.

**Who is it for, really?**
You and a handful of friends, each using it a few times a year. That is a small audience for something that needs upkeep.

**What are the alternatives?**
- **CrunchyExporter:** exists today and does the job, but needs the login cookie and breaks Crunchyroll's terms.
- **A one-off script for your own list:** the matching code from this investigation could produce your import file directly. That is much less work, but it helps only you, and your friends would each need a capture file and someone to run it.
- **Do nothing:** keep MAL-Sync for new watching and accept the gap.

**What would make this a failure even if it works?**
- It overwrites something a person set by hand.
- A friend's account gets flagged.
- It needs fixing every time anyone wants to use it.

**What decisions are still open?**
1. How to treat abandoned and barely started shows.
2. AniList or Tenrai for lookups.
3. Who registers and owns the MyAnimeList API client.

**What is the cheapest next step if we go ahead?**
A throwaway test of the riskiest part: log in to MyAnimeList from a bare extension and update one entry. If that works, the rest is assembly. If it doesn't, we have saved the effort of building everything else.

---

## Building and using it

The extension was built after this document was written. The code is in `src/`.

| Command | What it does |
|---|---|
| `npm install` | Installs the development tools. |
| `npm run build` | Builds the extension into `dist/`, which Chrome loads unpacked. |
| `npm run zip` | Builds and writes `release/crunchydragon-<version>.zip` for friends. |
| `npm run check` | Runs the type check, the lint and all tests. |
| `npm run fixture -- <capture.har> <fixture.json>` | Reduces a capture to a sanitised test fixture. |
| `npm run record-lookups -- <fixture.json> <candidates.json>` | Records AniList lookup results for a fixture. |

- `docs/INSTALL.md`: how a friend installs and uses the zip.
- `test/fixtures/`: not published. Tests that need a recorded capture are skipped until you create your own fixtures with the two commands above, named `history.{en,de}.json` and `anilist_candidates.{en,de}.json`.

### Using your own MyAnimeList app

The published manifest has no `key`, so Chrome gives your unpacked build its own extension ID, and the MyAnimeList client in `src/mal/oauth.ts` will not accept it. To log in:

1. Load `dist/` unpacked once and note the extension ID that Chrome shows.
2. Register an app at https://myanimelist.net/apiconfig with the redirect URL `https://<your-extension-id>.chromiumapp.org/`.
3. Set `MAL_CLIENT_ID` and `EXPECTED_EXTENSION_ID` in `src/mal/oauth.ts` to your values and rebuild.
4. To keep the same ID across machines, add your own `key` to `src/manifest.json`.
