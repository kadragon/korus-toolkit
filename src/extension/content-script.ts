import { isComposerPage, observeComposer } from './korus-new-composer';
import { createPhraseStore, type PhraseStore } from './settings-store';

export function startContentScript(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  if (!isComposerPage(window.location) || !document.body) {
    return;
  }

  let store: PhraseStore;
  try {
    store = createPhraseStore();
  } catch {
    return;
  }

  observeComposer(store, document, window.location);
}

startContentScript();
