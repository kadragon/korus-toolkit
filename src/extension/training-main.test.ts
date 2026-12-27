import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import { createTrainingFields } from './training-fields';
import { createTrainingLookup, type LookupOutcome, type LookupRequest } from './training-lookup';
import { startTrainingMain } from './training-main';
import {
  attachmentDialog, getTrainingRoot, type FormField, type FormValues,
} from './training-form';
import { decodeCommand, requestEvent, responseEvent, uploadCompleteEvent, uploadFailedEvent, uploadFileKey, uploadResetEvent } from './training-protocol';

const trainingRootId = 'mainframe_FrameSet0_HRPFA1500101_NHRPFA013_01_form';

// Model the KORUS form independently of the selectors used to find its controls.
const trainingControlIds: Record<FormField, string> = {
  begin: 'cal_edcBeginDe',
  end: 'cal_edcEndDe',
  actualHours: 'edt_acmsltHour',
  actualMinutes: 'edt_acmsltMinute',
  recognizedHours: 'edt_rcognHour',
  recognizedMinutes: 'edt_rcognMinute',
  content: 'edt_edcCn',
};

function setup() {
  const { window, root, frame } = activeFrame();
  const bound: FormValues = {};
  const wrappers = {} as Record<FormField, HTMLElement>;
  const controls = {} as Record<FormField, { set_value(value: string | number): void }>;
  for (const [key, suffix] of Object.entries(trainingControlIds)) {
    const field = key as FormField;
    const wrapper = window.document.createElement('div');
    const input = window.document.createElement('input');
    wrapper.id = root.id + '_div_url_' + suffix;
    wrapper.append(input);
    root.append(wrapper);
    const date = field === 'begin' || field === 'end';
    let value: unknown = date || field === 'content' ? null : '0';
    input.value = date ? '    -  -      ' : field === 'content' ? '' : '0';
    const control = {
      get value() { return value; },
      get text() { return input.value; },
      set_value(assigned: string | number) {
        value = date ? { nativeCalendar: true } : assigned;
        bound[field] = assigned;
        const text = String(assigned);
        input.value = date ? `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}` : text;
        if (field === 'actualHours') controls.recognizedHours.set_value(assigned);
        if (field === 'actualMinutes') controls.recognizedMinutes.set_value(assigned);
      },
    };
    Object.assign(wrapper, {
      _linked_element: { linkedcontrol: control },
      getClientRects: () => [new window.DOMRect(0, 0, 100, 20)],
    });
    wrappers[field] = wrapper;
    controls[field] = control;
  }
  const listeners = vi.spyOn(frame.document, 'addEventListener');
  // JSDOM only dispatches untrusted user events, so call the registered listeners directly.
  const userEvent = (field: FormField, event: { type: string; key?: string; isTrusted: boolean }) => {
    for (const [type, listener] of listeners.mock.calls) {
      if (type === event.type) (listener as EventListener)({ ...event, target: wrappers[field].firstChild } as unknown as Event);
    }
  };
  const fields = createTrainingFields(frame);
  const fill = (values: FormValues) => fields.fill(root, values);
  return { window, root, frame, bound, wrappers, controls, fill, userEvent };
}

function activeFrame(entry = 'https://knue.korus.ac.kr/poc/mi/IndxCtr/indx.do#cmd=menu&mId=HRPFA1500101') {
  const { window } = new JSDOM('<main></main>');
  const doc = window.document;
  const root = doc.querySelector('main')!;
  root.id = trainingRootId;
  root.getClientRects = () => [new window.DOMRect(0, 0, 100, 20)] as unknown as DOMRectList;
  root.append(Object.assign(doc.createElement('button'), { id: root.id + '_div_url_btn_attfgNo_search' }));
  const frame = {
    document: doc,
    location: new URL('https://knue.korus.ac.kr/cm/NUSS_UI/indexForSTD.html'),
    top: { location: new URL(entry) },
  } as unknown as Window;
  function bind(parent: HTMLElement, suffix: string, control: object) {
    const wrapper = Object.assign(doc.createElement('div'), {
      id: `${parent.id}_div_url_${suffix}`, _linked_element: { linkedcontrol: control },
    });
    parent.append(wrapper);
    return wrapper;
  }
  const lookupPopup = (id: string) => Object.assign(doc.createElement('div'), { id, getClientRects: root.getClientRects });
  function gridCell(popup: HTMLElement, row: number, column: number, textContent: string) {
    const cell = Object.assign(doc.createElement('div'), {
      id: `${popup.id}_div_url_grd_list_body_gridrow_${row}_cell_${row}_${column}GridCellTextContainerElement`,
      textContent,
      getClientRects: root.getClientRects,
      getBoundingClientRect: () => new window.DOMRect(0, 0, 100, 20),
    });
    popup.append(cell);
    return cell;
  }
  return { window, doc, root, frame, bind, lookupPopup, gridCell };
}

/** The KORUS institution popup. Each test decides when its search loads `rows` and which cells are painted. */
function institutionPopup(
  { doc, bind, lookupPopup, gridCell }: ReturnType<typeof activeFrame>,
  rows = [{ edcInsttNm: 'Sample Institute', edcInsttCode: 'fixture-code' }],
) {
  const popup = lookupPopup('synthetic_NHRPFA007_01_form');
  let saved = '';
  let query = '';
  let notifyLoad!: (source: unknown, event: { reason: number; errorcode: number }) => void;
  const open = vi.fn(() => { doc.body.append(popup); });
  const searched = vi.fn();
  const removeEventHandler = vi.fn();
  const dataset = {
    addEventHandler(_event: string, handler: typeof notifyLoad) { notifyLoad = handler; },
    removeEventHandler,
    getRowCount: () => rows.length,
    getColumn: (row: number, column: keyof typeof rows[number]) => rows[row][column],
  };
  bind(popup, 'edt_edcInsttNm', { get_value: () => query, set_value: (value: string) => { query = value; } });
  bind(popup, 'grd_list', { getBindDataset: () => dataset });
  bind(popup, 'View_VM00023948_btn_0', { click: searched });
  return {
    popup, open, searched, removeEventHandler,
    connect(form: HTMLElement) {
      bind(form, 'edt_edcInsttNm', { get_value: () => saved });
      bind(form, 'btn_edcInsttNm', { click: open });
    },
    load: (errorcode = 0) => notifyLoad(dataset, { reason: 0, errorcode }),
    cell: (row: number, column: number, text: string) => gridCell(popup, row, column, text),
    /** Takes the row the way KORUS does after a double click. */
    accept: vi.fn(() => { saved = rows[0].edcInsttNm; popup.remove(); }),
  };
}

/** The panel's side of the exchange: sends raw commands to the MAIN world script and collects its replies. */
function panelSide({ window, root }: Pick<ReturnType<typeof activeFrame>, 'window' | 'root'>) {
  const replies: { kind: string; applied: unknown }[] = [];
  root.addEventListener(responseEvent, event => replies.push(JSON.parse((event as CustomEvent<string>).detail)));
  const send = (command: object, target: HTMLElement = root) => target.dispatchEvent(
    new window.CustomEvent(requestEvent, { bubbles: true, detail: JSON.stringify(command) }),
  );
  return { send, replies };
}

const runLookup = (frame: Window, root: HTMLElement, request: LookupRequest) =>
  new Promise<LookupOutcome>(settled => createTrainingLookup(frame).start(root, request, settled));

describe('training form detection', () => {
  it('recognizes the training form with an opaque fragment and no menu ID', () => {
    const { frame, root } = activeFrame('https://knue.korus.ac.kr/poc/mi/IndxCtr/indx.do#_v=f78g90h12jk');
    expect(getTrainingRoot(frame)).toBe(root);
    root.remove();
    expect(getTrainingRoot(frame)).toBeUndefined();
  });

  it.each([
    { entry: 'https://example.test/synthetic-entry' },
    { entry: 'https://knue.korus.ac.kr.example.test/synthetic-entry' },
    { frameUrl: 'https://example.test/cm/NUSS_UI/indexForSTD.html' },
    { frameUrl: 'https://knue.korus.ac.kr/cm/NUSS_UI/not-indexForSTD.html' },
  ])('rejects a foreign origin or the wrong frame path ($entry $frameUrl)', ({ entry, frameUrl }) => {
    const { frame } = activeFrame();
    const candidate = {
      ...frame,
      location: frameUrl ? new URL(frameUrl) : frame.location,
      top: entry ? { location: new URL(entry) } : frame.top,
    } as Window;
    expect(getTrainingRoot(candidate)).toBeUndefined();
  });

  it('does not treat the toolbar URL or a different form as proof of the training form', () => {
    const { frame, root } = activeFrame();
    expect(getTrainingRoot(frame)).toBe(root);
    root.id = 'mainframe_FrameSet0_Other_form';
    expect(getTrainingRoot(frame)).toBeUndefined();
  });

  it('requires an attachment control belonging to the unique visible matching form', () => {
    const { doc, frame, root } = activeFrame();
    const other = root.cloneNode(false) as HTMLElement;
    other.id = 'other_HRPFA1500101_NHRPFA013_01_form';
    doc.body.append(other);
    expect(getTrainingRoot(frame)).toBe(root);
    other.getClientRects = root.getClientRects;
    expect(getTrainingRoot(frame)).toBeUndefined();
    other.remove();
    const attachment = root.firstElementChild!;
    attachment.id = 'wrong_prefix_HRPFA1500101_NHRPFA013_01_form_div_url_btn_attfgNo_search';
    expect(getTrainingRoot(frame)).toBeUndefined();
    doc.body.append(attachment);
    attachment.id = root.id + '_div_url_btn_attfgNo_search';
    expect(getTrainingRoot(frame)).toBeUndefined();
  });
});

const distinct = { actualHours: 3, actualMinutes: 10, recognizedHours: 2, recognizedMinutes: 45 };

describe('Nexacro training binding', () => {
  it('fills both duration pairs when the numeric displays repaint after the setters', async () => {
    const { bound, controls, fill, wrappers } = setup();
    for (const key of Object.keys(distinct) as (keyof typeof distinct)[]) {
      const control = controls[key];
      const input = wrappers[key].querySelector('input')!;
      const set = control.set_value;
      control.set_value = value => {
        set(value);
        input.value = '0';
        queueMicrotask(() => { input.value = String(value); });
      };
    }
    const applied = fill(distinct);
    await Promise.resolve();
    expect(bound).toEqual(distinct);
    expect(applied).toEqual(Object.keys(distinct));
  });

  it('writes masked dates and separate durations through native binding despite automatic mirroring', () => {
    const { bound, fill } = setup();
    const values = { ...distinct, begin: '20310203', end: '20310304' };
    expect(fill(values)).toHaveLength(6);
    expect(bound).toEqual(values);
  });

  it('recognizes current mirror values as applied when both requested durations agree', () => {
    const { bound, fill } = setup();
    const values = { actualHours: 2, actualMinutes: 45, recognizedHours: 2, recognizedMinutes: 45 };
    expect(fill(values)).toEqual(Object.keys(values));
    expect(bound).toEqual(values);
  });

  it.each([
    { actualHours: 2, actualMinutes: 0, recognizedHours: 2, recognizedMinutes: 0 },
    { actualHours: 0, actualMinutes: 45, recognizedHours: 0, recognizedMinutes: 45 },
    { actualHours: 2, actualMinutes: 0, recognizedHours: 2, recognizedMinutes: 45 },
  ])('preserves existing durations on reupload ($actualHours h $actualMinutes min, $recognizedHours h $recognizedMinutes min)', first => {
    const { bound, fill } = setup();
    expect(fill(first)).toHaveLength(4);
    const before = { ...bound };
    expect(fill({ actualHours: 2, actualMinutes: 45, recognizedHours: 2, recognizedMinutes: 45 })).toEqual([]);
    expect(bound).toEqual(before);
  });

  it('preserves an existing recognition pair even when actual values are blank', () => {
    const { bound, controls, fill } = setup();
    controls.recognizedHours.set_value(1);
    controls.recognizedMinutes.set_value(20);
    expect(fill(distinct)).toEqual([]);
    expect(bound).toEqual({ recognizedHours: 1, recognizedMinutes: 20 });
  });

  it('keeps pending recognition minutes when the stored pair matches the automatic mirror', () => {
    const { controls, wrappers, fill, bound } = setup();
    controls.recognizedHours.set_value(2);
    const minutes = wrappers.recognizedMinutes.querySelector('input')!;
    minutes.value = '40';
    expect(fill({ ...distinct, actualHours: 2, actualMinutes: 0 })).toEqual([]);
    expect(minutes.value).toBe('40');
    expect(bound).toEqual({ recognizedHours: 2 });
  });

  it('leaves the actual duration alone while its input is ahead of the native control', () => {
    const { controls, wrappers, fill, bound } = setup();
    Object.defineProperty(controls.actualMinutes, 'text', { value: '0' });
    const minutes = wrappers.actualMinutes.querySelector('input')!;
    minutes.value = '40';
    fill(distinct);
    expect(minutes.value).toBe('40');
    expect(bound).toEqual({ recognizedHours: 2, recognizedMinutes: 45 });
  });

  it('preserves intentionally edited zero and a pending uncommitted DOM input', () => {
    const { bound, wrappers, fill, userEvent } = setup();
    userEvent('recognizedHours', { type: 'keydown', key: '0', isTrusted: true });
    wrappers.actualMinutes.querySelector('input')!.value = '40';
    expect(fill(distinct)).toEqual([]);
    expect(bound).toEqual({});
  });

  it.each([
    { user: 'types zero', event: { type: 'keydown', key: '0', isTrusted: true }, kept: true },
    { user: 'changes the value', event: { type: 'change', isTrusted: true }, kept: true },
    { user: 'tabs through', event: { type: 'keydown', key: 'Tab', isTrusted: true }, kept: false },
    { user: 'is not the source', event: { type: 'input', isTrusted: false }, kept: false },
  ])('fills around a field the user edited (user $user)', ({ event, kept }) => {
    const { window, root, frame, bound, userEvent } = setup();
    startTrainingMain(frame);
    userEvent('recognizedHours', event);
    const { send, replies } = panelSide({ window, root });
    send({ kind: 'fill', values: { ...distinct, content: '가상' } });
    expect(replies).toEqual([{ kind: 'fill', applied: kept ? ['content'] : [...Object.keys(distinct), 'content'] }]);
    expect(bound).toEqual(kept ? { content: '가상' } : { ...distinct, content: '가상' });
  });

  it.each([
    { first: { begin: '20310304' }, next: { end: '20310203' } },
    { first: { end: '20310203' }, next: { begin: '20310304' } },
  ])('rejects an inverted period when adding $next to $first', ({ first, next }) => {
    const { bound, fill } = setup();
    expect(fill(first)).toEqual(Object.keys(first));
    expect(fill({ ...next, content: 'Sample' })).toEqual(['content']);
    expect(bound).toEqual({ ...first, content: 'Sample' });
  });

  it.each([
    { first: { begin: '20310203' }, next: { end: '20310304' } },
    { first: { end: '20310304' }, next: { begin: '20310304' } },
  ])('fills a compatible partial date when adding $next to $first', ({ first, next }) => {
    const { bound, fill } = setup();
    fill(first);
    expect(fill(next)).toEqual(Object.keys(next));
    expect(bound).toEqual({ ...first, ...next });
  });

  it.each([
    { end: '20310210' },
    { begin: '20310201', end: '20310210' },
  ])('does not pair a new end date with a stale start date display: %o', values => {
    const { bound, controls, wrappers, fill } = setup();
    controls.begin.set_value('20310301');
    Object.assign(controls.begin, { get_value: () => bound.begin });
    wrappers.begin.querySelector('input')!.value = '2031-02-01';
    expect(fill(values)).toEqual([]);
    expect(bound).toEqual({ begin: '20310301' });
  });

  it('preserves dates and long content when they would overwrite or truncate a draft', () => {
    const { bound, wrappers, controls, fill } = setup();
    controls.begin.set_value('20310101');
    wrappers.content.querySelector('input')!.maxLength = 4;
    expect(fill({ begin: '20310203', end: '20310304', content: '가상실습교육' })).toEqual([]);
    expect(bound).toEqual({ begin: '20310101' });
  });

  it('rejects unknown writes and malformed scalar values at the MAIN world boundary', () => {
    for (const values of [
      { classification: '가상분류' }, { begin: '20310229' }, { recognizedMinutes: 60 }, { actualHours: '3' },
    ]) expect(decodeCommand(JSON.stringify({ kind: 'fill', values }))).toBeUndefined();
    expect(decodeCommand(JSON.stringify({ kind: 'fill', values: distinct }))).toEqual({ kind: 'fill', values: distinct });
    expect(decodeCommand(JSON.stringify({ kind: 'lookup', field: 'course', value: '가상', search: true, extra: 1 })))
      .toEqual({ kind: 'lookup', field: 'course', value: '가상', search: true });
    expect(decodeCommand(JSON.stringify({ kind: 'lookup', field: 'institution', value: '가상', search: true })))
      .toEqual({ kind: 'lookup', field: 'institution', value: '가상' });
  });

  it('ignores a command that is not readable event data', () => {
    const cancel = JSON.stringify({ kind: 'cancel' });
    expect(decodeCommand(cancel.padEnd(4096))).toEqual({ kind: 'cancel' });
    for (const detail of [
      cancel.padEnd(4097), { kind: 'cancel' }, undefined, '{', 'null', '1', '"cancel"', '[]', '{"kind":"other"}',
      '{"kind":"fill"}', '{"kind":"fill","values":null}', '{"kind":"fill","values":[]}', '{"kind":"fill","values":"1"}',
    ]) expect(decodeCommand(detail)).toBeUndefined();
  });

  it('requires a unique visible native file dialog, matching title and input signature', () => {
    const { window } = new JSDOM(`
      <div class="ui-dialog" role="dialog" aria-labelledby="title">
        <span id="title">파일관리</span><input id="files" type="file" name="files[]" multiple>
      </div>`);
    const { document } = window;
    const dialog = document.querySelector<HTMLElement>('.ui-dialog')!;
    dialog.getClientRects = () => [new window.DOMRect(0, 0, 100, 20)] as unknown as DOMRectList;
    expect(attachmentDialog(document)?.input).toBe(document.querySelector('#files'));
    document.getElementById('title')!.textContent = '가상 파일 창';
    expect(attachmentDialog(document)).toBeUndefined();
  });

  it('applies only allowed classification codes through the active form bridge and verifies native readback', () => {
    const page = activeFrame();
    const { doc, root, frame } = page;
    const combos = {
      learningMethod: ['cbo_edcFomCode', 'NHRF0049N00020', 'NHRF0049N00030', 'NHRF0049N00040'],
      learningCategory: ['cbo_lrnKndCode', 'NHRF0048N00020', 'NHRF0048N00820'],
      institutionCategory: ['cbo_edctrSeCode', 'NHRF0025N00100', 'NHRF0025N00030', 'NHRF0025N00070'],
      workHoursCategory: ['cbo_edcTimeSeCode', 'NHRF0043N00010', 'NHRF0043N00020'],
      domesticForeign: ['cbo_hbrdSeCode', 'NFIA0051N00010', 'NFIA0051N00020'],
      internalExternal: ['cbo_schioSeCode', 'NARA0027N00010', 'NARA0027N00020'],
      jobRelevance: ['cbo_dtyRelateAt', '1', '2'],
    } as const;
    const controls = Object.entries(combos).map(([field, [suffix, ...codes]]) => {
      const wrapper = doc.createElement('div');
      let value = codes[1] as string;
      const set = vi.fn((code: string) => { value = code; });
      Object.assign(wrapper, {
        id: `${root.id}_div_url_${suffix}`,
        getClientRects: root.getClientRects,
        _linked_element: { linkedcontrol: { get_value: () => value, getInnerDataset: () => ({}), set_value: set } },
      });
      root.append(wrapper);
      return { field, codes, set, getValue: () => value };
    });
    startTrainingMain(frame);
    const { send, replies } = panelSide(page);
    const select = (field: string, value: string) => {
      replies.length = 0;
      send({ kind: 'select', field, value });
    };
    for (const { field, codes, set, getValue } of controls) {
      for (const code of codes) {
        select(field, code);
        expect(replies).toEqual([{ kind: 'select', field, value: code, applied: true }]);
        expect(getValue()).toBe(code);
      }
      expect(set.mock.calls).toEqual(codes.map(code => [code]));
    }
    for (const [field, value] of [
      ['learningMethod', combos.domesticForeign[1]], ['jobRelevance', 'Y'], ['constructor', combos.domesticForeign[1]],
    ]) {
      select(field, value);
      expect(replies).toEqual([]);
    }

    const [method] = controls;
    method.set.mockImplementationOnce(() => {});
    select(method.field, method.codes[0]);
    expect(replies).toEqual([{ kind: 'select', field: method.field, value: method.codes[0], applied: false }]);

    root.append(Object.assign(doc.createElement('div'), {
      id: 'synthetic_NHRHFA005_01_form', getClientRects: root.getClientRects,
    }));
    select(method.field, method.codes[0]);
    expect(replies).toEqual([{ kind: 'select', field: method.field, value: method.codes[0], applied: false }]);
    expect(method.set).toHaveBeenCalledTimes(4);
  });

  it('reports only successful uploads for the current training file dialog', () => {
    const { window, doc, root, frame } = activeFrame();
    const popup = Object.assign(doc.createElement('div'), { className: 'ui-dialog', getClientRects: root.getClientRects });
    popup.setAttribute('role', 'dialog');
    popup.innerHTML = '<span class="ui-dialog-title">파일관리</span><input id="files" type="file" name="files[]" multiple>';
    doc.body.append(popup);
    type Handler = (event: object, request: object, settings: { url: string; type: string; data: FormData }, result?: object) => void;
    const hooks = new Map<string, Handler>();
    Object.assign(frame, { jQuery: () => ({ on: (type: string, handler: Handler) => hooks.set(type, handler) }) });
    const listeners = vi.spyOn(doc, 'addEventListener');
    startTrainingMain(frame);
    const capture = listeners.mock.calls.find(([type]) => type === 'change')?.[1] as EventListener;
    capture({ target: popup.querySelector('input'), isTrusted: true } as unknown as Event);
    listeners.mockRestore();
    const report = vi.fn((event: Event) => JSON.parse((event as CustomEvent<string>).detail));
    root.addEventListener(uploadCompleteEvent, report);
    const failure = vi.fn((event: Event) => JSON.parse((event as CustomEvent<string>).detail));
    root.addEventListener(uploadFailedEvent, failure);
    const file = new window.File(['PDF fixture'], 'certificate.pdf');
    const data = new window.FormData();
    data.append('files[]', file);
    const settings = { url: '/cm/c/cm/FileCtr/uploadFiles.do', type: 'POST', data };
    const started = hooks.get('ajaxSend.korusTrainingUpload')!;
    const completed = hooks.get('ajaxSuccess.korusTrainingUpload')!;
    const success = { rows: { attfgNo: 'fixture' } };
    const other = {};
    started({}, other, { ...settings, url: 'https://example.invalid/cm/c/cm/FileCtr/uploadFiles.do' });
    completed({}, other, settings, success);
    const incomplete = {};
    started({}, incomplete, settings);
    completed({}, incomplete, settings, { success: true, rows: { attfgNo: ' ' } });
    expect(report).not.toHaveBeenCalled();
    const failed = {};
    started({}, failed, settings);
    completed({}, failed, settings, { ...success, success: false });
    expect(failure).toHaveBeenCalledTimes(1);
    expect(failure).toHaveLastReturnedWith([uploadFileKey(file)]);
    const interrupted = {};
    started({}, interrupted, settings);
    hooks.get('ajaxError.korusTrainingUpload')!({}, interrupted, settings);
    completed({}, interrupted, settings, success);
    expect(failure).toHaveBeenCalledTimes(2);
    const accepted = {};
    started({}, accepted, settings);
    const parallel = {};
    started({}, parallel, settings);
    completed({}, parallel, settings, { success: false });
    expect(failure).toHaveBeenCalledTimes(2);
    expect(report).not.toHaveBeenCalled();
    completed({}, accepted, settings, success);
    completed({}, accepted, settings, success);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveLastReturnedWith([uploadFileKey(file)]);
    const closed = {};
    started({}, closed, settings);
    popup.remove();
    completed({}, closed, settings, success);
    expect(report).toHaveBeenCalledTimes(1);
    doc.body.append(popup);
    const retry = {};
    started({}, retry, settings);
    completed({}, retry, settings, { success: false });
    expect(failure).toHaveBeenCalledTimes(3);
    const stale = {};
    started({}, stale, settings);
    popup.remove();
    root.dispatchEvent(new window.CustomEvent(uploadResetEvent));
    doc.body.append(popup);
    capture({ target: popup.querySelector('input'), isTrusted: true } as unknown as Event);
    completed({}, stale, settings, { success: false });
    expect(failure).toHaveBeenCalledTimes(3);
  });

  it.each([
    { state: 'the course popup is already open', opened: 0, extra: '_NHRHFA005_01_form' },
    { state: 'its own popup is shown twice', opened: 1, extra: '_NHRPFA007_01_form' },
  ])('does not search for an institution while $state', async ({ opened, extra }) => {
    vi.useFakeTimers();
    const page = activeFrame();
    const { window, doc, root, frame, lookupPopup } = page;
    try {
      const { popup, connect, open, searched } = institutionPopup(page);
      connect(root);
      const other = lookupPopup('other' + extra);
      if (opened) open.mockImplementationOnce(() => { doc.body.append(popup, other); });
      else doc.body.append(other);

      const result = runLookup(frame, root, { field: 'institution', value: 'Sample Institute' });
      await vi.advanceTimersByTimeAsync(9000);
      expect(await result).toEqual({ applied: false, cancelled: false });
      expect(open).toHaveBeenCalledTimes(opened);
      expect(searched).not.toHaveBeenCalled();
    } finally {
      window.close();
      vi.useRealTimers();
    }
  });

  it.each(['fresh', 'stale', 'ambiguous', 'reloaded', 'failed'] as const)('selects only a unique fresh institution row (%s)', async outcome => {
    vi.useFakeTimers();
    const page = activeFrame();
    const { window, root, frame } = page;
    try {
      const name = 'Sample Institute';
      const code = 'fixture-new';
      const rows = [{ edcInsttNm: name, edcInsttCode: code }];
      if (outcome === 'ambiguous') rows.push({ edcInsttNm: name, edcInsttCode: 'fixture-other' });
      const { popup, connect, searched, load, cell, accept: select } = institutionPopup(page, rows);
      connect(root);
      searched.mockImplementation(() => load(outcome === 'failed' ? -1 : 0));
      const renderedCode = cell(0, 1, outcome === 'ambiguous' || outcome === 'failed' ? code : 'fixture-old');
      const renderedName = cell(0, 2, name);
      if (outcome === 'ambiguous') {
        cell(1, 1, 'fixture-other');
        cell(1, 2, 'Earlier result');
      }
      renderedName.addEventListener('dblclick', select);

      const result = runLookup(frame, root, { field: 'institution', value: name });
      await vi.advanceTimersByTimeAsync(200);
      expect(select).not.toHaveBeenCalled();
      if (outcome === 'fresh' || outcome === 'reloaded') renderedCode.textContent = code;
      // The rows changed again, but the cells still show the earlier ones.
      if (outcome === 'reloaded') rows[0].edcInsttCode = 'fixture-other';
      await vi.advanceTimersByTimeAsync(3000);

      expect(await result).toEqual({ applied: outcome === 'fresh', cancelled: false });
      expect(select).toHaveBeenCalledTimes(outcome === 'fresh' ? 1 : 0);
      expect(popup.isConnected).toBe(outcome !== 'fresh');
    } finally {
      window.close();
      vi.useRealTimers();
    }
  });

  it.each(['nothing', 'disabled', 'readOnly', 'control'] as const)('enters a course directly without search (locked by %s)', async lock => {
    const { doc, root, frame, bind, lookupPopup, gridCell } = activeFrame();
    const popup = lookupPopup('synthetic_NHRHFA005_01_form');
    let saved = '';
    bind(root, 'edt_crsecNm', { get_value: () => saved });
    bind(root, 'btn_crsecNm', { click: () => doc.body.append(popup) });
    const search = vi.fn();
    const query = vi.fn();
    bind(popup, 'View_VM00024466_btn_0', { click: search });
    bind(popup, 'edt_crsecNm', { set_value: query });
    const direct = doc.createElement('input');
    const set = vi.fn((value: string) => { direct.value = value; });
    const control = { enable: lock !== 'control', get_value: () => direct.value, set_value: set };
    if (lock === 'disabled' || lock === 'readOnly') direct[lock] = true;
    bind(popup, 'edt_inputCrsecNm', control).append(direct);
    const confirm = vi.fn(() => { saved = direct.value; popup.remove(); });
    bind(popup, 'View_VM00024467_btn_0', { click: confirm });
    const select = vi.fn(() => {
      direct.disabled = direct.readOnly = false;
      control.enable = true;
    });
    gridCell(popup, 0, 1, '기타교육과정').addEventListener('click', select);

    expect(await runLookup(frame, root, { field: 'course', value: '가상 과정명' }))
      .toEqual({ applied: true, cancelled: false });
    expect(select).toHaveBeenCalledTimes(lock === 'nothing' ? 0 : 1);
    expect(set).toHaveBeenCalledExactlyOnceWith('가상 과정명');
    expect(confirm).toHaveBeenCalledOnce();
    expect(search).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(saved).toBe('가상 과정명');
  });

  it.each([
    { state: 'the generic row is listed twice', rows: 2, locked: false },
    { state: 'the field stays locked', rows: 1, locked: true },
    { state: 'the user has typed a name', rows: 1, locked: false, typed: 'Draft' },
    { state: 'the native field already holds a name', rows: 1, locked: false, saved: 'Draft' },
  ])('does not enter a course while $state', async ({ rows, locked, typed = '', saved = '' }) => {
    vi.useFakeTimers();
    const { window, doc, root, frame, bind, lookupPopup, gridCell } = activeFrame();
    try {
      const popup = lookupPopup('synthetic_NHRHFA005_01_form');
      bind(root, 'edt_crsecNm', { get_value: () => '' });
      bind(root, 'btn_crsecNm', { click: () => doc.body.append(popup) });
      const enter = vi.fn();
      const input = Object.assign(doc.createElement('input'), { disabled: locked, value: typed });
      bind(popup, 'edt_inputCrsecNm', { get_value: () => saved, set_value: enter }).append(input);
      const confirm = vi.fn();
      bind(popup, 'View_VM00024467_btn_0', { click: confirm });
      for (let row = 0; row < rows; row++) gridCell(popup, row, 1, '기타교육과정');

      const result = runLookup(frame, root, { field: 'course', value: '가상 과정명' });
      await vi.advanceTimersByTimeAsync(9000);
      expect(await result).toEqual({ applied: false, cancelled: false });
      expect(enter).not.toHaveBeenCalled();
      expect(confirm).not.toHaveBeenCalled();
    } finally {
      window.close();
      vi.useRealTimers();
    }
  });

  it.each(['unique', 'missing', 'ambiguous', 'reloaded', 'zero-area', 'different', 'replaced'] as const)('judges a searched course only on its refreshed results (%s)', async outcome => {
    vi.useFakeTimers();
    const { window, doc, root, frame, bind, lookupPopup, gridCell } = activeFrame();
    try {
      const popup = lookupPopup('synthetic_NHRHFA005_01_form');
      const name = '가상 등록 과정';
      let saved = '';
      let query = '';
      let selected = '';
      let rows: string[] = [];
      const handlers = new Set<(source: unknown, event: { reason: number; errorcode: number }) => void>();
      const dataset = {
        addEventHandler: (_event: string, handler: Parameters<typeof handlers.add>[0]) => { handlers.add(handler); },
        removeEventHandler: (_event: string, handler: Parameters<typeof handlers.add>[0]) => { handlers.delete(handler); },
        getRowCount: () => rows.length,
      };
      const paint = () => {
        popup.querySelectorAll('[id*="_gridrow_"]').forEach(cell => cell.remove());
        rows.forEach((text, index) => {
          const cell = gridCell(popup, index, 1, text);
          if (outcome === 'zero-area') {
            // The cell is visible, but its click target has no layout box.
            cell.append(Object.assign(doc.createElement('span'), { hidden: true }));
          }
          cell.addEventListener('click', () => {
            selected = text;
            if (outcome === 'reloaded') rows = ['가상 다른 과정'];
          });
        });
      };
      // KORUS loads the results after the request, and the grid paints them after the load.
      const load = (loaded: string[], delay: number) => setTimeout(() => {
        rows = loaded;
        handlers.forEach(handler => handler(dataset, { reason: 0, errorcode: 0 }));
        setTimeout(paint, 100);
      }, delay);
      const parent = bind(root, 'edt_crsecNm', { get_value: () => saved });
      bind(root, 'btn_crsecNm', { click: () => { doc.body.append(popup); load(['기타교육과정', name], 200); } });
      bind(popup, 'edt_crsecNm', { get_value: () => query, set_value: (value: string) => { query = value; } });
      bind(popup, 'grd_list', { getBindDataset: () => dataset, getCellText: (row: number) => rows[row] });
      const direct = vi.fn();
      bind(popup, 'edt_inputCrsecNm', { set_value: direct }).append(doc.createElement('input'));
      const refreshed = { unique: [name], missing: [], ambiguous: [name, name], reloaded: [name],
        'zero-area': [name], different: [name], replaced: [name] }[outcome];
      const search = vi.fn(() => { load(refreshed, 400); });
      bind(popup, 'View_VM00024466_btn_0', { click: search });
      const confirm = vi.fn(() => {
        saved = outcome === 'different' ? 'Another course' : selected;
        popup.remove();
        if (outcome === 'replaced') {
          parent.remove();
          bind(root, 'edt_crsecNm', { get_value: () => '' });
        }
      });
      bind(popup, 'View_VM00024467_btn_0', { click: confirm });

      const result = runLookup(frame, root, { field: 'course', value: name, search: true });
      await vi.advanceTimersByTimeAsync(7000);

      expect(await result).toEqual({ applied: outcome === 'unique', cancelled: false });
      expect(search).toHaveBeenCalledOnce();
      expect(query).toBe(name);
      expect(direct).not.toHaveBeenCalled();
      const confirmed = ['unique', 'different', 'replaced'].includes(outcome);
      expect(confirm).toHaveBeenCalledTimes(confirmed ? 1 : 0);
      expect(saved).toBe(outcome === 'different' ? 'Another course' : confirmed ? name : '');
      expect(selected).toBe(confirmed || outcome === 'reloaded' ? name : '');
    } finally {
      window.close();
      vi.useRealTimers();
    }
  });

  it.each(['owner', 'other'] as const)('aborts a hidden form lookup only when its owner cancels (%s)', async sender => {
    vi.useFakeTimers();
    const page = activeFrame();
    const { window, doc, root, frame } = page;
    try {
      const name = 'Sample Institute';
      const { connect, searched, load, cell, accept: select } = institutionPopup(page);
      connect(root);
      cell(0, 1, 'fixture-code');
      cell(0, 2, name).addEventListener('dblclick', select);
      const other = doc.body.appendChild(doc.createElement('div'));
      startTrainingMain(frame);
      const { send, replies } = panelSide(page);

      send({ kind: 'lookup', field: 'institution', value: name });
      await vi.advanceTimersByTimeAsync(200);
      expect(searched).toHaveBeenCalledOnce();
      root.style.visibility = 'hidden';
      send({ kind: 'cancel' }, sender === 'owner' ? root : other);
      root.style.visibility = 'visible';
      load();
      await vi.advanceTimersByTimeAsync(3000);

      const cancelled = sender === 'owner';
      expect(select).toHaveBeenCalledTimes(cancelled ? 0 : 1);
      expect(replies).toEqual([
        { kind: 'lookup', field: 'institution', applied: !cancelled, ...(cancelled ? { cancelled } : {}) },
      ]);
    } finally {
      window.close();
      vi.useRealTimers();
    }
  });

  it('releases a pending search when its lookup popup closes before results arrive', async () => {
    vi.useFakeTimers();
    const page = activeFrame();
    const { window, root, frame } = page;
    try {
      const { popup, connect, searched, removeEventHandler } = institutionPopup(page);
      connect(root);
      const lookup = createTrainingLookup(frame);
      const request = { field: 'institution', value: 'Sample Institute' } as const;
      const settled = vi.fn();
      lookup.start(root, request, settled);
      await vi.advanceTimersByTimeAsync(200);
      expect(searched).toHaveBeenCalledOnce();
      popup.remove();
      await vi.advanceTimersByTimeAsync(100);
      expect(removeEventHandler).toHaveBeenCalledOnce();
      expect(settled).toHaveBeenCalledExactlyOnceWith({ applied: false, cancelled: true });

      lookup.start(root, request, settled);
      await vi.advanceTimersByTimeAsync(200);
      expect(searched).toHaveBeenCalledTimes(2);
      lookup.cancel(root);
      await vi.advanceTimersByTimeAsync(100);
    } finally {
      window.close();
      vi.useRealTimers();
    }
  });

  it('ends a pending search when its form is removed so a reopened form can start again', async () => {
    vi.useFakeTimers();
    const page = activeFrame();
    const { window, root, frame } = page;
    try {
      const { popup, connect, searched, removeEventHandler } = institutionPopup(page);
      const reopened = root.cloneNode(true) as HTMLElement;
      reopened.getClientRects = root.getClientRects;
      connect(root);
      connect(reopened);
      startTrainingMain(frame);
      const { send } = panelSide(page);
      const lookup = (form: HTMLElement) => send({ kind: 'lookup', field: 'institution', value: 'Sample Institute' }, form);

      lookup(root);
      await vi.advanceTimersByTimeAsync(200);
      expect(searched).toHaveBeenCalledOnce();
      popup.remove();
      root.replaceWith(reopened);
      await vi.advanceTimersByTimeAsync(100);
      expect(removeEventHandler).toHaveBeenCalledOnce();
      lookup(reopened);
      await vi.advanceTimersByTimeAsync(200);
      expect(searched).toHaveBeenCalledTimes(2);
    } finally {
      window.close();
      vi.useRealTimers();
    }
  });

  it('refuses other commands while a lookup is pending and reports a manual interruption as cancelled', async () => {
    vi.useFakeTimers();
    const page = activeFrame();
    const { window, doc, root, frame, bind } = page;
    try {
      const { popup, connect, open } = institutionPopup(page);
      connect(root);
      let method = '';
      bind(root, 'cbo_edcFomCode', {
        get_value: () => method, getInnerDataset: () => ({}), set_value: (code: string) => { method = code; },
      }).getClientRects = root.getClientRects;
      startTrainingMain(frame);
      const { send, replies } = panelSide(page);
      const select = { kind: 'select', field: 'learningMethod', value: 'NHRF0049N00020' };
      const listeners = vi.spyOn(doc, 'addEventListener');

      send({ kind: 'lookup', field: 'institution', value: 'Sample Institute' });
      const interrupt = listeners.mock.calls.find(([type]) => type === 'pointerdown')?.[1] as EventListener;
      listeners.mockRestore();
      popup.remove();
      send({ kind: 'lookup', field: 'course', value: 'Sample Course' });
      send(select);
      expect(replies.splice(0)).toEqual([
        { kind: 'lookup', field: 'course', applied: false }, { ...select, applied: false },
      ]);
      expect(open).toHaveBeenCalledOnce();

      interrupt({ target: root, isTrusted: true } as unknown as Event);
      await vi.advanceTimersByTimeAsync(100);
      expect(replies.splice(0)).toEqual([
        { kind: 'lookup', field: 'institution', applied: false, cancelled: true },
      ]);
      send(select);
      expect(replies).toEqual([{ ...select, applied: true }]);
    } finally {
      window.close();
      vi.useRealTimers();
    }
  });

  it('answers a finished lookup before accepting the next command', async () => {
    const page = activeFrame();
    const { window, root, frame, bind } = page;
    let method = '';
    bind(root, 'cbo_edcFomCode', {
      get_value: () => method, getInnerDataset: () => ({}), set_value: (code: string) => { method = code; },
    }).getClientRects = root.getClientRects;
    startTrainingMain(frame);
    const { send, replies } = panelSide(page);

    send({ kind: 'lookup', field: 'institution', value: 'Sample Institute' });
    for (let turn = 0; turn < 20; turn++) {
      send({ kind: 'select', field: 'learningMethod', value: 'NHRF0049N00020' });
      await Promise.resolve();
    }
    const answered = replies.findIndex(({ kind }) => kind === 'lookup');
    expect(answered).toBeGreaterThan(0);
    expect(replies.findIndex(({ kind, applied }) => kind === 'select' && applied)).toBeGreaterThan(answered);
    window.close();
  });
});
