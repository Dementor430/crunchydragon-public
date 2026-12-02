import {readFileSync} from 'node:fs';
import {beforeAll, describe, expect, it} from 'vitest';
import {
  FixtureLanguage,
  fixturePath,
  loadHistoryFixture,
  loadRawFixture,
  recordedFixturesExist,
} from './fixture_loader';

const ALLOWED_ROW_KEYS = ['date_played', 'fully_watched', 'panel', 'playhead'];
const ALLOWED_PANEL_KEYS = ['episode_metadata'];
const ALLOWED_EPISODE_KEYS = [
  'duration_ms',
  'episode',
  'episode_air_date',
  'episode_number',
  'identifier',
  'series_id',
  'series_slug_title',
  'series_title',
];

const FORBIDDEN_PATTERNS: Array<[string, RegExp]> = [
  [
    'account or profile ID',
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  ],
  ['signed token', /eyJ[A-Za-z0-9_-]{8,}/],
  ['email address', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/],
  ['authorization header', /bearer\s+[A-Za-z0-9._-]{8,}/i],
  [
    'credential field name',
    /"[^"]*(token|cookie|secret|password|authorization|session|account|profile|email|user_?id|external_id)[^"]*"\s*:/i,
  ],
  ['long opaque value', /"[A-Za-z0-9+/_=]{40,}"/],
];

function unexpectedKeys(value: unknown, allowed: string[]): string[] {
  return Object.keys(value as object).filter(key => !allowed.includes(key));
}

describe.skipIf(!recordedFixturesExist).each<FixtureLanguage>(['en', 'de'])(
  'history fixture %s',
  language => {
    let rawRows: Array<Record<string, unknown>> = [];
    let fixtureText = '';
    beforeAll(() => {
      rawRows = loadRawFixture(language);
      fixtureText = readFileSync(fixturePath(language), 'utf8');
    });

    it('contains only the history fields listed in the design', () => {
      const offending = new Set<string>();
      for (const row of rawRows) {
        unexpectedKeys(row, ALLOWED_ROW_KEYS).forEach(key =>
          offending.add(key),
        );
        if (row.panel === undefined) {
          continue;
        }
        const panel = row.panel as Record<string, unknown>;
        unexpectedKeys(panel, ALLOWED_PANEL_KEYS).forEach(key =>
          offending.add(`panel.${key}`),
        );
        unexpectedKeys(panel.episode_metadata, ALLOWED_EPISODE_KEYS).forEach(
          key => offending.add(`panel.episode_metadata.${key}`),
        );
      }
      expect([...offending]).toEqual([]);
    });

    it.each(FORBIDDEN_PATTERNS)('contains no %s', (_name, pattern) => {
      expect(pattern.test(fixtureText)).toBe(false);
    });

    it('has the row counts of the recorded capture', () => {
      const rows = loadHistoryFixture(language);
      const rowsWithEpisode = rows.filter(row => row.episode !== null);
      const seriesIds = new Set(
        rowsWithEpisode.map(row => row.episode!.seriesId),
      );
      expect(rows.length).toBe(2006);
      expect(rowsWithEpisode.length).toBe(1960);
      expect(seriesIds.size).toBe(229);
    });
  },
);
