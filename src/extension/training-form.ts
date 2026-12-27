import { KORUS_ORIGIN } from './korus-menus';

export const trainingRootSelector = '[id$="HRPFA1500101_NHRPFA013_01_form"]';
export const attachmentControlSuffix = 'btn_attfgNo_search';

export const fieldSuffix = {
  begin: 'cal_edcBeginDe',
  end: 'cal_edcEndDe',
  actualHours: 'edt_acmsltHour',
  actualMinutes: 'edt_acmsltMinute',
  recognizedHours: 'edt_rcognHour',
  recognizedMinutes: 'edt_rcognMinute',
  content: 'edt_edcCn',
} as const;

export type FormField = keyof typeof fieldSuffix;
export type FormValues = Partial<Record<FormField, string | number>>;
const lookupSuffix = {
  course: '_NHRHFA005_01_form',
  institution: '_NHRPFA007_01_form',
} as const;
export type LookupField = keyof typeof lookupSuffix;
// Courses of these institutions are registered in KORUS, so the course popup finds them by name.
export const registeredCourseInstitutions: ReadonlySet<string> = new Set(['국가공무원인재개발원']);

export const classifications = {
  learningMethod: {
    suffix: 'cbo_edcFomCode', label: '학습방법',
    options: [['집합', 'NHRF0049N00020'], ['사이버', 'NHRF0049N00030'], ['집합+사이버', 'NHRF0049N00040']],
  },
  learningCategory: {
    suffix: 'cbo_lrnKndCode', label: '학습종류',
    options: [['기관주관 사이버교육', 'NHRF0048N00020'], ['개인학습 기타', 'NHRF0048N00820']],
  },
  institutionCategory: {
    suffix: 'cbo_edctrSeCode', label: '교육기관구분',
    options: [['공무원교육기관', 'NHRF0025N00100'], ['직장교육', 'NHRF0025N00030'], ['개인학습', 'NHRF0025N00070']],
  },
  workHoursCategory: {
    suffix: 'cbo_edcTimeSeCode', label: '업무시간구분',
    options: [['업무시간', 'NHRF0043N00010'], ['업무시간외', 'NHRF0043N00020']],
  },
  domesticForeign: {
    suffix: 'cbo_hbrdSeCode', label: '국내외구분',
    options: [['국내', 'NFIA0051N00010'], ['국외', 'NFIA0051N00020']],
  },
  internalExternal: {
    suffix: 'cbo_schioSeCode', label: '교내외구분',
    options: [['교내', 'NARA0027N00010'], ['교외', 'NARA0027N00020']],
  },
  jobRelevance: {
    suffix: 'cbo_dtyRelateAt', label: '직무관계여부',
    options: [['Y', '1'], ['N', '2']],
  },
} as const;
export type ClassificationField = keyof typeof classifications;

export function isTrainingContext(frame: Window): boolean {
  try {
    const top = frame.top;
    return !!top && top !== frame && top.location.origin === KORUS_ORIGIN &&
      frame.location.origin === KORUS_ORIGIN && frame.location.pathname === '/cm/NUSS_UI/indexForSTD.html';
  } catch {
    return false;
  }
}

export function isVisible(element: HTMLElement): boolean {
  return element.isConnected && element.getClientRects().length > 0 &&
    element.ownerDocument.defaultView?.getComputedStyle(element).visibility === 'visible';
}

export function getTrainingRoot(frame: Window): HTMLElement | undefined {
  if (!isTrainingContext(frame)) return undefined;
  return getVisibleTrainingRoot([...frame.document.querySelectorAll<HTMLElement>(trainingRootSelector)]);
}

export function getVisibleTrainingRoot(candidates: readonly HTMLElement[]): HTMLElement | undefined {
  const roots = candidates.filter(isVisible);
  const root = roots[0];
  return roots.length === 1 && formControl(root, attachmentControlSuffix) ? root : undefined;
}

export function formControl(root: HTMLElement, suffix: string): HTMLElement | null {
  const id = `${root.id}_div_url_${suffix}`;
  return [...root.querySelectorAll<HTMLElement>(`[id$="_div_url_${suffix}"]`)]
    .find(control => control.id === id) ?? null;
}

// The file widget can remove and recreate its input while the same dialog stays open.
export function visibleAttachmentDialog(doc: Document, tracked?: HTMLElement): HTMLElement | undefined {
  const dialogs = [...doc.querySelectorAll<HTMLElement>('.ui-dialog[role="dialog"]')].filter(dialog => {
    const title = doc.getElementById(dialog.getAttribute('aria-labelledby') ?? '') ??
      dialog.querySelector('.ui-dialog-title');
    const label = title?.textContent?.trim();
    // A blank title can keep an existing session alive, but cannot validate a new selection.
    return (label === '파일관리' || (dialog === tracked && !label)) && isVisible(dialog);
  });
  return dialogs.length === 1 ? dialogs[0] : undefined;
}

export function attachmentDialog(doc: Document): { dialog: HTMLElement; input: HTMLInputElement } | undefined {
  const dialog = visibleAttachmentDialog(doc);
  if (!dialog) return undefined;
  const inputs = dialog.querySelectorAll<HTMLInputElement>('input#files[type="file"][name="files[]"][multiple]');
  return inputs.length === 1 ? { dialog, input: inputs[0] } : undefined;
}

/** Visible popups that look up `field`. */
export function lookupPopups(doc: Document, field: LookupField): HTMLElement[] {
  return [...doc.querySelectorAll<HTMLElement>(`[id$="${lookupSuffix[field]}"]`)].filter(isVisible);
}

export function hasTrainingDialog(doc: Document): boolean {
  if (visibleAttachmentDialog(doc)) return true;
  return (Object.keys(lookupSuffix) as LookupField[]).some(field => lookupPopups(doc, field).length > 0);
}
