import {readFileSync, writeFileSync} from 'node:fs';

interface HarEntry {
  request: {
    url: string;
    headers: Array<{name: string; value: string}>;
    cookies?: Array<{name: string; value: string}>;
    postData?: {text?: string};
  };
  response: {
    headers: Array<{name: string; value: string}>;
    cookies?: Array<{name: string; value: string}>;
    content: {text?: string; encoding?: string};
  };
}

type JsonObject = Record<string, unknown>;

const EPISODE_FIELDS = [
  'series_id',
  'series_title',
  'series_slug_title',
  'identifier',
  'episode',
  'episode_number',
  'episode_air_date',
  'duration_ms',
] as const;

const ROW_FIELDS = ['date_played', 'playhead', 'fully_watched'] as const;

const SECRET_HEADER_PATTERN =
  /authorization|cookie|token|api-key|anonymous-id/i;
const SECRET_KEY_PATTERN =
  /token|secret|password|email|account|profile|user_?id|external_id|username/i;
const UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const SHORTEST_SECRET_WORTH_CHECKING = 8;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function responseText(entry: HarEntry): string {
  const {text = '', encoding} = entry.response.content;
  return encoding === 'base64'
    ? Buffer.from(text, 'base64').toString('utf8')
    : text;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isWatchHistoryRequest(entry: HarEntry): boolean {
  return new URL(entry.request.url).pathname.endsWith('/watch-history');
}

function pick(source: JsonObject, fields: readonly string[]): JsonObject {
  const picked: JsonObject = {};
  for (const field of fields) {
    if (field in source) {
      picked[field] = source[field];
    }
  }
  return picked;
}

function reduceRow(row: JsonObject): JsonObject {
  const reduced = pick(row, ROW_FIELDS);
  const panel = isObject(row.panel) ? row.panel : {};
  if (isObject(panel.episode_metadata)) {
    reduced.panel = {
      episode_metadata: pick(panel.episode_metadata, EPISODE_FIELDS),
    };
  }
  return reduced;
}

function collectSecretsFromJson(value: unknown, secrets: Set<string>): void {
  if (Array.isArray(value)) {
    value.forEach(item => collectSecretsFromJson(item, secrets));
    return;
  }
  if (!isObject(value)) {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_KEY_PATTERN.test(key) && typeof child === 'string') {
      secrets.add(child);
    }
    collectSecretsFromJson(child, secrets);
  }
}

function collectSecrets(entries: HarEntry[]): Set<string> {
  const secrets = new Set<string>();
  for (const entry of entries) {
    for (const message of [entry.request, entry.response]) {
      for (const header of message.headers) {
        if (SECRET_HEADER_PATTERN.test(header.name)) {
          secrets.add(header.value.replace(/^Bearer\s+/i, ''));
        }
      }
      for (const cookie of message.cookies ?? []) {
        secrets.add(cookie.value);
      }
    }
    for (const uuid of entry.request.url.match(UUID_PATTERN) ?? []) {
      secrets.add(uuid);
    }
    collectSecretsFromJson(
      parseJson(entry.request.postData?.text ?? ''),
      secrets,
    );
    if (!isWatchHistoryRequest(entry)) {
      collectSecretsFromJson(parseJson(responseText(entry)), secrets);
    }
  }
  return new Set(
    [...secrets].filter(
      secret => secret.length >= SHORTEST_SECRET_WORTH_CHECKING,
    ),
  );
}

function readHistoryRows(entries: HarEntry[]): JsonObject[] {
  const rows: JsonObject[] = [];
  for (const entry of entries.filter(isWatchHistoryRequest)) {
    const body = parseJson(responseText(entry));
    if (isObject(body) && Array.isArray(body.data)) {
      rows.push(...body.data.filter(isObject));
    }
  }
  return rows;
}

function main(): void {
  const [harPath, fixturePath] = process.argv.slice(2);
  if (!harPath || !fixturePath) {
    console.error(
      'Usage: tsx scripts/make_fixture.ts <capture.har> <fixture.json>',
    );
    process.exit(1);
  }
  const entries: HarEntry[] = JSON.parse(readFileSync(harPath, 'utf8')).log
    .entries;
  const rows = readHistoryRows(entries).map(reduceRow);
  const fixtureText =
    '[\n' + rows.map(row => JSON.stringify(row)).join(',\n') + '\n]\n';

  const secrets = collectSecrets(entries);
  const leaked = [...secrets].filter(secret => fixtureText.includes(secret));
  if (leaked.length > 0) {
    console.error(
      `Refusing to write ${fixturePath}: ${leaked.length} secret value(s) from the capture appear in the fixture.`,
    );
    process.exit(1);
  }
  writeFileSync(fixturePath, fixtureText);
  const withEpisode = rows.filter(row => 'panel' in row).length;
  console.log(
    `${fixturePath}: ${rows.length} rows, ${withEpisode} with episode data, ` +
      `checked against ${secrets.size} secret values from the capture`,
  );
}

main();
