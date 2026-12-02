import {readFileSync, writeFileSync} from 'node:fs';
import {parseHistoryRows} from '../src/history/history_row';
import {normaliseHistory} from '../src/history/normalise';
import {createAniListSearch} from '../src/lookup/anilist';
import {lookUpSeries} from '../src/lookup/series_lookup';

async function main(): Promise<void> {
  const [fixturePath, outputPath] = process.argv.slice(2);
  if (!fixturePath || !outputPath) {
    console.error(
      'Usage: tsx scripts/record_lookups.ts <history fixture> <candidates.json>',
    );
    process.exit(1);
  }
  const rawRows: Array<Record<string, unknown>> = JSON.parse(
    readFileSync(fixturePath, 'utf8'),
  );
  const rows = parseHistoryRows(
    rawRows.map((row, index) => ({...row, id: `fixture-row-${index}`})),
  );
  const {series} = normaliseHistory(rows);
  const search = createAniListSearch({
    fetch,
    wait: milliseconds =>
      new Promise(resolve => setTimeout(resolve, milliseconds)),
    onProgress: (done, total) => console.log(`searched ${done} of ${total}`),
  });
  const {candidates} = await lookUpSeries(series, {}, search, Date.now());
  const lines = Object.entries(candidates).map(
    ([seriesId, list]) =>
      `${JSON.stringify(seriesId)}: ${JSON.stringify(list)}`,
  );
  writeFileSync(outputPath, '{\n' + lines.join(',\n') + '\n}\n');
  console.log(`${outputPath}: ${series.length} series`);
}

void main();
