import {
  empty, isBlank, linkedControl, modelValue, type LinkedControl, type LoadHandler, type LookupDataset,
} from './nexacro-control';
import {
  formControl, getTrainingRoot, hasTrainingDialog, isVisible, lookupPopups, visibleAttachmentDialog, type LookupField,
} from './training-form';

const lookups = {
  course: {
    field: 'edt_crsecNm', button: 'btn_crsecNm', search: 'View_VM00024466_btn_0', col: 1,
    direct: 'edt_inputCrsecNm', confirm: 'View_VM00024467_btn_0',
  },
  institution: { field: 'edt_edcInsttNm', button: 'btn_edcInsttNm', search: 'View_VM00023948_btn_0', col: 2, codeCol: 1 },
} as const;
const otherCourse = '기타교육과정';
const gridRowSuffix = '_div_url_grd_list_body_gridrow_';

function visibleLookup(doc: Document, field: LookupField): HTMLElement | undefined {
  const popups = lookupPopups(doc, field);
  return popups.length === 1 ? popups[0] : undefined;
}

const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

async function waitFor<T>(read: () => T | undefined, active: () => boolean, timeout = 2500): Promise<T | undefined> {
  const deadline = Date.now() + timeout;
  while (active() && Date.now() < deadline) {
    const result = read();
    if (result !== undefined) return result;
    await pause(40);
  }
  return undefined;
}

function searchControls(popup: HTMLElement, field: LookupField) {
  return {
    query: linkedControl(formControl(popup, lookups[field].field)),
    button: linkedControl(formControl(popup, lookups[field].search)),
    grid: linkedControl(formControl(popup, 'grd_list')),
  };
}

async function search(
  popup: HTMLElement, field: LookupField, term: string, signal: AbortSignal,
): Promise<LookupDataset | undefined> {
  const { query, button, grid } = searchControls(popup, field);
  const dataset = grid?.getBindDataset?.();
  if (!query?.set_value || !button?.click || !grid || !dataset ||
    typeof dataset.addEventHandler !== 'function' || typeof dataset.removeEventHandler !== 'function' ||
    signal.aborted) return undefined;
  return new Promise(resolve => {
    let finished = false;
    const timeout = setTimeout(() => finish(false), 8000);
    const abort = () => finish(false);
    const onLoad: LoadHandler = (_source, event) => {
      if (event.reason === 0) finish(!signal.aborted && (event.errorcode ?? 0) >= 0);
    };
    function finish(ok: boolean): void {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      try {
        dataset!.removeEventHandler('onload', onLoad, grid!);
        resolve(ok ? dataset : undefined);
      } catch {
        resolve(undefined);
      }
    }
    try {
      dataset.addEventHandler('onload', onLoad, grid);
      signal.addEventListener('abort', abort, { once: true });
      query.set_value!(term);
      if (modelValue(query) !== term || signal.aborted) finish(false);
      else button.click!();
    } catch {
      finish(false);
    }
  });
}

const normalizeName = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu, ' ');

const resultCellId = (popup: HTMLElement, row: number, col: number) =>
  `${popup.id}${gridRowSuffix}${row}_cell_${row}_${col}GridCellTextContainerElement`;

function resultCells(popup: HTMLElement, field: LookupField): HTMLElement[] {
  const prefix = popup.id + gridRowSuffix;
  const suffix = `_${lookups[field].col}GridCellTextContainerElement`;
  return [...popup.querySelectorAll<HTMLElement>(`[id^="${prefix}"][id$="${suffix}"]`)].filter(isVisible);
}

/** A loaded row that holds the searched name, with whatever else its lookup can compare on the screen. */
interface ResultRow {
  index: number;
  count?: number;
  code?: string;
}

function findInstitutionRow(_popup: HTMLElement, dataset: LookupDataset, name: string): ResultRow | undefined {
  if (typeof dataset.getRowCount !== 'function' || typeof dataset.getColumn !== 'function') return undefined;
  const count = dataset.getRowCount();
  if (!Number.isSafeInteger(count) || count < 1) return undefined;
  let index = -1;
  for (let row = 0; row < count; row++) {
    const value = dataset.getColumn(row, 'edcInsttNm');
    if (typeof value !== 'string' || normalizeName(value) !== name) continue;
    if (index !== -1) return undefined;
    index = row;
  }
  if (index === -1) return undefined;
  const value = dataset.getColumn(index, 'edcInsttCode');
  const code = typeof value === 'string' || (typeof value === 'number' && Number.isSafeInteger(value))
    ? String(value).trim() : '';
  return code ? { count, index, code } : undefined;
}

function institutionResultCell(
  popup: HTMLElement, _dataset: LookupDataset, name: string, { count, index, code }: ResultRow,
): HTMLElement | undefined {
  const cells = resultCells(popup, 'institution');
  if (cells.length !== count) return undefined;
  const matches = cells.filter(cell => normalizeName(cell.textContent ?? '') === name);
  const { col, codeCol } = lookups.institution;
  if (matches.length !== 1 || matches[0].id !== resultCellId(popup, index, col)) return undefined;
  const codeCells = popup.querySelectorAll<HTMLElement>(`[id="${resultCellId(popup, index, codeCol)}"]`);
  if (codeCells.length !== 1 || !isVisible(codeCells[0]) || codeCells[0].textContent?.trim() !== code) return undefined;
  return matches[0];
}

function readyLookup(popup: HTMLElement, field: LookupField): boolean {
  const { query, button, grid } = searchControls(popup, field);
  return !!query?.set_value && !!button?.click && !!grid?.getBindDataset?.();
}

/** Whether the popup still shows the results that `dataset` loaded for `term`. */
function showsResults(popup: HTMLElement, field: LookupField, term: string, dataset: LookupDataset): boolean {
  const { query, grid } = searchControls(popup, field);
  return !!query && modelValue(query) === term && grid?.getBindDataset?.() === dataset;
}

function findCourseRow(popup: HTMLElement, dataset: LookupDataset, name: string): ResultRow | undefined {
  const { grid } = searchControls(popup, 'course');
  if (typeof dataset.getRowCount !== 'function' || typeof grid?.getCellText !== 'function') return undefined;
  const count = dataset.getRowCount();
  let index: number | undefined;
  for (let row = 0; row < count; row++) {
    const text = grid.getCellText(row, lookups.course.col);
    if (typeof text !== 'string' || normalizeName(text) !== name) continue;
    if (index !== undefined) return undefined;
    index = row;
  }
  return index === undefined ? undefined : { index };
}

function courseResultCell(
  popup: HTMLElement, dataset: LookupDataset, name: string, { index }: ResultRow,
): HTMLElement | undefined {
  // With only a name to compare, a cell of an earlier list can look right. Wait until the loaded row agrees too.
  if (findCourseRow(popup, dataset, name)?.index !== index) return undefined;
  const id = resultCellId(popup, index, lookups.course.col);
  return resultCells(popup, 'course').find(cell => cell.id === id && normalizeName(cell.textContent ?? '') === name);
}

const results = {
  course: { findRow: findCourseRow, findCell: courseResultCell },
  institution: { findRow: findInstitutionRow, findCell: institutionResultCell },
} as const;

function selectRow(cell: HTMLElement, double: boolean): boolean {
  const target = cell.firstElementChild ?? cell;
  const view = cell.ownerDocument.defaultView!;
  const rect = target.getBoundingClientRect();
  const clientX = rect.left + rect.width / 2;
  const clientY = rect.top + rect.height / 2;
  if (!rect.width || !rect.height) return false;
  const base = { bubbles: true, cancelable: true, view, clientX, clientY, button: 0 };
  for (let detail = 1; detail <= (double ? 2 : 1) && target.isConnected; detail++) {
    const down = { ...base, detail, buttons: 1 };
    const up = { ...base, detail, buttons: 0 };
    target.dispatchEvent(new view.PointerEvent('pointerdown', { ...down, pointerType: 'mouse', pointerId: 1 }));
    target.dispatchEvent(new view.MouseEvent('mousedown', down));
    target.dispatchEvent(new view.PointerEvent('pointerup', { ...up, pointerType: 'mouse', pointerId: 1 }));
    target.dispatchEvent(new view.MouseEvent('mouseup', up));
    target.dispatchEvent(new view.MouseEvent('click', up));
  }
  if (double && target.isConnected) target.dispatchEvent(new view.MouseEvent('dblclick', { ...base, detail: 2 }));
  return true;
}

/** Cells of the generic course, which the popup lists on opening. */
function otherCourseCells(popup: HTMLElement): HTMLElement[] {
  return resultCells(popup, 'course').filter(cell => normalizeName(cell.textContent ?? '') === otherCourse);
}

function courseConfirm(popup: HTMLElement): LinkedControl | undefined {
  const control = linkedControl(formControl(popup, lookups.course.confirm));
  return control?.click ? control : undefined;
}

/** The field for a typed course name. KORUS keeps it locked until the generic course is selected. */
function directInput(popup: HTMLElement) {
  const wrapper = formControl(popup, lookups.course.direct);
  const input = wrapper?.querySelector('input');
  if (!input) return undefined;
  const control = linkedControl(wrapper);
  return { input, control, locked: input.disabled || input.readOnly || control?.enable === false };
}

async function enterCourse(popup: HTMLElement, value: string, active: () => boolean): Promise<boolean> {
  const generic = await waitFor(() => {
    if (!directInput(popup)) return undefined;
    const matches = otherCourseCells(popup);
    return matches.length === 1 ? matches[0] : undefined;
  }, active, 6000);
  if (!generic || !active()) return false;

  const direct = directInput(popup);
  if (!direct) return false;
  if (direct.locked && !selectRow(generic, false)) return false;

  const ready = await waitFor(() => {
    const direct = directInput(popup);
    const confirm = courseConfirm(popup);
    if (!direct || direct.locked || !direct.control?.set_value || !confirm) return undefined;
    return { input: direct.input, control: direct.control, confirm };
  }, active);
  if (!ready || !active() || !empty(ready.input.value) || !empty(modelValue(ready.control))) return false;
  ready.control.set_value!(value);
  if (modelValue(ready.control) !== value || !active()) return false;
  ready.confirm.click!();
  return true;
}

/**
 * Searches the open popup and selects the only row named `value`. The row comes from the results this search
 * loaded, and is selected only while its painted cell matches it. With `confirm`, one click selects the row and
 * `confirm` accepts it. Otherwise a double click does both.
 */
async function selectResult(
  popup: HTMLElement, field: LookupField, value: string, active: () => boolean, signal: AbortSignal,
  confirm?: LinkedControl,
): Promise<boolean> {
  const { findRow, findCell } = results[field];
  const dataset = await search(popup, field, value, signal);
  if (!dataset || !active()) return false;
  const name = normalizeName(value);
  const expected = findRow(popup, dataset, name);
  if (!expected) return false;
  const shown = () => active() && showsResults(popup, field, value, dataset);
  const readCell = () => findCell(popup, dataset, name, expected);
  // The bound dataset loads before Nexacro paints its result cells.
  const cell = await waitFor(readCell, shown);
  const unchanged = () => {
    if (!shown()) return false;
    const row = findRow(popup, dataset, name);
    return row?.index === expected.index && row.count === expected.count && row.code === expected.code &&
      readCell() === cell;
  };
  if (!cell || !unchanged() || !selectRow(cell, !confirm)) return false;
  if (!confirm) return true;
  if (!unchanged()) return false;
  confirm.click!();
  return true;
}

async function searchCourse(
  popup: HTMLElement, value: string, active: () => boolean, signal: AbortSignal,
): Promise<boolean> {
  // Searching before the opening list is shown could take that load for the results.
  const confirm = await waitFor(() =>
    otherCourseCells(popup).length && readyLookup(popup, 'course') ? courseConfirm(popup) : undefined, active, 6000);
  if (!confirm || !active()) return false;
  return selectResult(popup, 'course', value, active, signal, confirm);
}

async function pickInstitution(
  popup: HTMLElement, value: string, active: () => boolean, signal: AbortSignal,
): Promise<boolean> {
  if (!await waitFor(() => readyLookup(popup, 'institution') ? true : undefined, active, 6000)) return false;
  return selectResult(popup, 'institution', value, active, signal);
}

export interface LookupRequest {
  field: LookupField;
  value: string;
  /** Finds the course by name instead of entering it under the generic course row. */
  search?: boolean;
}

export interface LookupOutcome {
  applied: boolean;
  /** The owner cancelled, the user took over, or the form left the page. */
  cancelled: boolean;
}

export interface TrainingLookup {
  readonly pending: boolean;
  /**
   * Drives the KORUS popup until the form holds the value. `settled` runs in the same turn that ends `pending`.
   * One lookup runs at a time, so a second one settles as not applied before `start` returns.
   */
  start(root: HTMLElement, request: LookupRequest, settled: (outcome: LookupOutcome) => void): void;
  /** Stops the pending lookup when `owner` is the form that started it, visible or not. */
  cancel(owner: EventTarget | null): void;
}

export function createTrainingLookup(frame: Window): TrainingLookup {
  let ongoing: { root: HTMLElement; controller: AbortController } | undefined;
  return {
    get pending() { return !!ongoing; },
    start(root, request, settled) {
      if (ongoing) {
        settled({ applied: false, cancelled: false });
        return;
      }
      const controller = new AbortController();
      ongoing = { root, controller };
      void runLookup(frame, root, request, controller).catch(() => false).then(applied => {
        ongoing = undefined;
        const cancelled = controller.signal.aborted;
        settled({ applied: applied && !cancelled, cancelled });
      });
    },
    cancel(owner) {
      if (ongoing?.root === owner) ongoing?.controller.abort();
    },
  };
}

async function runLookup(
  frame: Window, root: HTMLElement, { field, value, search: searchable }: LookupRequest, controller: AbortController,
): Promise<boolean> {
  const doc = root.ownerDocument;
  const config = lookups[field];
  const parent = () => formControl(root, config.field);
  const trigger = linkedControl(formControl(root, config.button));
  const active = () => !controller.signal.aborted && getTrainingRoot(frame) === root;
  const safe = () => {
    const wrapper = parent();
    const control = linkedControl(wrapper);
    return active() && !!wrapper && !!control && isBlank(wrapper, control) && !visibleAttachmentDialog(doc);
  };
  if (!safe() || !trigger?.click || hasTrainingDialog(doc)) return false;

  let popup: HTMLElement | undefined;
  const manualInteraction = (event: Event) => {
    const target = event.target as Node | null;
    if (event.isTrusted && target && (popup?.contains(target) || root.contains(target))) controller.abort();
  };
  const manualEvents = ['pointerdown', 'keydown', 'input'];
  for (const event of manualEvents) doc.addEventListener(event, manualInteraction, true);
  // A cancel request sent to a removed form never reaches the document listener.
  const removalCheck = setInterval(() => {
    if (!root.isConnected || (popup && !isVisible(popup))) controller.abort();
  }, 40);
  try {
    trigger.click();
    popup = await waitFor(() => visibleLookup(doc, field), safe);
    if (!popup) return false;
    const popupActive = () => safe() && visibleLookup(doc, field) === popup;
    const chosen = field === 'institution' ? pickInstitution(popup, value, popupActive, controller.signal)
      : searchable ? searchCourse(popup, value, popupActive, controller.signal) : enterCourse(popup, value, popupActive);
    if (!await chosen) return false;
    // Confirmation normally closes the popup before the parent field updates.
    popup = undefined;
    return (await waitFor(() => {
      const control = linkedControl(parent());
      if (!control) return undefined;
      const current = modelValue(control);
      return !visibleLookup(doc, field) && typeof current === 'string' &&
        normalizeName(current) === normalizeName(value) ? true : undefined;
    }, active)) === true;
  } finally {
    clearInterval(removalCheck);
    for (const event of manualEvents) doc.removeEventListener(event, manualInteraction, true);
  }
}
