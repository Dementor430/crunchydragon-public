import {existsSync, readFileSync} from 'node:fs';
import {HistoryRow, parseHistoryRows} from '../src/history/history_row';

export type FixtureLanguage = 'en' | 'de';

export function fixturePath(language: FixtureLanguage): string {
  return `test/fixtures/history.${language}.json`;
}

export function candidatesPath(language: FixtureLanguage): string {
  return `test/fixtures/anilist_candidates.${language}.json`;
}

export const recordedFixturesExist = (['en', 'de'] as const).every(
  language =>
    existsSync(fixturePath(language)) && existsSync(candidatesPath(language)),
);

export function loadRawFixture(
  language: FixtureLanguage,
): Array<Record<string, unknown>> {
  return JSON.parse(readFileSync(fixturePath(language), 'utf8'));
}

export function loadHistoryFixture(language: FixtureLanguage): HistoryRow[] {
  const rowsWithIds = loadRawFixture(language).map((row, index) => ({
    ...row,
    id: `fixture-row-${index}`,
  }));
  return parseHistoryRows(rowsWithIds);
}
