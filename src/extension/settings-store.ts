import { resolveKorusMenu } from './korus-menus';

export const PREFILL_PHRASE_KEY = 'prefillPhrase';
export const PREFILL_PLACEHOLDER_KEY = 'prefillPlaceholder';
const toolbarMenuKey = 'toolbarMenuId';

export interface PhraseSettings {
  phrase: string;
  placeholder: string;
}

export interface PhraseStore {
  load(): Promise<PhraseSettings>;
  save(settings: PhraseSettings): Promise<void>;
}

export interface ExtensionStorageArea {
  get(keys: string | string[], callback: (items: Record<string, unknown>) => void): void;
  set(items: Record<string, string>, callback: () => void): void;
}

export interface ExtensionApi {
  storage: {
    local: ExtensionStorageArea;
  };
  runtime?: {
    lastError?: unknown;
  };
}

export function getExtensionApi(): ExtensionApi {
  const api = (globalThis as typeof globalThis & { chrome?: ExtensionApi }).chrome;
  if (!api?.storage?.local) {
    throw new Error('Extension storage is unavailable.');
  }

  return api;
}

// Extension storage reports a failure through runtime.lastError inside its callback. Reject with
// the caller's message so the browser's detail never reaches a view or a log.
function readItems(api: ExtensionApi, keys: string | string[], failure: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    api.storage.local.get(keys, (items) => {
      if (api.runtime?.lastError) reject(new Error(failure));
      else resolve(items);
    });
  });
}

function writeItems(api: ExtensionApi, items: Record<string, string>, failure: string): Promise<void> {
  return new Promise((resolve, reject) => {
    api.storage.local.set(items, () => {
      if (api.runtime?.lastError) reject(new Error(failure));
      else resolve();
    });
  });
}

export function createPhraseStore(api: ExtensionApi = getExtensionApi()): PhraseStore {
  return {
    load: async () => {
      const items = await readItems(
        api, [PREFILL_PHRASE_KEY, PREFILL_PLACEHOLDER_KEY], 'Could not load the prefill phrase.',
      );
      const phrase = items[PREFILL_PHRASE_KEY];
      const placeholder = items[PREFILL_PLACEHOLDER_KEY];
      return {
        phrase: typeof phrase === 'string' ? phrase : '',
        placeholder: typeof placeholder === 'string' ? placeholder : '',
      };
    },
    save: (settings) => writeItems(api, {
      [PREFILL_PHRASE_KEY]: settings.phrase,
      [PREFILL_PLACEHOLDER_KEY]: settings.placeholder,
    }, 'Could not save the prefill phrase.'),
  };
}

export function isPhraseEnabled(phrase: string): boolean {
  return phrase.length > 0;
}

export function createToolbarMenuStore(api: ExtensionApi = getExtensionApi()) {
  return {
    load: async () => {
      const items = await readItems(api, toolbarMenuKey, 'Could not load the toolbar menu.');
      return resolveKorusMenu(items[toolbarMenuKey]);
    },
    save: (id: string) =>
      writeItems(api, { [toolbarMenuKey]: resolveKorusMenu(id).id }, 'Could not save the toolbar menu.'),
  };
}
