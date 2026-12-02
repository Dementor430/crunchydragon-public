const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function dayNumber(isoDate: string): number {
  return Math.round(
    Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) / MS_PER_DAY,
  );
}

export function todayIsoDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}
