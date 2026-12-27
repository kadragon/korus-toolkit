import { describe, expect, it } from 'vitest';
import { parseTrainingCertificate } from './training-certificate';

describe('training certificate labels', () => {
  it('reads spaced Korean labels, uses signer as issuer, and defaults both durations', () => {
    expect(parseTrainingCertificate([
      '과 정: 모형 조립 입문',
      '기 간: 2031.02.03. ~ 2031.03.04.',
      '상 시 학 습 인 정 시 간: 2시간45분',
      '위 사람은 가상연합모형교육원에서 실시한 교육을 이수했습니다.',
      '모형교육원장',
    ])).toMatchObject({
      course: '모형 조립 입문',
      institution: '모형교육원',
      begin: '20310203',
      end: '20310304',
      actual: { hours: 2, minutes: 45 },
      recognized: { hours: 2, minutes: 45 },
      content: undefined,
    });
  });

  it('keeps distinct explicit durations and reads only labeled content and institution', () => {
    expect(parseTrainingCertificate([
      '교육기관명: 가상 교육센터 발급기관: 가상 출판실',
      '실적시간: 3시간10분 인정시간: 50분',
      '교육내용:',
      '종이 모형 제작의 기초',
      '교육분류: 집합교육',
    ])).toMatchObject({
      institution: '가상 교육센터',
      actual: { hours: 3, minutes: 10 },
      recognized: { hours: 0, minutes: 50 },
      content: '종이 모형 제작의 기초',
    });
  });

  it.each(['교육내용', '교육기관'])('does not use the next classification as a missing %s value', label => {
    const result = parseTrainingCertificate([`${label}:`, '교육분류: 집합교육']);
    expect(result.content).toBeUndefined();
    expect(result.institution).toBeUndefined();
  });

  it('ends a field at an inline classification without extracting it', () => {
    const result = parseTrainingCertificate(['교육기관: 가상 교육센터 교 육 분 류：집합교육 교육시간: 30분']);
    expect(result.institution).toBe('가상 교육센터');
    expect(result.actual).toEqual({ hours: 0, minutes: 30 });
    expect(result).not.toHaveProperty('classification');
  });

  it('preserves unrelated colons in content on the next line', () => {
    expect(parseTrainingCertificate(['교육내용:', '실습: 모형 제작']).content).toBe('실습: 모형 제작');
  });

  it('does not use the holder name as missing training content', () => {
    expect(parseTrainingCertificate(['교육내용:', '성 명 : 가상인물']).content).toBeUndefined();
  });

  it('ends the institution at an inline holder name and keeps later fields', () => {
    const result = parseTrainingCertificate(['교육기관: 모형교육원 성명：가상인물 교육시간: 30분']);
    expect(result.institution).toBe('모형교육원');
    expect(result.actual).toEqual({ hours: 0, minutes: 30 });
  });

  it('uses the labeled issuer when no training institution is listed', () => {
    expect(parseTrainingCertificate(['발급기관: 가상 출판실']).institution).toBe('가상 출판실');
  });

  it.each([
    '교육기관: 가상 교육센터 연수기관: 가상 연수원',
    '교육기관:',
  ])('leaves the institution unresolved despite an issuer for %s', labels => {
    expect(parseTrainingCertificate([labels, '발급기관: 가상 출판실']).institution).toBeUndefined();
  });

  it('omits hours that overflow after adding minutes without dropping a valid duration', () => {
    expect(parseTrainingCertificate(['교육시간: 999시간 60분 인정시간: 30분'])).toMatchObject({
      actual: undefined, recognized: { hours: 0, minutes: 30 },
    });
  });

  it('defaults an explicitly labeled training duration into both fields', () => {
    expect(parseTrainingCertificate(['교육시간: 75분'])).toMatchObject({
      actual: { hours: 1, minutes: 15 },
      recognized: { hours: 1, minutes: 15 },
    });
  });

  it.each([
    ['교육시작일: 2031-01-01', undefined, '20310210'],
    ['교육종료일: 2031-03-01', '20310201', undefined],
    ['시작일: 2031-01-01 종료일: 2031-03-01', undefined, undefined],
  ])('omits conflicting dates while preserving other fields for %s', (labels, begin, end) => {
    expect(parseTrainingCertificate([
      '교육기간: 2031-02-01 ~ 2031-02-10', labels, '교육내용: 모형 제작',
    ])).toMatchObject({ begin, end, content: '모형 제작' });
  });

  it.each([
    ['기간: 2031.2.1 ~ 2031.2.10', '시작일: 2031-02-01 종료일: 2031-02-10', '20310201', '20310210'],
    ['', '시작일: 2031-02-01', '20310201', undefined],
    ['', '시작일: 2031-02-10 종료일: 2031-02-01', undefined, undefined],
  ])('checks individual dates with or without a period: %s %s', (period, labels, begin, end) => {
    expect(parseTrainingCertificate([period, labels])).toMatchObject({ begin, end });
  });

  it.each([
    ['2031-02-02 ~ 2031-02-10', undefined, '20310210'],
    ['2031-02-01 ~ 2031-02-11', '20310201', undefined],
    ['2031-02-02 ~ 2031-02-11', undefined, undefined],
    ['2031-02-29 ~ 2031-03-01', '20310201', '20310210'],
  ])('checks separate dates against every valid period including %s', (second, begin, end) => {
    expect(parseTrainingCertificate([
      '교육기간: 2031-02-01 ~ 2031-02-10', `수강기간: ${second}`,
      '시작일: 2031-02-01 종료일: 2031-02-10', '교육내용: 모형 제작',
    ])).toMatchObject({ begin, end, content: '모형 제작' });
  });

  it('does not infer dates from conflicting periods alone', () => {
    expect(parseTrainingCertificate([
      '교육기간: 2031-02-01 ~ 2031-02-10', '수강기간: 2031-02-02 ~ 2031-02-10',
    ])).toMatchObject({ begin: undefined, end: undefined });
  });

  it('ignores invalid dates, conflicting durations and unspecified classifications', () => {
    const result = parseTrainingCertificate([
      '기간: 2031-02-29 ~ 2031-03-04',
      '인정시간: 1시간',
      '인정시간: 2시간',
      '실적시간: 1시간30분',
      '교육분류: 집합교육',
    ]);
    expect(result).toMatchObject({
      begin: undefined, end: undefined, recognized: undefined,
      actual: { hours: 1, minutes: 30 },
    });
    expect(result).not.toHaveProperty('classification');
  });
});
