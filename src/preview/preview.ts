import {createAniListSearch} from '../lookup/anilist';
import {MalClient, createMalClient} from '../mal/client';
import {connectMyAnimeList} from '../mal/connect';
import {extensionIdProblem} from '../mal/oauth';
import {ReconnectRequiredError} from '../mal/types';
import {ApplyOutcome, applyRows} from '../plan/apply';
import {PlanRow} from '../plan/planner';
import {
  loadActiveHistory,
  loadDeclined,
  loadLookupCache,
  saveDeclined,
  saveLookupCache,
  tokenStore,
} from '../storage/storage';
import {byId, element, show} from '../ui/dom';
import {Preview, SkippedGroup, buildPreview} from './build_preview';
import {
  declinedAfterReview,
  describeCurrent,
  describeOutcome,
  describeProposed,
  describeReason,
} from './view_model';

interface RenderedRow {
  row: PlanRow;
  checkbox: HTMLInputElement;
  resultCell: HTMLTableCellElement;
}

const wait = (milliseconds: number) =>
  new Promise<void>(resolve => setTimeout(resolve, milliseconds));

const client: MalClient = createMalClient({
  fetch: (input, init) => fetch(input, init),
  tokenStore,
  now: () => Date.now(),
});

let malUserName = '';
let declinedMalIds: number[] = [];
let renderedRows: RenderedRow[] = [];
let applying = false;

function setStatus(text: string | null): void {
  byId('status').textContent = text ?? '';
  show(byId('status'), text !== null);
}

function setProblem(text: string | null): void {
  byId('problem').textContent = text ?? '';
  show(byId('problem'), text !== null);
}

function showConnectPanel(): void {
  setStatus(null);
  byId('account').textContent = 'MyAnimeList is not connected.';
  show(byId('connectPanel'), true);
  show(byId('previewPanel'), false);
  show(byId('disconnect'), false);
}

function tickedCount(): number {
  return renderedRows.filter(rendered => rendered.checkbox.checked).length;
}

function updateApplyButton(): void {
  const button = byId<HTMLButtonElement>('apply');
  const count = tickedCount();
  byId<HTMLInputElement>('tickAll').checked =
    count > 0 && count === renderedRows.length;
  button.textContent = `Apply ${count} ticked change${count === 1 ? '' : 's'}`;
  button.disabled = count === 0;
}

async function rememberDeclined(): Promise<void> {
  declinedMalIds = declinedAfterReview(
    declinedMalIds,
    renderedRows.map(rendered => ({
      malId: rendered.row.malId,
      ticked: rendered.checkbox.checked,
    })),
  );
  await saveDeclined(malUserName, declinedMalIds);
}

function renderChangeRow(row: PlanRow): RenderedRow {
  const checkbox = element('input', {type: 'checkbox', checked: !row.declined});
  checkbox.addEventListener('change', () => {
    updateApplyButton();
    void rememberDeclined();
  });
  const resultCell = element('td');
  const link = element(
    'a',
    {href: row.malUrl, target: '_blank', rel: 'noreferrer'},
    [row.title],
  );
  byId('changeRows').append(
    element('tr', {}, [
      element('td', {}, [checkbox]),
      element('td', {}, [link]),
      element('td', {}, [describeCurrent(row.current, row.episodeTotal)]),
      element('td', {}, [describeProposed(row)]),
      resultCell,
    ]),
  );
  return {row, checkbox, resultCell};
}

function renderSkippedRow(group: SkippedGroup): void {
  byId('skippedRows').append(
    element('tr', {}, [
      element('td', {}, [group.seriesTitle]),
      element('td', {}, [group.watchedEpisodeLabels.join(', ')]),
      element('td', {}, [describeReason(group.reason)]),
    ]),
  );
}

function skippedNotes(preview: Preview): string {
  const notes: string[] = [];
  if (preview.rowsWithoutEpisodeData > 0) {
    notes.push(
      `${preview.rowsWithoutEpisodeData} history rows belong to shows that Crunchyroll removed from your region. Crunchyroll sends no details for them, so they cannot be matched.`,
    );
  }
  if (preview.unfinishedEpisodesNotPlaced > 0) {
    notes.push(
      `${preview.unfinishedEpisodesNotPlaced} episodes that you started but did not finish could not be placed. They would not have changed your list.`,
    );
  }
  return notes.join(' ');
}

function render(preview: Preview): void {
  byId('changeRows').replaceChildren();
  byId('skippedRows').replaceChildren();
  renderedRows = preview.rows.map(renderChangeRow);
  preview.skipped.forEach(renderSkippedRow);

  byId('summary').textContent =
    `Collected history: ${preview.episodesInHistory} episodes of ${preview.seriesInHistory} shows. ` +
    `${preview.rows.length} MyAnimeList entries would change.`;
  show(byId('incomplete'), !preview.collectedToTheEnd);
  show(byId('changes'), preview.rows.length > 0);
  show(byId('noChanges'), preview.rows.length === 0);
  show(byId('skipped'), preview.skipped.length > 0);
  show(byId('noSkipped'), preview.skipped.length === 0);
  byId('skippedNotes').textContent = skippedNotes(preview);
  show(byId('previewPanel'), true);
  byId<HTMLInputElement>('tickAll').disabled = false;
  showApplyResult(null);
  showApplyProgress('', false);
  updateApplyButton();
}

async function buildAndRender(): Promise<void> {
  setProblem(null);
  show(byId('connectPanel'), false);
  show(byId('previewPanel'), false);
  try {
    setStatus('Reading your MyAnimeList…');
    malUserName = await client.readUserName();
    byId('account').textContent = `Connected to MyAnimeList as ${malUserName}.`;
    show(byId('disconnect'), true);

    const collected = await loadActiveHistory();
    if (collected.rows.length === 0) {
      setStatus(
        'No watch history was collected yet. Open Crunchyroll, go to History and scroll to the bottom. Then refresh this page.',
      );
      return;
    }
    const malList = await client.readAnimeList();
    declinedMalIds = await loadDeclined(malUserName);

    setStatus('Looking up your shows on AniList…');
    const search = createAniListSearch({
      fetch: (input, init) => fetch(input, init),
      wait,
      onProgress: (done, total) =>
        setStatus(
          `Looking up your shows on AniList: ${done} of ${total} names…`,
        ),
    });
    const preview = await buildPreview({
      collected,
      lookupCache: await loadLookupCache(),
      search,
      malList,
      declinedMalIds,
      now: new Date(),
    });
    setStatus(null);
    render(preview);
    await saveLookupCache(preview.lookupCache);
  } catch (error) {
    if (error instanceof ReconnectRequiredError) {
      showConnectPanel();
      return;
    }
    setStatus(null);
    setProblem(error instanceof Error ? error.message : String(error));
  }
}

function showOutcome(outcome: ApplyOutcome): void {
  const rendered = renderedRows.find(
    candidate => candidate.row.malId === outcome.malId,
  );
  if (rendered) {
    rendered.resultCell.textContent = describeOutcome(outcome);
    rendered.resultCell.className = `result-${outcome.state}`;
  }
}

function showApplyProgress(buttonText: string, busy: boolean): void {
  const button = byId<HTMLButtonElement>('apply');
  button.textContent = buttonText;
  button.classList.toggle('busy', busy);
  button.setAttribute('aria-busy', String(busy));
}

function showApplyResult(text: string | null): void {
  byId('applyResult').textContent = text ?? '';
  show(byId('applyResult'), text !== null);
}

async function apply(): Promise<void> {
  const ticked = renderedRows.filter(rendered => rendered.checkbox.checked);
  if (applying || ticked.length === 0) {
    return;
  }
  applying = true;
  byId<HTMLButtonElement>('disconnect').disabled = true;
  byId<HTMLButtonElement>('apply').disabled = true;
  byId<HTMLButtonElement>('refresh').disabled = true;
  byId<HTMLInputElement>('tickAll').disabled = true;
  renderedRows.forEach(rendered => (rendered.checkbox.disabled = true));
  setProblem(null);
  await rememberDeclined();

  let done = 0;
  showApplyResult(null);
  showApplyProgress(`Writing 0 of ${ticked.length}…`, true);
  setStatus(`Writing to MyAnimeList: 0 of ${ticked.length}…`);
  const outcomes = await applyRows(
    ticked.map(rendered => rendered.row),
    {
      client,
      wait,
      onOutcome: outcome => {
        done += 1;
        showOutcome(outcome);
        showApplyProgress(`Writing ${done} of ${ticked.length}…`, true);
        setStatus(`Writing to MyAnimeList: ${done} of ${ticked.length}…`);
      },
    },
  );
  const applied = outcomes.filter(
    outcome => outcome.state === 'applied',
  ).length;
  const notApplied = outcomes.length - applied;
  const summary = `Done. ${applied} updated, ${notApplied} not updated. Press "Refresh preview" to compare with your list again.`;
  setStatus(summary);
  showApplyResult(summary);
  showApplyProgress('Finished', false);
  byId<HTMLButtonElement>('refresh').disabled = false;
  byId<HTMLButtonElement>('disconnect').disabled = false;
  applying = false;
}

function tickOrUntickAll(): void {
  const ticked = byId<HTMLInputElement>('tickAll').checked;
  renderedRows.forEach(rendered => (rendered.checkbox.checked = ticked));
  updateApplyButton();
  void rememberDeclined();
}

async function connect(): Promise<void> {
  setProblem(null);
  try {
    await connectMyAnimeList(tokenStore);
    await buildAndRender();
  } catch (error) {
    setProblem(error instanceof Error ? error.message : String(error));
  }
}

async function disconnect(): Promise<void> {
  await tokenStore.clear();
  showConnectPanel();
}

async function start(): Promise<void> {
  byId('connect').addEventListener('click', () => void connect());
  byId('disconnect').addEventListener('click', () => void disconnect());
  byId('apply').addEventListener('click', () => void apply());
  byId('tickAll').addEventListener('change', tickOrUntickAll);
  byId('refresh').addEventListener('click', () => void buildAndRender());
  const idProblem = extensionIdProblem(chrome.runtime.id);
  if (idProblem) {
    setProblem(idProblem);
    return;
  }
  if (await tokenStore.load()) {
    await buildAndRender();
  } else {
    showConnectPanel();
  }
}

void start();
