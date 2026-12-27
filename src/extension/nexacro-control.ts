import { compactDate } from './training-date';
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

function dateDisplay(control: LinkedControl): string {
  return String(control.text ?? '').replace(/[-./\s]/gu, '');
}

/** A native calendar can expose an opaque model object and a masked date as text. */
export function calendarDate(control: LinkedControl): string | undefined {
  const current = String(modelValue(control) ?? '');
  const date = /^\d{8}$/u.test(current) ? current : dateDisplay(control);
  const match = /^(\d{4})(\d{2})(\d{2})$/u.exec(date);
  return match ? compactDate(match[1], match[2], match[3]) : undefined;
}

export function hasValue(
  wrapper: HTMLElement, control: LinkedControl, field: FormField, value: string | number,
  phase: 'plan' | 'write' = 'plan',
): boolean {
  if (wrapper.contains(wrapper.ownerDocument.activeElement)) return false;
  const current = modelValue(control);
  if (empty(current)) return false;
  if (typeof value === 'number') {
    // A matching model can still have an uncommitted edit that a mirrored setter would erase.
    // During a write to a previously blank pair the display can still show its initial zero.
    const agrees = (display: unknown) => empty(display) || String(display) === String(value) ||
      (phase === 'write' && (display === 0 || display === '0'));
    return String(current) === String(value) && agrees(control.text) &&
      editableInputs(wrapper).every(input => agrees(input.value));
  }
  return isDate(field) ? calendarDate(control) === value : String(current) === value;
}
