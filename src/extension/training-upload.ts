import { attachmentDialog, getTrainingRoot, visibleAttachmentDialog } from './training-form';
import { reportUpload, uploadFileKey, uploadResetEvent } from './training-protocol';

type UploadResult = { success?: boolean; rows?: { attfgNo?: string } };
type UploadSettings = { url?: string; type?: string; data?: unknown };
type AjaxHandler = (
  event: unknown, request: { responseJSON?: UploadResult },
  settings: UploadSettings, result?: UploadResult,
) => void;

// The widget replaces its file input when queuing a file. Observe its completed
// jQuery request so the listener does not depend on either input element surviving.
export function observeTrainingUpload(frame: Window): void {
  const doc = frame.document;
  const view = doc.defaultView!;
  type Session = { root: HTMLElement; dialog: HTMLElement; pending: Map<string, number> };
  let active: Session | undefined;
  const requests = new WeakMap<object, Session & { keys: string[] }>();
  let subscribed = false;

  const started: AjaxHandler = (_event, request, settings) => {
    const { url, type, data } = settings;
    if (!active || active.root !== getTrainingRoot(frame) || visibleAttachmentDialog(doc, active.dialog) !== active.dialog ||
      !url || type?.toUpperCase() !== 'POST' || !(data instanceof view.FormData)) return;
    let endpoint: URL;
    try {
      endpoint = new URL(url, frame.location.href);
    } catch {
      return;
    }
    if (endpoint.origin !== frame.location.origin || endpoint.pathname !== '/cm/c/cm/FileCtr/uploadFiles.do') return;
    const keys: string[] = [];
    data.forEach(file => {
      if (file instanceof view.File) keys.push(uploadFileKey(file));
    });
    for (const key of keys) active.pending.set(key, (active.pending.get(key) ?? 0) + 1);
    if (keys.length) {
      requests.set(request, { ...active, keys });
      reportUpload(active.root, keys, 'started');
    }
  };
  const finish = (request: object, result?: UploadResult) => {
    const accepted = requests.get(request);
    requests.delete(request);
    if (!accepted) return;
    // A parallel request can still confirm the selection after this one fails.
    for (const key of accepted.keys) {
      const remaining = accepted.pending.get(key)! - 1;
      if (remaining) accepted.pending.set(key, remaining);
      else accepted.pending.delete(key);
    }
    if (accepted.pending !== active?.pending || accepted.root !== getTrainingRoot(frame) ||
      visibleAttachmentDialog(doc, accepted.dialog) !== accepted.dialog) return;
    if (result?.success === false) {
      const failed = accepted.keys.filter(key => !accepted.pending.has(key));
      if (failed.length) reportUpload(accepted.root, failed, 'failed');
    } else if (typeof result?.rows?.attfgNo === 'string' && result.rows.attfgNo.trim()) {
      reportUpload(accepted.root, accepted.keys, 'completed');
    }
  };

  // The widget may reuse the same dialog element across attachment sessions.
  doc.addEventListener(uploadResetEvent, event => {
    if (event.target === active?.root) active = undefined;
  }, true);

  doc.addEventListener('change', event => {
    if (!event.isTrusted) return;
    const root = getTrainingRoot(frame);
    const popup = attachmentDialog(doc);
    if (!root || !popup || event.target !== popup.input) return;
    const jquery = (frame as Window & {
      jQuery?: (document: Document) => { on(type: string, handler: AjaxHandler): void };
    }).jQuery;
    if (!subscribed) {
      if (typeof jquery !== 'function') return;
      const events = jquery(doc);
      events.on('ajaxSend.korusTrainingUpload', started);
      events.on('ajaxSuccess.korusTrainingUpload', (_event, request, _settings, result) => {
        finish(request, result ?? request.responseJSON);
      });
      events.on('ajaxError.korusTrainingUpload', (_event, request) => finish(request, { success: false }));
      subscribed = true;
    }
    if (active?.root !== root || active.dialog !== popup.dialog) {
      active = { root, dialog: popup.dialog, pending: new Map() };
    }
  }, true);
}
