import { updateSettings } from '../lib/client';
import { uiText } from '../lib/i18n';
import type { Settings } from '../lib/types';
import { action, toast } from './dialogs';
import { el } from './elements';
import { isDemo, library } from './library-state';

export function switchRow(
  label: string,
  description: string,
  key: keyof Settings,
  syncPair?: (saving: boolean) => void,
): HTMLElement {
  const row = el('label', 'setting-row');
  row.dataset.setting = key;
  const wording = el('span');
  wording.append(el('strong', '', label), el('small', '', description));

  const input = el('input', 'switch');
  input.type = 'checkbox';
  input.checked = library.settings[key];

  input.addEventListener(
    'change',
    () =>
      void action(async () => {
        input.disabled = true;
        syncPair?.(true);
        try {
          const changes: Partial<Settings> = { [key]: input.checked };
          // 即時保存へ切り替える操作でだけ編集欄もオフにし、両方を一度に通知する。
          if (key === 'confirmBeforeSave' && !input.checked) changes.tagPromptEnabled = false;
          if (isDemo) library.settings = { ...library.settings, ...changes };
          else library.settings = await updateSettings(changes);
          toast(
            isDemo
              ? uiText('デモの設定を変更しました', 'Demo settings changed')
              : uiText('設定を保存しました', 'Settings saved'),
          );
        } catch (error) {
          input.checked = library.settings[key];
          throw error;
        } finally {
          input.disabled = false;
          syncPair?.(false);
        }
      }),
  );

  row.append(wording, input);
  return row;
}
