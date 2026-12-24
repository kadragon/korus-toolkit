import type { FormField } from './training-form';

export interface LookupDataset {
  addEventHandler(event: 'onload', handler: LoadHandler, scope: LinkedControl): void;
  removeEventHandler(event: 'onload', handler: LoadHandler, scope: LinkedControl): void;
  getRowCount?(): number;
  getColumn?(row: number, column: string): unknown;
}
export type LoadHandler = (source: unknown, event: { reason?: number; errorcode?: number }) => void;

export interface LinkedControl {
  value?: unknown;
  text?: unknown;
  enable?: boolean;
  set_value?(value: string | number): void;
  get_value?(): unknown;
  click?(): void;
  getBindDataset?(): LookupDataset | undefined;
  getCellText?(row: number, cell: number): unknown;
  getInnerDataset?(): unknown;
}

export function linkedControl(wrapper: HTMLElement | null): LinkedControl | undefined {
  return (wrapper as (HTMLElement & {
    _linked_element?: { linkedcontrol?: LinkedControl };
  }) | null)?._linked_element?.linkedcontrol;
}

export function modelValue(control: LinkedControl): unknown {
  return typeof control.get_value === 'function' ? control.get_value() : control.value;
}

export function empty(value: unknown): boolean {
  return value == null || value === '';
}

const editableInputs = (wrapper: HTMLElement) =>
  [...wrapper.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type="hidden"]), textarea')];
const isDate = (field?: FormField) => field === 'begin' || field === 'end';

export function isBlank(wrapper: HTMLElement, control: LinkedControl, field?: FormField): boolean {
  const zero = (value: unknown) => value === 0 || value === '0';
  const blankDisplay = (value: unknown) => empty(value) ||
    (isDate(field) && typeof value === 'string' && /^[-./_\s]*$/u.test(value)) ||
    (field !== undefined && (field.endsWith('Hours') || field.endsWith('Minutes')) && zero(value));
  const current = modelValue(control);
  if ((!('value' in control) && typeof control.get_value !== 'function') ||
    control.enable === false || !(isDate(field) ? empty(current) : blankDisplay(current)) ||
    !blankDisplay(control.text) ||
    wrapper.contains(wrapper.ownerDocument.activeElement)) return false;
  return editableInputs(wrapper).every(input => blankDisplay(input.value));
}

export function hasValue(wrapper: HTMLElement, control: LinkedControl, field: FormField, value: string | number): boolean {
  if (wrapper.contains(wrapper.ownerDocument.activeElement)) return false;
  const current = modelValue(control);
  if (empty(current)) return false;
  if (!isDate(field)) return String(current) === String(value);
  const expected = String(value);
  const display = String(control.text ?? '').replace(/[-./\s]/gu, '');
  return String(current) === expected || display === expected;
}
