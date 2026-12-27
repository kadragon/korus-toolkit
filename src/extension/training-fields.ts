import { calendarDate, hasValue, isBlank, linkedControl, modelValue, type LinkedControl } from './nexacro-control';
import {
  classifications, fieldSuffix, formControl, getTrainingRoot, isVisible,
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

function applyTrainingValues(
  root: HTMLElement, values: FormValues, edited: WeakSet<HTMLElement>,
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
        const matches = (expected: string | number) => hasValue(wrapper, control, field, expected, 'write');
        const mirror = mirrored[field];
        if (!root.contains(wrapper) || linkedControl(wrapper) !== control || edited.has(wrapper) ||
          (!isBlank(wrapper, control, field) && (mirror === undefined || !matches(mirror)))) break;
        if (!matches(value)) {
          control.set_value!(value);
        }
        if (!matches(value)) break;
        applied.push(field);
      }
    } catch {
      // A removed or no longer compatible control is reported as pending.
    }
  }

  function planDates() {
    const dates = plan(['begin', 'end']);
    if (dates?.length !== 1) return dates;

    // A partial certificate must also agree with the date already on the form.
    const { field, value } = dates[0];
    const other = field === 'begin' ? 'end' : 'begin';
    const wrapper = formControl(root, fieldSuffix[other]);
    const control = linkedControl(wrapper);
    if (!wrapper || !control || wrapper.contains(wrapper.ownerDocument.activeElement)) return undefined;
    if (isBlank(wrapper, control, other)) return dates;
    const existing = calendarDate(control);
    if (!existing || (field === 'begin' ? value > existing : value < existing)) return undefined;
    return dates;
  }

  function blankDuration(pair: readonly FormField[]) {
    // A zero is part of an existing duration when its other component is filled.
    const fields = plan(pair);
    return fields?.length === pair.length && fields.every(field => field.vacant) ? fields : undefined;
  }
  const actual = blankDuration(actualFields);
  const recognized = blankDuration(recognizedFields);
  let mirrored: FormValues = {};
  if (actual) {
    // KORUS mirrors actual setters into recognition. Guard the original pair before
    // any write, then allow only those mirror values to be replaced by explicit recognition.
    const candidate: FormValues = {
      recognizedHours: values.actualHours,
      recognizedMinutes: values.actualMinutes,
    };
    const recognitionBeforeMirror = plan(recognizedFields, candidate);
    const preservesPair = recognitionBeforeMirror?.every(({ wrapper, control, field, value }) =>
      hasValue(wrapper, control, field, value)) ||
      (recognitionBeforeMirror?.every(field => field.vacant) && !!recognized);
    if (preservesPair) {
      write(actual);
      mirrored = candidate;
    }
  }
  write(recognized, mirrored);
  write(planDates());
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

export interface TrainingFields {
  /**
   * Fills blank fields and returns those that now hold their value. A field the user edited, or
   * that already holds something else, is left alone together with its paired field.
   */
  fill(root: HTMLElement, values: FormValues): FormField[];
  /** Selects a classification code, replacing the current one, and reports whether KORUS kept it. */
  select(root: HTMLElement, field: ClassificationField, value: string): boolean;
}

/** Watches the training form for user edits from the moment it is created. */
export function createTrainingFields(frame: Window): TrainingFields {
  const edited = new WeakSet<HTMLElement>();
  const markEdited = (event: Event) => {
    if (!event.isTrusted) return;
    if (event.type === 'keydown' && !/^(?:[0-9]|Backspace|Delete|ArrowUp|ArrowDown)$/u.test((event as KeyboardEvent).key)) return;
    const root = getTrainingRoot(frame);
    const target = event.target as Node | null;
    if (!root || !target || !root.contains(target)) return;
    for (const suffix of Object.values(fieldSuffix)) {
      const wrapper = formControl(root, suffix);
      if (wrapper?.contains(target)) edited.add(wrapper);
    }
  };
  for (const event of ['input', 'change', 'keydown']) frame.document.addEventListener(event, markEdited, true);
  return {
    fill: (root, values) => applyTrainingValues(root, values, edited),
    select: selectClassification,
  };
}
