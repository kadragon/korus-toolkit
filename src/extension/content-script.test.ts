import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { startContentScript } from './content-script';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('content script', () => {
  it('exposes a safe no-op entry point', () => {
    expect(() => startContentScript()).not.toThrow();
  });

  it.each([
    { url: 'https://knue.korus.ac.kr/bms/wcm/bizAnswerView.do', prefilled: true },
    { url: 'https://knue.korus.ac.kr/bms/wcm/recvList.do', prefilled: false },
    { url: 'https://example.test/bms/wcm/bizAnswerView.do', prefilled: false },
  ])('prefills only a composer page: $url', async ({ url, prefilled }) => {
    const { window } = new JSDOM(
      '<title>메일쓰기</title><div class="note-editable" contenteditable="true">Quoted</div>', { url },
    );
    const body = window.document.querySelector('div')!;
    body.getClientRects = () => [new window.DOMRect(0, 0, 100, 20)] as unknown as DOMRectList;
    const get = vi.fn((_keys: string[], callback: (items: Record<string, unknown>) => void) =>
      callback({ prefillPhrase: 'Hello. ' }));
    const observe = vi.spyOn(window.MutationObserver.prototype, 'observe');
    vi.stubGlobal('window', window);
    vi.stubGlobal('document', window.document);
    vi.stubGlobal('MutationObserver', window.MutationObserver);
    vi.stubGlobal('chrome', { storage: { local: { get } } });

    startContentScript();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(body.textContent).toBe(prefilled ? 'Hello. Quoted' : 'Quoted');
    expect(get).toHaveBeenCalledTimes(prefilled ? 1 : 0);
    expect(observe).toHaveBeenCalledTimes(prefilled ? 1 : 0);
    window.close();
  });
});
