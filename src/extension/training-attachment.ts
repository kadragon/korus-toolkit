import { readTrainingPdf } from './training-pdf';
import { openTrainingPanel, type TrainingPanel } from './training-panel';
import {
  attachmentControlSuffix, attachmentDialog, formControl, getTrainingRoot, getVisibleTrainingRoot, isTrainingContext, isVisible,
  trainingRootSelector, visibleAttachmentDialog,
} from './training-form';
import { onUploadStatus, uploadFileKey, uploadResetEvent } from './training-protocol';

export function observeTrainingAttachment(
  frame: Window, readPdf: typeof readTrainingPdf = readTrainingPdf,
): void {
  if (!isTrainingContext(frame)) return;
  const doc = frame.document;
  if (!doc.body) return;
  let armed: {
    root: HTMLElement;
    dialog?: HTMLElement;
    deadline: number;
    // Only the same File object is a repeat. Even the modification time can coincide.
    selected: Set<File>;
    failed: Map<string, { file: File; retrying: boolean }>;
    uploaded: Set<File>;
  } | undefined;
  let panel: TrainingPanel | undefined;
  let parsing: AbortController | undefined;
  let titleHint: HTMLElement | undefined;

  const clearPanel = () => {
    parsing?.abort();
    parsing = undefined;
    panel?.close();
    panel = undefined;
  };

  const sync = (root: HTMLElement | undefined) => {
    if (titleHint && titleHint.parentElement !== root) {
      titleHint.remove();
      titleHint = undefined;
    }
    const title = !titleHint && root ? doc.getElementById(root.id + '_stc_titlebar') : null;
    if (root && title && root.contains(title)) {
      const rect = title.getBoundingClientRect();
      const parent = root.getBoundingClientRect();
      if (rect.width && rect.height) {
        titleHint = doc.createElement('span');
        titleHint.textContent = 'PDF 이수증을 업로드하면 자동으로 분석합니다.';
        Object.assign(titleHint.style, {
          position: 'absolute', zIndex: '1', left: `${rect.right - parent.left + 8}px`,
          top: `${rect.top - parent.top + rect.height / 2}px`, transform: 'translateY(-50%)',
          color: '#244f7d', background: '#eef5fc', borderRadius: '5px', padding: '3px 8px',
          font: '12px/1.5 system-ui, sans-serif', whiteSpace: 'nowrap', pointerEvents: 'none',
        });
        root.append(titleHint);
      }
    }
    if (armed || panel) {
      const popup = visibleAttachmentDialog(doc, armed?.dialog);
      if (armed && (root !== armed.root || (!armed.dialog && Date.now() > armed.deadline))) {
        armed = undefined;
      } else if (armed?.dialog && popup !== armed.dialog) {
        const { root: owner, dialog, uploaded } = armed;
        armed = undefined;
        if (!popup && !isVisible(dialog) && uploaded.size) void analyzeFiles(owner, [...uploaded]);
      } else if (armed && !armed.dialog && popup) {
        armed.dialog = popup;
      }
      if (panel && root !== panel.root) clearPanel();
      else panel?.refresh();
    }
  };

  let candidates: HTMLElement[] = [];
  const observer = new (doc.defaultView!.MutationObserver)(records => {
    if (armed || panel || records.some(record => {
      if (record.type === 'attributes') {
        const target = record.target as Element;
        return (record.attributeName === 'id' && target.matches(trainingRootSelector)) ||
          candidates.some(root => target.contains(root) || root.contains(target));
      }
      return candidates.some(root => !root.isConnected || root.contains(record.target)) ||
        [...record.addedNodes].some(node => node instanceof doc.defaultView!.Element &&
          (node.matches(trainingRootSelector) || !!node.querySelector(trainingRootSelector)));
    })) discover();
  });

  function discover(): void {
    if (!isTrainingContext(frame)) {
      observer.disconnect();
      sync(undefined);
      return;
    }
    const next = [...doc.querySelectorAll<HTMLElement>(trainingRootSelector)];
    if ((candidates.length > 0) !== (next.length > 0)) watch(next.length > 0);
    candidates = next;
    sync(getVisibleTrainingRoot(candidates));
  }

  function watch(hasCandidates: boolean): void {
    // A form can mount under any entry route. Observe visibility only while a candidate exists.
    observer.observe(doc.body, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: hasCandidates ? ['id', 'class', 'style', 'aria-hidden', 'hidden'] : ['id'],
    });
  }

  watch(false);
  discover();

  const arm = (event: Event) => {
    if (!event.isTrusted || (event.type === 'keydown' && !['Enter', ' '].includes((event as KeyboardEvent).key))) return;
    const target = event.target;
    if (!(target instanceof doc.defaultView!.Element) ||
      !target.closest(`[id$="_div_url_${attachmentControlSuffix}"]`)) return;
    const root = getTrainingRoot(frame);
    if (!root || !formControl(root, attachmentControlSuffix)?.contains(target) || visibleAttachmentDialog(doc, armed?.dialog)) return;
    if (armed?.root === root && !armed.dialog && Date.now() < armed.deadline) return;
    if (parsing) {
      parsing.abort();
      parsing = undefined;
      panel?.setStatus('이수증 읽기를 중단했습니다. 이수증을 다시 업로드하세요.');
    }
    panel?.cancelLookup();
    armed = { root, deadline: Date.now() + 8000, selected: new Set(), failed: new Map(), uploaded: new Set() };
    root.dispatchEvent(new doc.defaultView!.CustomEvent(uploadResetEvent));
  };
  for (const event of ['pointerdown', 'keydown', 'click']) doc.addEventListener(event, arm, true);

  doc.addEventListener('change', event => {
    if (!event.isTrusted || !armed) return;
    const popup = attachmentDialog(doc);
    if (!popup || event.target !== popup.input) {
      // A missed selection could later confirm an older file with the same name and size.
      const input = event.target;
      if (input instanceof doc.defaultView!.HTMLInputElement && input.type === 'file' &&
        input.files?.length && armed.dialog?.contains(input)) armed = undefined;
      return;
    }
    sync(getTrainingRoot(frame));
    if (!armed || popup.dialog !== armed.dialog || getTrainingRoot(frame) !== armed.root) return;
    for (const file of popup.input.files ?? []) {
      // A queued retry can still succeed until a new selection replaces the failed file.
      const key = uploadFileKey(file);
      const previous = armed.failed.get(key);
      if (previous && !previous.retrying) {
        armed.selected.delete(previous.file);
        armed.failed.delete(key);
      }
      armed.selected.add(file);
    }
  }, true);

  onUploadStatus(doc, (keys, target, status) => {
    if (!armed?.dialog || target !== armed.root || getTrainingRoot(frame) !== armed.root ||
      visibleAttachmentDialog(doc, armed.dialog) !== armed.dialog) return;
    for (const key of keys) {
      const previous = armed.failed.get(key);
      if (status === 'started') {
        // A second start makes the eventual failure ambiguous across same-key requests.
        if (previous?.retrying) armed.failed.delete(key);
        else if (previous) previous.retrying = true;
        continue;
      }
      armed.failed.delete(key);
      const matches = [...armed.selected].filter(file => uploadFileKey(file) === key);
      if (status === 'failed') {
        if (matches.length === 1) armed.failed.set(key, { file: matches[0], retrying: false });
        else if (previous?.retrying) armed.selected.delete(previous.file);
        continue;
      }
      for (const file of matches) {
        armed.uploaded.add(file);
        armed.selected.delete(file);
      }
    }
  });

  async function analyzeFiles(root: HTMLElement, files: File[]) {
    clearPanel();
    const pdfs = files.filter(file => /\.pdf$/iu.test(file.name) || file.type === 'application/pdf');
    const opened = openTrainingPanel(frame, root, clearPanel);
    panel = opened;
    if (pdfs.length !== 1) {
      opened.setStatus(pdfs.length ? '자동 입력할 PDF를 하나만 선택하세요.' : '선택한 파일에 PDF가 없습니다.');
      return;
    }

    opened.setStatus('이수증을 읽는 중…');
    const controller = new AbortController();
    parsing = controller;
    const current = () => parsing === controller && !controller.signal.aborted && panel === opened && getTrainingRoot(frame) === root;
    try {
      const certificate = await readPdf(pdfs[0], controller.signal);
      if (current()) opened.applyCertificate(certificate);
    } catch {
      if (current()) opened.setStatus('PDF에서 글자를 읽을 수 없습니다. 텍스트가 포함된 이수증을 선택하세요.');
    } finally {
      if (parsing === controller) parsing = undefined;
    }
  }
}

if (typeof window !== 'undefined') observeTrainingAttachment(window);
