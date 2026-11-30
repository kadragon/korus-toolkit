import { afterEach, expect, it, vi } from 'vitest';
import { trainingMenu } from './korus-menus';
import { createToolbarMenuStore, type ExtensionApi } from './settings-store';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it.each([undefined, 'https://example.test/', trainingMenu.id])(
  'opens the training menu from a toolbar click with stored ID %s',
  async (storedId) => {
    const create = vi.fn(async () => undefined);
    const state: Record<string, unknown> = { toolbarMenuId: storedId, prefillPhrase: 'existing phrase' };
    let click: (() => void) | undefined;
    const api = {
      action: { onClicked: { addListener: (listener: () => void) => { click = listener; } } },
      tabs: { create },
      storage: { local: {
        get: (key: string, callback: (items: Record<string, unknown>) => void) => callback({ [key]: state[key] }),
        set: (items: Record<string, string>, callback: () => void) => {
          Object.assign(state, items);
          callback();
        },
      } },
    } satisfies ExtensionApi & { action: unknown; tabs: unknown };
    vi.stubGlobal('chrome', api);
    await import('./background');
    expect(create).not.toHaveBeenCalled();
    expect(click).toBeTypeOf('function');
    click!();
    await vi.waitFor(() => {
      expect(create).toHaveBeenCalledExactlyOnceWith({
        url: 'https://knue.korus.ac.kr/poc/mi/IndxCtr/indx.do#cmd=menu&mId=HRPFA1500101',
      });
    });
    await createToolbarMenuStore(api).save(trainingMenu.id);
    expect(state).toEqual({ toolbarMenuId: trainingMenu.id, prefillPhrase: 'existing phrase' });
  },
);
