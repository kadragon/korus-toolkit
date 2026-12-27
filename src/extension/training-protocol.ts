import { compactDate } from './training-date';
import {
  classifications, fieldSuffix, type ClassificationField, type FormField, type FormValues, type LookupField,
} from './training-form';

// The isolated and MAIN world scripts share no objects. They exchange JSON strings on events of the training form.
export const requestEvent = 'korus-toolkit:training-request';
export const responseEvent = 'korus-toolkit:training-response';
export const uploadResetEvent = 'korus-toolkit:training-upload-reset';
export const uploadFailedEvent = 'korus-toolkit:training-upload-failed';
export const uploadCompleteEvent = 'korus-toolkit:training-upload-complete';

export type TrainingCommand =
  | { kind: 'fill'; values: FormValues }
  | { kind: 'lookup'; field: LookupField; value: string; search?: true }
  | { kind: 'select'; field: ClassificationField; value: string }
  | { kind: 'cancel' };

export type TrainingReply =
  | { kind: 'fill'; applied: FormField[] }
  | { kind: 'lookup'; field: LookupField; applied: boolean; cancelled?: boolean }
  | { kind: 'select'; field: ClassificationField; value: string; applied: boolean };

function dispatch(root: HTMLElement, type: string, data: unknown, bubbles = false): void {
  root.dispatchEvent(new root.ownerDocument.defaultView!.CustomEvent(type, { bubbles, detail: JSON.stringify(data) }));
}

export function sendCommand(root: HTMLElement, command: TrainingCommand): void {
  dispatch(root, requestEvent, command, true);
}

export function onCommand(doc: Document, handle: (command: TrainingCommand, target: EventTarget | null) => void): void {
  doc.addEventListener(requestEvent, event => {
    const command = decodeCommand((event as CustomEvent<unknown>).detail);
    if (command) handle(command, event.target);
  }, true);
}

export function sendReply(root: HTMLElement, reply: TrainingReply): void {
  dispatch(root, responseEvent, reply);
}

/** Runs `handle` for every reply sent to `root` until the returned function is called. */
export function onReply(root: HTMLElement, handle: (reply: TrainingReply) => void): () => void {
  const receive = (event: Event) => {
    const reply = decodeReply((event as CustomEvent<unknown>).detail);
    if (reply) handle(reply);
  };
  root.addEventListener(responseEvent, receive);
  return () => root.removeEventListener(responseEvent, receive);
}

type ImmediateCommand = Extract<TrainingCommand, { kind: 'fill' | 'select' }>;

/** Sends a command that is answered before the call returns. A lookup takes longer, so watch `onReply` for it. */
export function requestReply<Command extends ImmediateCommand>(
  root: HTMLElement, command: Command,
): Extract<TrainingReply, { kind: Command['kind'] }> | undefined {
  const sent: ImmediateCommand = command;
  let answer: TrainingReply | undefined;
  const stop = onReply(root, reply => {
    if (reply.kind !== sent.kind || (sent.kind === 'select' && reply.kind === 'select' &&
      (reply.field !== sent.field || reply.value !== sent.value))) return;
    answer = reply;
  });
  try {
    sendCommand(root, command);
  } finally {
    stop();
  }
  return answer as Extract<TrainingReply, { kind: Command['kind'] }> | undefined;
}

/** Names an uploaded file by everything a confirmation carries about it. */
export function uploadFileKey(file: Pick<File, 'name' | 'size'>): string {
  return JSON.stringify([file.name, file.size]);
}

const uploadEvents = {
  started: 'korus-toolkit:training-upload-started',
  failed: uploadFailedEvent,
  completed: uploadCompleteEvent,
} as const;
type UploadStatus = keyof typeof uploadEvents;

export function reportUpload(root: HTMLElement, keys: readonly string[], status: UploadStatus): void {
  dispatch(root, uploadEvents[status], keys);
}

export function onUploadStatus(
  doc: Document, handle: (keys: string[], target: EventTarget | null, status: UploadStatus) => void,
): void {
  for (const status of Object.keys(uploadEvents) as UploadStatus[]) {
    doc.addEventListener(uploadEvents[status], event => {
      const keys = parseDetail((event as CustomEvent<unknown>).detail, 32768);
      if (Array.isArray(keys) && keys.every(key => typeof key === 'string')) handle(keys, event.target, status);
    }, true);
  }
}

function parseDetail(detail: unknown, max: number): any {
  if (typeof detail !== 'string' || detail.length > max) return undefined;
  try {
    return JSON.parse(detail);
  } catch {
    return undefined;
  }
}

function decodeReply(detail: unknown): TrainingReply | undefined {
  const reply = parseDetail(detail, 4095);
  if (reply?.kind === 'fill') return { kind: 'fill', applied: Array.isArray(reply.applied) ? reply.applied : [] };
  if (reply?.kind === 'lookup' || reply?.kind === 'select') return { ...reply, applied: reply.applied === true };
  return undefined;
}

function validText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim() === value && value.length > 0 &&
    value.length <= max && !/[\p{Cc}\p{Cf}]/u.test(value);
}

function validField(field: FormField, value: unknown): boolean {
  if (field === 'content') return validText(value, 1000);
  if (field === 'begin' || field === 'end') {
    if (typeof value !== 'string' || !/^\d{8}$/u.test(value)) return false;
    return compactDate(value.slice(0, 4), value.slice(4, 6), value.slice(6)) === value;
  }
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 &&
    value <= (field.endsWith('Minutes') ? 59 : 999);
}

export function decodeCommand(detail: unknown): TrainingCommand | undefined {
  const command = parseDetail(detail, 4096);
  if (!command) return undefined;
  if (command.kind === 'cancel') return { kind: 'cancel' };
  if (command.kind === 'lookup' && (command.field === 'course' || command.field === 'institution') &&
    validText(command.value, command.field === 'course' ? 200 : 100)) {
    const search = command.field === 'course' && command.search === true;
    return { kind: 'lookup', field: command.field, value: command.value, ...(search ? { search } : {}) };
  }
  if (command.kind === 'select' && typeof command.field === 'string' && Object.hasOwn(classifications, command.field)) {
    const field = command.field as ClassificationField;
    const value: unknown = command.value;
    if (typeof value === 'string' && classifications[field].options.some(([, code]) => code === value)) {
      return { kind: 'select', field, value };
    }
  }
  if (command.kind !== 'fill' || !command.values || typeof command.values !== 'object' ||
    Array.isArray(command.values)) return undefined;
  const values: FormValues = {};
  for (const [field, value] of Object.entries(command.values)) {
    const key = field as FormField;
    if (!Object.hasOwn(fieldSuffix, field) || !validField(key, value)) return undefined;
    values[key] = value as string | number;
  }
  return { kind: 'fill', values };
}
