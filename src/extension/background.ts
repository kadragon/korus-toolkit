import { trainingMenu } from './korus-menus';
import { createToolbarMenuStore, type ExtensionApi } from './settings-store';

interface BackgroundApi extends ExtensionApi {
  action: { onClicked: { addListener(listener: () => void): void } };
  tabs: { create(options: { url: string }): Promise<unknown> };
}

const api = (globalThis as typeof globalThis & { chrome: BackgroundApi }).chrome;
const toolbarMenuStore = createToolbarMenuStore(api);

api.action.onClicked.addListener(() => {
  void toolbarMenuStore.load()
    .catch(() => trainingMenu)
    .then(menu => api.tabs.create({ url: menu.url }))
    .catch(() => console.error('Could not open the KORUS toolbar menu.'));
});
