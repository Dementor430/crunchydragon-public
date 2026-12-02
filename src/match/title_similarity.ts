const CONTAINMENT_SCORE = 0.9;
const SHORT_CONTAINMENT_SCORE = 0.5;
const SHORTEST_NAME_TRUSTED_FOR_CONTAINMENT = 5;

export function normaliseTitle(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function matchingCharacterCount(first: string, second: string): number {
  if (first.length === 0 || second.length === 0) {
    return 0;
  }
  let longest = 0;
  let endInFirst = 0;
  let endInSecond = 0;
  let previousRow = new Array<number>(second.length + 1).fill(0);
  for (let i = 1; i <= first.length; i++) {
    const currentRow = new Array<number>(second.length + 1).fill(0);
    for (let j = 1; j <= second.length; j++) {
      if (first[i - 1] !== second[j - 1]) {
        continue;
      }
      const length = (previousRow[j - 1] ?? 0) + 1;
      currentRow[j] = length;
      if (length > longest) {
        longest = length;
        endInFirst = i;
        endInSecond = j;
      }
    }
    previousRow = currentRow;
  }
  if (longest === 0) {
    return 0;
  }
  return (
    longest +
    matchingCharacterCount(
      first.slice(0, endInFirst - longest),
      second.slice(0, endInSecond - longest),
    ) +
    matchingCharacterCount(first.slice(endInFirst), second.slice(endInSecond))
  );
}

export function similarityRatio(first: string, second: string): number {
  const totalLength = first.length + second.length;
  if (totalLength === 0) {
    return 1;
  }
  return (2 * matchingCharacterCount(first, second)) / totalLength;
}

function containsWords(longer: string, shorter: string): boolean {
  return ` ${longer} `.includes(` ${shorter} `);
}

function relatednessOfNames(first: string, second: string): number {
  const ratio = similarityRatio(first, second);
  if (!containsWords(first, second) && !containsWords(second, first)) {
    return ratio;
  }
  const shorterLength = Math.min(first.length, second.length);
  const containment =
    shorterLength >= SHORTEST_NAME_TRUSTED_FOR_CONTAINMENT
      ? CONTAINMENT_SCORE
      : SHORT_CONTAINMENT_SCORE;
  return Math.max(ratio, containment);
}

export function titleRelatedness(
  seriesNames: string[],
  candidateTitles: string[],
): number {
  const targets = seriesNames.map(normaliseTitle).filter(Boolean);
  const names = candidateTitles.map(normaliseTitle).filter(Boolean);
  let best = 0;
  for (const target of targets) {
    for (const name of names) {
      best = Math.max(best, relatednessOfNames(target, name));
    }
  }
  return best;
}
