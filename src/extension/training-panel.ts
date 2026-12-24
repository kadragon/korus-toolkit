import type { TrainingCertificate } from './training-certificate';
import { trainingPanelStyle } from './training-panel-style';
import {
  attachmentDialog, classifications, getTrainingRoot, hasTrainingDialog, registeredCourseInstitutions, requestEvent,
  responseEvent,
  type ClassificationField, type FormField, type FormValues, type LookupField, type TrainingCommand,
} from './training-form';

function formValues(certificate: TrainingCertificate): FormValues {
  const { begin, end, actual, recognized, content } = certificate;
  return {
    begin, end, content,
    actualHours: actual?.hours,
    actualMinutes: actual?.minutes,
    recognizedHours: recognized?.hours,
    recognizedMinutes: recognized?.minutes,
  };
}

function send(root: HTMLElement, command: TrainingCommand): void {
  root.dispatchEvent(new root.ownerDocument.defaultView!.CustomEvent(requestEvent, {
    bubbles: true, detail: JSON.stringify(command),
  }));
}

function requestReply(root: HTMLElement, command: Extract<TrainingCommand, { kind: 'fill' | 'select' }>) {
  let reply: ReturnType<typeof parseReply>;
  const receive = (event: Event) => {
    const response = parseReply(event);
    if (response?.kind !== command.kind || (command.kind === 'select' &&
      (response.field !== command.field || response.value !== command.value))) return;
    reply = response;
  };
  root.addEventListener(responseEvent, receive);
  try {
    send(root, command);
  } finally {
    root.removeEventListener(responseEvent, receive);
  }
  return reply;
}

function parseReply(event: Event) {
  try {
    const detail = (event as CustomEvent<unknown>).detail;
    return typeof detail === 'string' && detail.length < 4096 ? JSON.parse(detail) : undefined;
  } catch {
    return undefined;
  }
}

const date = (value?: string) => value ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}` : '—';

type LookupStatus = { button: HTMLButtonElement; status: HTMLElement; settled: boolean };

export interface TrainingPanel {
  /** Training form this panel fills. */
  readonly root: HTMLElement;
  setStatus(message: string): void;
  /** Fills the form from the certificate, then shows what was applied and the remaining lookups. */
  applyCertificate(certificate: TrainingCertificate): void;
  /** Re-reads the native dialogs that hide the panel or block its choices. */
  refresh(): void;
  /** Asks KORUS to stop the pending lookup. The panel stays busy until the reply arrives. */
  cancelLookup(): void;
  /** Removes the panel and cancels its pending lookup. */
  close(): void;
}

/** Opens the result panel for one training form. `onDismiss` runs when the user hides it and must close it. */
export function openTrainingPanel(frame: Window, root: HTMLElement, onDismiss: () => void): TrainingPanel {
  const doc = frame.document;
  let lookup: LookupField | undefined;
  const optionButtons: HTMLButtonElement[] = [];
  const lookups: Partial<Record<LookupField, LookupStatus>> = {};

  const panel = doc.createElement('section');
  panel.className = 'korus-training-panel';
  panel.setAttribute('aria-label', '이수증 자동 입력');
  const style = doc.createElement('style');
  style.textContent = trainingPanelStyle;
  const header = doc.createElement('header');
  header.className = 'kt-header';
  const title = doc.createElement('h2');
  title.className = 'kt-title';
  title.textContent = '이수증 자동 입력';
  const close = doc.createElement('button');
  close.type = 'button';
  close.className = 'kt-button kt-close';
  close.textContent = '결과 숨기기';
  close.addEventListener('click', onDismiss);
  header.append(title, close);

  const body = doc.createElement('div');
  body.className = 'kt-body';
  const summary = doc.createElement('div');
  summary.className = 'kt-summary';
  const status = doc.createElement('div');
  status.className = 'kt-summary-status';
  status.setAttribute('role', 'status');
  const details = doc.createElement('div');
  details.className = 'kt-details';
  summary.append(status, details);

  const lookupSection = doc.createElement('div');
  lookupSection.className = 'kt-section';
  lookupSection.hidden = true;
  const lookupTitle = doc.createElement('h3');
  lookupTitle.className = 'kt-section-title';
  lookupTitle.textContent = '과정 및 교육기관';
  const lookupRows = doc.createElement('div');
  lookupRows.className = 'kt-lookups';
  lookupSection.append(lookupTitle, lookupRows);

  const optionRows = doc.createElement('div');
  optionRows.className = 'kt-section';
  const optionTitle = doc.createElement('h3');
  optionTitle.className = 'kt-section-title';
  optionTitle.textContent = '신청 분류';
  optionRows.append(optionTitle);
  const dialogHint = doc.createElement('p');
  dialogHint.className = 'kt-hint';
  dialogHint.textContent = '코러스 팝업을 닫으면 입력할 수 있습니다.';
  body.append(summary, dialogHint, lookupSection, optionRows);
  panel.append(style, header, body);
  for (const field of Object.keys(classifications) as ClassificationField[]) {
    optionRows.append(classificationRow(field));
  }
  root.addEventListener(responseEvent, onReply);
  doc.body.append(panel);
  refresh();
  return {
    root,
    setStatus(message) { status.textContent = message; },
    applyCertificate,
    refresh,
    cancelLookup,
    close() {
      root.removeEventListener(responseEvent, onReply);
      cancelLookup();
      panel.remove();
    },
  };

  function busy(): boolean {
    return !!lookup || hasTrainingDialog(doc);
  }

  function ready(event: Event): boolean {
    return event.isTrusted && panel.isConnected && getTrainingRoot(frame) === root && !busy();
  }

  function cancelLookup(): void {
    if (lookup) send(root, { kind: 'cancel' });
  }

  function refresh(): void {
    const disabled = busy();
    const hidden = !!attachmentDialog(doc);
    if (panel.hidden !== hidden) panel.hidden = hidden;
    for (const item of Object.values(lookups)) {
      item.button.disabled = disabled || item.settled;
    }
    for (const button of optionButtons) button.disabled = disabled;
    const hintHidden = !disabled || !!lookup;
    if (dialogHint.hidden !== hintHidden) dialogHint.hidden = hintHidden;
  }

  function onReply(event: Event): void {
    const reply = parseReply(event);
    if (!lookup || reply?.kind !== 'lookup' || reply.field !== lookup) return;
    const item = lookups[lookup];
    lookup = undefined;
    if (item) {
      item.settled = reply.applied === true;
      item.status.textContent = item.settled ? '입력됨' : reply.field === 'course'
        ? '자동 입력 보류 · 코러스에서 직접 입력' : '자동 선택 보류 · 코러스 조회 창에서 확인';
    }
    refresh();
  }

  function classificationRow(field: ClassificationField): HTMLElement {
    const { label, options } = classifications[field];
    const row = doc.createElement('div');
    row.className = field === 'learningCategory' || field === 'institutionCategory' ? 'kt-group kt-wide-group' : 'kt-group';
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', label);
    const heading = doc.createElement('span');
    heading.className = 'kt-label';
    heading.textContent = label;
    const result = doc.createElement('span');
    result.className = 'kt-choice-status';
    result.setAttribute('role', 'status');
    const choices = doc.createElement('div');
    choices.className = 'kt-choices';
    const buttons = options.map(([text, value]) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'kt-button';
      button.textContent = text;
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', event => {
        if (!ready(event)) return;
        const applied = requestReply(root, { kind: 'select', field, value })?.applied === true;
        result.textContent = applied ? '' : '선택을 반영하지 못했습니다.';
        if (!applied) return;
        for (const item of buttons) {
          item.setAttribute('aria-pressed', String(item === button));
        }
      });
      return button;
    });
    optionButtons.push(...buttons);
    choices.append(...buttons);
    row.append(heading, choices, result);
    return row;
  }

  function showLookup(field: LookupField, label: string, value: string, search = false): void {
    const row = doc.createElement('div');
    row.className = 'kt-lookup';
    const labelAndValue = doc.createElement('div');
    labelAndValue.className = 'kt-value';
    const heading = doc.createElement('span');
    heading.className = 'kt-label';
    heading.textContent = label;
    const extracted = doc.createElement('div');
    extracted.className = 'kt-extracted';
    extracted.textContent = value;
    extracted.title = value;
    labelAndValue.append(heading, extracted);
    const actions = doc.createElement('div');
    actions.className = 'kt-actions';
    const copy = doc.createElement('button');
    copy.type = 'button';
    copy.className = 'kt-button';
    copy.textContent = '복사';
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'kt-button kt-primary';
    button.textContent = field === 'course' ? '자동입력하기' : '교육기관 조회 및 입력';
    if (field === 'course') button.setAttribute('aria-label', '과정명 자동입력하기');
    const result = doc.createElement('span');
    result.className = 'kt-lookup-status';
    result.setAttribute('role', 'status');
    copy.addEventListener('click', async event => {
      if (!event.isTrusted) return;
      try {
        await frame.navigator.clipboard.writeText(value);
        copy.textContent = '복사됨';
      } catch {
        const range = doc.createRange();
        range.selectNodeContents(extracted);
        const selection = doc.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        result.textContent = '선택한 텍스트를 복사하세요.';
      }
    });
    button.addEventListener('click', event => {
      if (!ready(event)) return;
      lookup = field;
      result.textContent = field === 'course' ? '입력 중…' : '조회 중…';
      refresh();
      send(root, { kind: 'lookup', field, value, ...(search ? { search } : {}) });
    });
    actions.append(button, copy);
    row.append(labelAndValue, actions, result);
    lookupRows.append(row);
    lookupSection.hidden = false;
    lookups[field] = { button, status: result, settled: false };
  }

  function applyCertificate(certificate: TrainingCertificate): void {
    const values = formValues(certificate);
    const reply = requestReply(root, { kind: 'fill', values });
    const applied: FormField[] = Array.isArray(reply?.applied) ? reply.applied : [];
    const fields = Object.values(values).filter(value => value !== undefined).length;
    status.textContent = fields ? `입력 ${applied.length}개 · 보류 ${fields - applied.length}개`
      : certificate.course || certificate.institution ? '입력할 항목을 확인하세요.' : '이수증에서 입력할 항목을 찾지 못했습니다.';
    const add = (line: string, duration = false) => {
      const element = doc.createElement('div');
      if (duration) element.className = 'kt-duration';
      element.textContent = line;
      details.append(element);
    };
    if (certificate.begin || certificate.end) add(`기간 · ${date(certificate.begin)} ~ ${date(certificate.end)}`);
    if (certificate.actual) add(`실적시간 · ${certificate.actual.hours}시간 ${certificate.actual.minutes}분`, true);
    if (certificate.recognized) add(`인정시간 · ${certificate.recognized.hours}시간 ${certificate.recognized.minutes}분`, true);
    if (certificate.content) {
      const disclosure = doc.createElement('details');
      const summary = doc.createElement('summary');
      const content = doc.createElement('div');
      summary.textContent = '교육내용';
      content.textContent = certificate.content;
      disclosure.append(summary, content);
      details.append(disclosure);
    }
    if (certificate.course) {
      const registered = !!certificate.institution && registeredCourseInstitutions.has(certificate.institution);
      showLookup('course', '과정명', certificate.course, registered);
    }
    if (certificate.institution) showLookup('institution', '교육기관', certificate.institution);
    refresh();
  }
}
