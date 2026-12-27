import { webext } from './extension';
import { DEFAULT_SETTINGS, type Settings } from './types';
import { actionSettingsKey, captureActions, type CaptureService, type SocialAction } from './social';
import { getMeta, notify, setMeta } from './repository-state';

// 一時的にサイトの連携を切っても設定は端末に残す。カードと一緒に同期しない。
export async function getCaptureActions(service: CaptureService, origin: string) {
  return captureActions(service, await getMeta(actionSettingsKey(origin)));
}

export async function setCaptureActions(service: CaptureService, origin: string, actions: SocialAction[]) {
  const key = actionSettingsKey(origin);
  const enabled = captureActions(service, actions);
  await setMeta(key, enabled);

  if (typeof webext() !== 'undefined' && webext().storage?.local)
    await webext().storage.local.set({ [key]: enabled });
  return enabled;
}

// 画面とコンテンツスクリプトには対応済みの設定項目だけを渡す。
function applySettings(settings: Settings, partial: Partial<Settings>): Settings {
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[])
    if (typeof partial[k] === 'boolean') settings[k] = partial[k];
  return settings;
}

export async function getSettings(): Promise<Settings> {
  return applySettings({ ...DEFAULT_SETTINGS }, (await getMeta<Partial<Settings>>('settings')) ?? {});
}

export async function updateSettings(partial: Partial<Settings>): Promise<Settings> {
  const settings = applySettings(await getSettings(), partial);
  await setMeta('settings', settings);

  // サイト上で動く拡張機能からも設定が読めるようにする。
  if (typeof webext() !== 'undefined' && webext().storage?.local)
    await webext().storage.local.set({ 'truefav-settings': settings });

  notify();
  return settings;
}
