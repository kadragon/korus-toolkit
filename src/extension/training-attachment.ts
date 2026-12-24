import { readTrainingPdf } from './training-pdf';
import { openTrainingPanel, type TrainingPanel } from './training-panel';
import {
  attachmentControlSuffix, attachmentDialog, formControl, getTrainingRoot, getVisibleTrainingRoot, isTrainingContext,
  trainingRootSelector, uploadCompleteEvent, uploadFileKey,
} from './training-form';

/** Adds a file, replacing an earlier selection of the same one. */
function withFile(files: File[], file: File): File[] {
  return [...files.filter(other => uploadFileKey(other) !== uploadFileKey(file) ||
    other.lastModified !== file.lastModified), file];
}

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
    /** Selected files with no upload confirmation yet. */
    selected: File[];
    uploaded: File[];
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
      const popup = attachmentDialog(doc);
      if (armed && (root !== armed.root || (!armed.dialog && Date.now() > armed.deadline))) {
        armed = undefined;
      } else if (armed?.dialog && popup?.dialog !== armed.dialog) {
        const finished = armed;
        armed = undefined;
        if (!popup && finished.uploaded.length) void analyzeFiles(finished.root, finished.uploaded);
      } else if (armed && !armed.dialog && popup) {
        armed.dialog = popup.dialog;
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
    if (!root || !formControl(root, attachmentControlSuffix)?.contains(target) || attachmentDialog(doc)) return;
    if (armed?.root === root && !armed.dialog && Date.now() < armed.deadline) return;
    if (parsing) {
      parsing.abort();
      parsing = undefined;
      panel?.setStatus('이수증 읽기를 중단했습니다. 이수증을 다시 업로드하세요.');
    }
    panel?.cancelLookup();
    armed = { root, deadline: Date.now() + 8000, selected: [], uploaded: [] };
  };
  for (const event of ['pointerdown', 'keydown', 'click']) doc.addEventListener(event, arm, true);

  doc.addEventListener('change', event => {
    if (!event.isTrusted || !armed) return;
    const popup = attachmentDialog(doc);
    if (!popup || event.target !== popup.input) return;
    sync(getTrainingRoot(frame));
    if (!armed || popup.dialog !== armed.dialog || getTrainingRoot(frame) !== armed.root) return;
    for (const file of popup.input.files ?? []) armed.selected = withFile(armed.selected, file);
  }, true);

  doc.addEventListener(uploadCompleteEvent, event => {
    if (!armed || event.target !== armed.root || getTrainingRoot(frame) !== armed.root) return;
    const detail = (event as CustomEvent<unknown>).detail;
    if (typeof detail !== 'string' || detail.length > 32768) return;
    let keys: unknown;
    try {
      keys = JSON.parse(detail);
    } catch {
      return;
    }
    if (!Array.isArray(keys) || !keys.every(key => typeof key === 'string')) return;
    for (const key of keys) {
      // A confirmation carries no more than the key. Files that share it all count, so the panel asks instead of guessing.
      for (const file of armed.selected.filter(file => uploadFileKey(file) === key)) {
        armed.uploaded = withFile(armed.uploaded, file);
      }
      armed.selected = armed.selected.filter(file => uploadFileKey(file) !== key);
    }
  }, true);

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
