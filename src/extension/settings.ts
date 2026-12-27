import { korusMenus, trainingMenu } from './korus-menus';
import { SettingsController, type SettingsView } from './settings-controller';
import { createPhraseStore, createToolbarMenuStore } from './settings-store';

function requiredElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Settings page is missing ${selector}.`);
  }

  return element;
}

const form = requiredElement<HTMLFormElement>('#settings-form');
const phraseInput = requiredElement<HTMLTextAreaElement>('#prefill-phrase');
const placeholderInput = requiredElement<HTMLInputElement>('#prefill-placeholder');
const clearButton = requiredElement<HTMLButtonElement>('#clear-button');
const status = requiredElement<HTMLElement>('#settings-status');

const view: SettingsView = {
  getSettings: () => ({ phrase: phraseInput.value, placeholder: placeholderInput.value }),
  setSettings: ({ phrase, placeholder }) => {
    phraseInput.value = phrase;
    placeholderInput.value = placeholder;
  },
  setStatus: (message) => {
    status.textContent = message;
  },
};

try {
  const controller = new SettingsController(createPhraseStore(), view);

  const saveButton = requiredElement<HTMLButtonElement>('#settings-form button[type="submit"]');
  const controls = [phraseInput, placeholderInput, saveButton, clearButton];
  const updateForm = async (action: () => Promise<void>) => {
    for (const control of controls) control.disabled = true;
    try {
      await action();
    } finally {
      for (const control of controls) control.disabled = false;
    }
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void updateForm(() => controller.save());
  });

  clearButton.addEventListener('click', () => {
    void updateForm(() => controller.clear());
  });

  void updateForm(() => controller.load());
} catch {
  view.setStatus('확장 프로그램 저장소를 사용할 수 없습니다.');
}

const menuInput = requiredElement<HTMLSelectElement>('#toolbar-menu');
const menuStatus = requiredElement<HTMLElement>('#toolbar-menu-status');
for (const menu of korusMenus) {
  menuInput.add(new Option(menu.label, menu.id));
}

async function setupToolbarMenu(): Promise<void> {
  let savedMenuId: string = trainingMenu.id;
  try {
    const store = createToolbarMenuStore();
    savedMenuId = (await store.load()).id;
    menuInput.value = savedMenuId;
    menuInput.disabled = false;
    menuInput.addEventListener('change', async () => {
      menuInput.disabled = true;
      try {
        await store.save(menuInput.value);
        savedMenuId = menuInput.value;
        menuStatus.textContent = '바로가기 메뉴를 저장했어요.';
      } catch {
        menuInput.value = savedMenuId;
        menuStatus.textContent = '바로가기 메뉴를 저장하지 못했어요. 다시 시도해 주세요.';
      } finally {
        menuInput.disabled = false;
      }
    });
  } catch {
    menuStatus.textContent = '바로가기 메뉴를 불러오지 못했어요. 설정 페이지를 다시 열어 주세요.';
  }
}

void setupToolbarMenu();
