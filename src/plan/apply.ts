import {MalClient} from '../mal/client';
import {MalBlockedError, ReconnectRequiredError} from '../mal/types';
import {PlanRow, rowsChangedOnMal, safetyViolation} from './planner';

export const DELAY_BETWEEN_WRITES_MS = 1200;

export type ApplyOutcome =
  | {malId: number; state: 'applied'}
  | {malId: number; state: 'failed'; message: string}
  | {malId: number; state: 'not_sent'; message: string};

export const CHANGED_ON_MAL_MESSAGE =
  'Not sent: this entry changed on MyAnimeList after the preview was built. Refresh the preview.';

export interface ApplyEnvironment {
  client: Pick<MalClient, 'updateEntry' | 'readAnimeList'>;
  wait: (milliseconds: number) => Promise<void>;
  onOutcome?: (outcome: ApplyOutcome) => void;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function applyRows(
  rows: PlanRow[],
  environment: ApplyEnvironment,
): Promise<ApplyOutcome[]> {
  const outcomes: ApplyOutcome[] = [];
  const record = (outcome: ApplyOutcome) => {
    outcomes.push(outcome);
    environment.onOutcome?.(outcome);
  };
  let stoppedBecause: string | null = null;
  let sentBefore = false;
  let changedOnMal = new Set<number>();
  try {
    changedOnMal = rowsChangedOnMal(
      rows,
      await environment.client.readAnimeList(),
    );
  } catch (error) {
    stoppedBecause = `Not sent: ${messageOf(error)}`;
  }

  for (const row of rows) {
    if (stoppedBecause) {
      record({malId: row.malId, state: 'not_sent', message: stoppedBecause});
      continue;
    }
    if (changedOnMal.has(row.malId)) {
      record({
        malId: row.malId,
        state: 'not_sent',
        message: CHANGED_ON_MAL_MESSAGE,
      });
      continue;
    }
    const violation = safetyViolation(row);
    if (violation) {
      record({
        malId: row.malId,
        state: 'not_sent',
        message: `Held back: ${violation}.`,
      });
      continue;
    }
    if (sentBefore) {
      await environment.wait(DELAY_BETWEEN_WRITES_MS);
    }
    sentBefore = true;
    try {
      await environment.client.updateEntry(row.malId, row.change);
      record({malId: row.malId, state: 'applied'});
    } catch (error) {
      record({malId: row.malId, state: 'failed', message: messageOf(error)});
      if (
        error instanceof MalBlockedError ||
        error instanceof ReconnectRequiredError
      ) {
        stoppedBecause = `Not sent: ${messageOf(error)}`;
      }
    }
  }
  return outcomes;
}
