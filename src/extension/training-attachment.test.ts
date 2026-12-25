import { JSDOM } from 'jsdom';
import { expect, it, vi } from 'vitest';
import { observeTrainingAttachment } from './training-attachment';
import type { TrainingCertificate } from './training-certificate';
import { trainingRootSelector } from './training-form';
import {
  decodeCommand, requestEvent, responseEvent, uploadCompleteEvent, uploadFileKey, type TrainingCommand,
} from './training-protocol';

const trainingRootId = 'alternate_FrameSet4_HRPFA1500101_NHRPFA013_01_form';
const attachmentButtonId = trainingRootId + '_div_url_btn_attfgNo_search';

it('discovers a later form and reacts to visibility without rescanning unrelated changes', async () => {
  const { window } = new JSDOM('<aside></aside><div id="form-host" style="visibility: hidden"></div>');
  const doc = window.document;
  const scan = vi.spyOn(doc, 'querySelectorAll');
  const frame = {
    document: doc,
    location: new URL('https://knue.korus.ac.kr/cm/NUSS_UI/indexForSTD.html'),
    top: { location: new URL('https://knue.korus.ac.kr/synthetic-entry') },
  } as unknown as Window;
  observeTrainingAttachment(frame);
  scan.mockClear();

  const unrelated = doc.querySelector('aside')!;
  unrelated.style.color = 'red';
  unrelated.append(doc.createElement('div'));
  await Promise.resolve();
  expect(scan).not.toHaveBeenCalledWith(trainingRootSelector);

  const host = doc.getElementById('form-host')!;
  host.innerHTML = `<main id="${trainingRootId}"><button id="${attachmentButtonId}"></button><div id="${trainingRootId}_stc_titlebar"></div></main>`;
  const root = host.querySelector('main')!;
  const rect = new window.DOMRect(0, 0, 100, 20);
  root.getClientRects = () => [rect] as unknown as DOMRectList;
  root.lastElementChild!.getBoundingClientRect = () => rect;
  await Promise.resolve();
  expect(root.textContent).toBe('');
  host.style.visibility = 'visible';
  await Promise.resolve();
  expect(root.textContent).toContain('PDF 이수증을 업로드하면 자동으로 분석합니다.');

  host.style.visibility = 'hidden';
  await Promise.resolve();
  expect(root.textContent).toBe('');
  window.close();
});

it.each([
  { parsed: true, multiple: false },
  { parsed: false, multiple: false },
  { parsed: true, multiple: true },
])('handles confirmed files before keeping panel choices available (parse: $parsed, multiple: $multiple)', async ({ parsed, multiple }) => {
  const { window } = new JSDOM(`<main id="${trainingRootId}"><button id="${attachmentButtonId}"></button></main>`);
  const doc = window.document;
  const root = doc.querySelector('main')!;
  const visible = () => [new window.DOMRect(0, 0, 100, 20)] as unknown as DOMRectList;
  root.getClientRects = visible;
  const title = doc.createElement('div');
  title.id = trainingRootId + '_stc_titlebar';
  title.textContent = '상시학습 신청';
  title.getBoundingClientRect = () => new window.DOMRect(0, 0, 190, 44);
  root.append(title);
  const frame = {
    document: doc,
    location: new URL('https://knue.korus.ac.kr/cm/NUSS_UI/indexForSTD.html'),
    top: { location: new URL('https://knue.korus.ac.kr/synthetic-entry') },
  } as unknown as Window;
  const listeners = vi.spyOn(window.EventTarget.prototype, 'addEventListener');
  // Invoke the registered listeners with explicit trust. JSDOM only dispatches untrusted user events.
  const trusted = (node: EventTarget, type: string, target: EventTarget = node) => {
    const index = listeners.mock.calls.findIndex(([name], i) => name === type && listeners.mock.contexts[i] === node);
    expect(index).toBeGreaterThanOrEqual(0);
    const handler = listeners.mock.calls[index][1] as EventListener;
    return handler({ type, target, isTrusted: true } as Event);
  };
  const send = vi.fn((event: Event) => {
    const command = decodeCommand((event as CustomEvent<string>).detail);
    if (command?.kind === 'select') {
      root.dispatchEvent(new window.CustomEvent(responseEvent, {
        detail: JSON.stringify({ ...command, applied: command.value !== 'NHRF0049N00040' }),
      }));
    }
  });
  root.addEventListener(requestEvent, send);
  const read = vi.fn(async (_file: Pick<File, 'arrayBuffer' | 'size'>) => {
    if (!parsed) throw new Error('Synthetic parse failure');
    return { course: '가상 과정명', institution: '가상 교육기관' };
  });
  observeTrainingAttachment(frame, read);
  expect(root.textContent).toContain('PDF 이수증을 업로드하면 자동으로 분석합니다.');
  trusted(doc, 'pointerdown', doc.getElementById(attachmentButtonId)!);

  const dialog = doc.createElement('div');
  dialog.className = 'ui-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.getClientRects = visible;
  dialog.innerHTML = '<span class="ui-dialog-title">파일관리</span><input id="files" type="file" name="files[]" multiple>';
  const input = dialog.querySelector('input')!;
  const file = new window.File(['fixture'], 'fixture.pdf');
  const other = new window.File(['notes'], multiple ? 'second.pdf' : 'notes.txt');
  Object.defineProperty(input, 'files', { value: [other, file] });
  doc.body.append(dialog);
  trusted(doc, 'change', input);
  const completed = (keys: string[]) => root.dispatchEvent(new window.CustomEvent(uploadCompleteEvent, {
    detail: JSON.stringify(keys),
  }));
  completed([uploadFileKey({ name: 'different.pdf', size: file.size })]);
  completed([uploadFileKey(other)]);
  completed([uploadFileKey(file)]);
  completed([uploadFileKey(file)]);
  expect(read).not.toHaveBeenCalled();
  expect(!!doc.querySelector('section')).toBe(false);
  dialog.remove();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const panel = doc.querySelector('section')!;
  expect(panel.hidden).toBe(false);
  if (multiple) {
    expect(read).not.toHaveBeenCalled();
    expect(panel.textContent).toContain('자동 입력할 PDF를 하나만 선택하세요.');
  } else {
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0][0]).toBe(file);
  }
  const groups = [...panel.querySelectorAll('[role="group"]')];
  expect(groups.map(group => group.getAttribute('aria-label'))).toEqual([
    '학습방법', '학습종류', '교육기관구분', '업무시간구분', '국내외구분', '교내외구분', '직무관계여부',
  ]);
  expect(groups.map(group => [...group.querySelectorAll('button')].map(button => button.textContent))).toEqual([
    ['집합', '사이버', '집합+사이버'], ['기관주관 사이버교육', '개인학습 기타'],
    ['공무원교육기관', '직장교육', '개인학습'], ['업무시간', '업무시간외'],
    ['국내', '국외'], ['교내', '교외'], ['Y', 'N'],
  ]);
  const panelButtons = [...panel.querySelectorAll('button')];
  if (parsed && !multiple) {
    expect(panelButtons.map(button => button.textContent).slice(1, 5)).toEqual([
      '자동입력하기', '복사', '교육기관 조회 및 입력', '복사',
    ]);
  }
  const [first, second, failing] = groups[0].querySelectorAll('button');
  expect(panel.querySelector('[aria-pressed="true"]')).toBeNull();
  send.mockClear();
  expect(first.disabled).toBe(false);
  first.click();
  expect(send).not.toHaveBeenCalled();
  trusted(first, 'click');
  expect(first.getAttribute('aria-pressed')).toBe('true');
  trusted(second, 'click');
  trusted(failing, 'click');
  expect([...panel.querySelectorAll('[aria-pressed="true"]')]).toEqual([second]);
  expect(groups[0].querySelector('[role="status"]')?.textContent).toBe('선택을 반영하지 못했습니다.');

  for (const [group, field, codes] of [
    [groups[1], 'learningCategory', ['NHRF0048N00020', 'NHRF0048N00820']],
    [groups[2], 'institutionCategory', ['NHRF0025N00100', 'NHRF0025N00030', 'NHRF0025N00070']],
    [groups[3], 'workHoursCategory', ['NHRF0043N00010', 'NHRF0043N00020']],
    [groups[6], 'jobRelevance', ['1', '2']],
  ] as const) {
    for (const [index, button] of [...group.querySelectorAll('button')].entries()) {
      trusted(button, 'click');
      const [event] = send.mock.lastCall!;
      expect(JSON.parse((event as CustomEvent<string>).detail)).toEqual({ kind: 'select', field, value: codes[index] });
      expect([...group.querySelectorAll('[aria-pressed="true"]')]).toEqual([button]);
    }
  }

  if (parsed && !multiple) {
    trusted(panelButtons[1], 'click');
    expect(JSON.parse((send.mock.lastCall![0] as CustomEvent<string>).detail))
      .toEqual({ kind: 'lookup', field: 'course', value: '가상 과정명' });
    expect(first.disabled).toBe(true);
    root.dispatchEvent(new window.CustomEvent(responseEvent, {
      detail: JSON.stringify({ kind: 'lookup', field: 'course', applied: false }),
    }));
    expect(first.disabled).toBe(false);
    expect(panel.textContent).toContain('코러스에서 직접 입력');
  }
  trusted(panelButtons[0], 'click');
  listeners.mockRestore();
  window.close();
});

function openResultPanel(certificate: TrainingCertificate) {
  const { window } = new JSDOM(`<main id="${trainingRootId}"><button id="${attachmentButtonId}"></button></main>`);
  const doc = window.document;
  const root = doc.querySelector('main')!;
  root.getClientRects = () => [new window.DOMRect(0, 0, 100, 20)] as unknown as DOMRectList;
  const frame = {
    document: doc,
    location: new URL('https://knue.korus.ac.kr/cm/NUSS_UI/indexForSTD.html'),
    top: { location: new URL('https://knue.korus.ac.kr/synthetic-entry') },
  } as unknown as Window;
  const listeners = vi.spyOn(window.EventTarget.prototype, 'addEventListener');
  const trusted = (node: EventTarget, type: string, target: EventTarget = node) => {
    const index = listeners.mock.calls.findIndex(([name], i) => name === type && listeners.mock.contexts[i] === node);
    (listeners.mock.calls[index][1] as EventListener)({ type, target, isTrusted: true } as Event);
  };
  const reply = (data: object) => root.dispatchEvent(new window.CustomEvent(responseEvent, { detail: JSON.stringify(data) }));
  const commands: TrainingCommand[] = [];
  root.addEventListener(requestEvent, event => {
    const command = decodeCommand((event as CustomEvent<string>).detail)!;
    commands.push(command);
    if (command.kind === 'fill') reply({ kind: 'fill', applied: ['begin', 'actualHours'] });
  });
  const read = vi.fn(async (_file: Pick<File, 'arrayBuffer' | 'size'>, _signal: AbortSignal) => certificate);
  observeTrainingAttachment(frame, read);
  const openDialog = () => {
    const dialog = Object.assign(doc.createElement('div'), { className: 'ui-dialog', getClientRects: root.getClientRects });
    dialog.setAttribute('role', 'dialog');
    dialog.innerHTML = '<span class="ui-dialog-title">파일관리</span><input id="files" type="file" name="files[]" multiple>';
    doc.body.append(dialog);
    return dialog;
  };
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  const upload = async () => {
    trusted(doc, 'pointerdown', doc.getElementById(attachmentButtonId)!);
    const dialog = openDialog();
    const input = dialog.querySelector('input')!;
    const file = new window.File(['fixture'], 'fixture.pdf');
    Object.defineProperty(input, 'files', { value: [file] });
    trusted(doc, 'change', input);
    root.dispatchEvent(new window.CustomEvent(uploadCompleteEvent, { detail: JSON.stringify([uploadFileKey(file)]) }));
    dialog.remove();
    await settle();
    return doc.querySelector('section')!;
  };
  const button = (label: string) => [...doc.querySelectorAll('button')].find(({ textContent }) => textContent === label)!;
  const close = () => {
    listeners.mockRestore();
    window.close();
  };
  return { doc, root, commands, read, reply, trusted, upload, openDialog, settle, button, close };
}

const registered: TrainingCertificate = {
  course: '가상 등록 과정', institution: '국가공무원인재개발원', begin: '20310203', end: '20310204',
  actual: { hours: 3, minutes: 10 }, content: '가상 교육내용',
};

it('fills the form, summarizes the certificate, and settles each lookup from its own reply', async () => {
  const { commands, reply, trusted, upload, openDialog, settle, button, close } = openResultPanel(registered);
  const panel = await upload();
  expect(commands).toEqual([{ kind: 'fill', values: {
    begin: '20310203', end: '20310204', content: '가상 교육내용', actualHours: 3, actualMinutes: 10,
  } }]);
  expect(panel.querySelector('.kt-summary')?.textContent)
    .toBe('입력 2개 · 보류 3개기간 · 2031-02-03 ~ 2031-02-04실적시간 · 3시간 10분교육내용가상 교육내용');
  const [courseStatus, institutionStatus] = panel.querySelectorAll('.kt-lookup-status');
  const hint = panel.querySelector<HTMLElement>('.kt-hint')!;
  const course = button('자동입력하기');
  const institution = button('교육기관 조회 및 입력');

  trusted(course, 'click');
  expect(commands.at(-1)).toEqual({ kind: 'lookup', field: 'course', value: '가상 등록 과정', search: true });
  expect(courseStatus.textContent).toBe('입력 중…');
  expect([course.disabled, institution.disabled, button('집합').disabled, hint.hidden]).toEqual([true, true, true, true]);
  trusted(institution, 'click');
  reply({ kind: 'lookup', field: 'institution', applied: true });
  expect(commands).toHaveLength(2);
  expect(institutionStatus.textContent).toBe('');
  reply({ kind: 'lookup', field: 'course', applied: true });
  expect(courseStatus.textContent).toBe('입력됨');
  expect([course.disabled, institution.disabled, button('집합').disabled]).toEqual([true, false, false]);

  const dialog = openDialog();
  await settle();
  expect([panel.hidden, hint.hidden, institution.disabled]).toEqual([true, false, true]);
  dialog.remove();
  await settle();
  expect([panel.hidden, hint.hidden, institution.disabled]).toEqual([false, true, false]);
  trusted(institution, 'click');
  expect(commands.at(-1)).toEqual({ kind: 'lookup', field: 'institution', value: '국가공무원인재개발원' });
  reply({ kind: 'lookup', field: 'institution', applied: false });
  expect(institutionStatus.textContent).toBe('자동 선택 보류 · 코러스 조회 창에서 확인');
  expect(institution.disabled).toBe(false);
  close();
});

it.each(['hidden', 'left', 'reattached'] as const)('cancels a pending lookup once when the draft is %s', async reason => {
  const { doc, root, commands, reply, trusted, upload, settle, button, close } = openResultPanel(registered);
  const panel = await upload();
  trusted(button('자동입력하기'), 'click');
  commands.length = 0;
  if (reason === 'hidden') trusted(button('결과 숨기기'), 'click');
  else if (reason === 'left') root.style.visibility = 'hidden';
  else trusted(doc, 'pointerdown', doc.getElementById(attachmentButtonId)!);
  await settle();
  expect(commands).toEqual([{ kind: 'cancel' }]);
  expect(panel.isConnected).toBe(reason === 'reattached');
  reply({ kind: 'lookup', field: 'course', applied: false, cancelled: true });
  if (reason === 'reattached') expect(button('자동입력하기').disabled).toBe(false);
  close();
});

it.each([
  { when: 'after its upload', steps: ['select first', 'confirm', 'select second'], reads: 'first' },
  { when: 'during its upload', steps: ['select first', 'select second', 'confirm'], reads: 'neither' },
  { when: 'after its upload and uploaded too', steps: ['select first', 'confirm', 'select second', 'confirm'], reads: 'neither' },
  { when: 'by itself', steps: ['select first', 'select first', 'confirm', 'confirm'], reads: 'first' },
])('reads only a confirmed upload when a file is replaced $when', async ({ steps, reads }) => {
  const { doc, root, read, trusted, openDialog, settle, close } = openResultPanel(registered);
  const { File, CustomEvent } = doc.defaultView!;
  const first = new File(['first'], 'fixture.pdf', { lastModified: 1 });
  const second = new File(['other'], 'fixture.pdf', { lastModified: 2 });
  trusted(doc, 'pointerdown', doc.getElementById(attachmentButtonId)!);
  const dialog = openDialog();
  const input = dialog.querySelector('input')!;
  for (const step of steps) {
    if (step === 'confirm') {
      root.dispatchEvent(new CustomEvent(uploadCompleteEvent, { detail: JSON.stringify([uploadFileKey(first)]) }));
      continue;
    }
    Object.defineProperty(input, 'files', { configurable: true, value: [step === 'select first' ? first : second] });
    trusted(doc, 'change', input);
  }
  dialog.remove();
  await settle();
  expect(read.mock.calls.map(([file]) => file)).toEqual(reads === 'first' ? [first] : []);
  if (reads === 'first') expect(read.mock.calls[0][0]).toBe(first);
  else expect(doc.querySelector('section')!.textContent).toContain('자동 입력할 PDF를 하나만 선택하세요.');
  close();
});

it('abandons a certificate still being read when its panel is hidden', async () => {
  const { doc, commands, read, trusted, upload, settle, button, close } = openResultPanel(registered);
  let finish!: (certificate: TrainingCertificate) => void;
  read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await upload();
  trusted(button('결과 숨기기'), 'click');
  expect(read.mock.calls[0][1].aborted).toBe(true);
  finish(registered);
  await settle();
  expect(commands).toEqual([]);
  expect(doc.querySelector('section')).toBeNull();
  close();
});

it('clears the reading status when re-attaching aborts a read and nothing new is uploaded', async () => {
  const { doc, read, trusted, upload, openDialog, settle, close } = openResultPanel(registered);
  let finish!: (certificate: TrainingCertificate) => void;
  read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const panel = await upload();
  const status = panel.querySelector('.kt-summary-status')!;
  expect(status.textContent).toBe('이수증을 읽는 중…');

  trusted(doc, 'pointerdown', doc.getElementById(attachmentButtonId)!);
  const dialog = openDialog();
  await settle();
  dialog.remove();
  await settle();
  finish(registered);
  await settle();
  expect([panel.isConnected, panel.hidden]).toEqual([true, false]);
  expect(status.textContent).toBe('이수증 읽기를 중단했습니다. 이수증을 다시 업로드하세요.');
  close();
});
