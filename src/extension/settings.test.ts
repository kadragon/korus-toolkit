// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  const page = new DOMParser().parseFromString(readFileSync('public/settings.html', 'utf8'), 'text/html');
  page.querySelectorAll('script').forEach(script => script.remove());
  document.body.innerHTML = page.body.innerHTML;
});

it('shows, saves and clears the stored phrase settings', async () => {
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

it('prevents saving stale fields while loading or clearing the phrase', async () => {
  const state = { prefillPhrase: 'stored phrase', prefillPlaceholder: '팀장님' };
  let load!: () => void;
  let cleared!: () => void;
  const set = vi.fn((items: Record<string, string>, callback: () => void) => {
    Object.assign(state, items);
    cleared = callback;
  });
  vi.stubGlobal('chrome', { storage: { local: {
    get: (keys: string | string[], callback: (items: Record<string, unknown>) => void) => {
      if (Array.isArray(keys)) load = () => callback({ ...state });
      else callback({});
    },
    set,
  } } });
  const save = document.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const clear = document.querySelector<HTMLButtonElement>('#clear-button')!;
  const phrase = document.querySelector<HTMLTextAreaElement>('#prefill-phrase')!;
  const placeholder = document.querySelector<HTMLInputElement>('#prefill-placeholder')!;
  await import('./settings');
  save.click();
  expect(set).not.toHaveBeenCalled();
  expect(phrase.disabled).toBe(true);
  expect(placeholder.disabled).toBe(true);
  load();
  await vi.waitFor(() => expect(phrase.value).toBe('stored phrase'));
  expect(placeholder.disabled).toBe(false);

  clear.click();
  save.click();
  expect(set).toHaveBeenCalledOnce();
  expect(phrase.disabled).toBe(true);
  expect(placeholder.disabled).toBe(true);
  cleared();
  await vi.waitFor(() => expect(phrase.disabled).toBe(false));
  expect(placeholder.disabled).toBe(false);
  expect(phrase.value).toBe('');
  expect(state).toEqual({ prefillPhrase: '', prefillPlaceholder: '' });
  expect(save.disabled).toBe(false);
});
