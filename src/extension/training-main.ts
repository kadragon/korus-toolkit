import { hasValue, isBlank, linkedControl, modelValue, type LinkedControl } from './nexacro-control';
import { createTrainingLookup } from './training-lookup';
import { observeTrainingUpload } from './training-upload';
import {
  classifications, decodeCommand, fieldSuffix, formControl, getTrainingRoot, hasTrainingDialog,
  isTrainingContext, isVisible, requestEvent, responseEvent,
  type ClassificationField, type FormField, type FormValues,
} from './training-form';

const actualFields = ['actualHours', 'actualMinutes'] as const;
const recognizedFields = ['recognizedHours', 'recognizedMinutes'] as const;

interface FieldWrite {
  field: FormField;
  wrapper: HTMLElement;
  control: LinkedControl;
  value: string | number;
  vacant: boolean;
}

export function applyTrainingValues(
  root: HTMLElement, values: FormValues, edited: ReadonlySet<HTMLElement> = new Set(),
): FormField[] {
  const applied: FormField[] = [];
  function plan(fields: readonly FormField[], candidates = values): FieldWrite[] | undefined {
    const writes: FieldWrite[] = [];
    for (const field of fields) {
      const value = candidates[field];
      if (value === undefined) continue;
      const wrapper = formControl(root, fieldSuffix[field]);
      const control = linkedControl(wrapper);
      if (!wrapper || !isVisible(wrapper) || !control || typeof control.set_value !== 'function') return undefined;
      const vacant = !edited.has(wrapper) && isBlank(wrapper, control, field);
      if (!vacant && !hasValue(wrapper, control, field, value)) return undefined;
      if (field === 'content') {
        const input = wrapper.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:not([type="hidden"]), textarea');
        if (input && input.maxLength >= 0 && String(value).length > input.maxLength) return undefined;
      }
      writes.push({ field, wrapper, control, value, vacant });
    }
    return writes;
  }

  function write(fields: FieldWrite[] | undefined, mirrored: FormValues = {}) {
    if (!fields?.length) return;
    try {
      for (const { field, wrapper, control, value, vacant } of fields) {
        if (!vacant) continue;
        const mirror = mirrored[field];
        if (!root.contains(wrapper) || linkedControl(wrapper) !== control || edited.has(wrapper) ||
          (!isBlank(wrapper, control, field) && (mirror === undefined || !hasValue(wrapper, control, field, mirror)))) break;
        if (!hasValue(wrapper, control, field, value)) {
          control.set_value!(value);
        }
        if (!hasValue(wrapper, control, field, value)) break;
        applied.push(field);
      }
    } catch {
      // A removed or no longer compatible control is reported as pending.
    }
  }

  const paired = (pair: readonly FormField[]) => pair.every(field => values[field] !== undefined) ? plan(pair) : undefined;
  const actual = paired(actualFields);
  const recognized = paired(recognizedFields);
  let mirrored: FormValues = {};
  if (actual?.some(field => field.vacant)) {
    // KORUS mirrors actual setters into recognition. Guard the original pair before
    // any write, then allow only those mirror values to be replaced by explicit recognition.
    const candidate: FormValues = {
      recognizedHours: values.actualHours,
      recognizedMinutes: values.actualMinutes,
    };
    const recognitionBeforeMirror = plan(recognizedFields, candidate);
    const preservesPair = recognitionBeforeMirror?.every(({ wrapper, control, field, value }) =>
      hasValue(wrapper, control, field, value)) ||
      (recognitionBeforeMirror?.every(field => field.vacant) && recognized?.every(field => field.vacant));
    if (preservesPair) {
      write(actual);
      mirrored = candidate;
    }
  }
  write(recognized, mirrored);
  write(plan(['begin', 'end']));
  write(plan(['content']));
  return applied;
}

function selectClassification(root: HTMLElement, field: ClassificationField, value: string): boolean {
  const wrapper = formControl(root, classifications[field].suffix);
  const control = linkedControl(wrapper);
  if (!wrapper || !isVisible(wrapper) || !control?.set_value || control.enable === false) return false;
  try {
    if (!control.getInnerDataset?.()) return false;
    control.set_value(value);
    return modelValue(control) === value;
  } catch {
    return false;
  }
}

export function startTrainingMain(frame: Window): void {
  if (!isTrainingContext(frame)) return;
  observeTrainingUpload(frame);
  const lookup = createTrainingLookup(frame);
  const doc = frame.document;
  const edited = new WeakMap<HTMLElement, Set<HTMLElement>>();
  const markEdited = (event: Event) => {
    if (!event.isTrusted) return;
    if (event.type === 'keydown' && !/^(?:[0-9]|Backspace|Delete|ArrowUp|ArrowDown)$/u.test((event as KeyboardEvent).key)) return;
    const root = getTrainingRoot(frame);
    const target = event.target as Node | null;
    if (!root || !target || !root.contains(target)) return;
    for (const suffix of Object.values(fieldSuffix)) {
      const wrapper = formControl(root, suffix);
      if (wrapper?.contains(target)) {
        const fields = edited.get(root) ?? new Set<HTMLElement>();
        fields.add(wrapper);
        edited.set(root, fields);
      }
    }
  };
  for (const event of ['input', 'change', 'keydown']) doc.addEventListener(event, markEdited, true);
  doc.addEventListener(requestEvent, event => {
    const command = decodeCommand((event as CustomEvent<unknown>).detail);
    if (!command) return;
    if (command.kind === 'cancel') {
      // The panel also closes because its form was hidden, so the owner need not be visible.
      lookup.cancel(event.target);
      return;
    }
    const root = getTrainingRoot(frame);
    if (!root || event.target !== root) return;
    const reply = (data: object) => root.dispatchEvent(new doc.defaultView!.CustomEvent(responseEvent, {
      detail: JSON.stringify(data),
    }));
    if (command.kind === 'fill') {
      reply({ kind: 'fill', applied: applyTrainingValues(root, command.values, edited.get(root)) });
    } else if (command.kind === 'select') {
      const { field, value } = command;
      const applied = !lookup.pending && !hasTrainingDialog(doc) && selectClassification(root, field, value);
      reply({ kind: 'select', field, value, applied });
    } else if (lookup.pending) {
      reply({ kind: 'lookup', field: command.field, applied: false });
    } else {
      const { field } = command;
      void lookup.start(root, command).then(({ applied, cancelled }) => {
        reply({ kind: 'lookup', field, applied, ...(cancelled ? { cancelled } : {}) });
      });
    }
  }, true);
}

if (typeof window !== 'undefined') startTrainingMain(window);
