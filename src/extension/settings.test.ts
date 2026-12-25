// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';

it('shows, saves and clears the stored phrase settings', async () => {
  const page = new DOMParser().parseFromString(readFileSync('public/settings.html', 'utf8'), 'text/html');
  page.querySelectorAll('script').forEach(script => script.remove());
  document.body.innerHTML = page.body.innerHTML;
  const state: Record<string, unknown> = { prefillPhrase: 'stored phrase', prefillPlaceholder: '팀장님' };
  vi.stubGlobal('chrome', { storage: { local: {
    get: (_keys: string | string[], callback: (items: Record<string, unknown>) => void) => callback({ ...state }),
    set: (items: Record<string, string>, callback: () => void) => {
      Object.assign(state, items);
      callback();
    },
  } } });
  const phrase = document.querySelector<HTMLTextAreaElement>('#prefill-phrase')!;
  const placeholder = document.querySelector<HTMLInputElement>('#prefill-placeholder')!;
  const status = document.querySelector('#settings-status')!;

  await import('./settings');
  await vi.waitFor(() => expect(status.textContent).toBe('설정을 불러왔어요.'));
  expect([phrase.value, placeholder.value]).toEqual(['stored phrase', '팀장님']);

  phrase.value = 'edited phrase';
  placeholder.value = '연구사님';
  document.querySelector('#settings-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.waitFor(() => expect(status.textContent).toBe('설정을 저장했어요.'));
  expect(state).toEqual({ prefillPhrase: 'edited phrase', prefillPlaceholder: '연구사님' });

  document.querySelector<HTMLButtonElement>('#clear-button')!.click();
  await vi.waitFor(() => expect(status.textContent).toBe('설정을 초기화했어요.'));
  expect(state).toEqual({ prefillPhrase: '', prefillPlaceholder: '' });
  expect([phrase.value, placeholder.value]).toEqual(['', '']);
});
