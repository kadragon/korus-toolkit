export const KORUS_ORIGIN = 'https://knue.korus.ac.kr';

export const korusMenus = [
  {
    id: 'training-records',
    label: '교육훈련 실적관리',
    url: `${KORUS_ORIGIN}/poc/mi/IndxCtr/indx.do#cmd=menu&mId=HRPFA1500101`,
    mId: 'HRPFA1500101',
    formSuffix: 'HRPFA1500101_NHRPFA013_01_form',
  },
] as const;

export const [trainingMenu] = korusMenus;

export function resolveKorusMenu(id: unknown): (typeof korusMenus)[number] {
  return korusMenus.find(menu => menu.id === id) ?? trainingMenu;
}
