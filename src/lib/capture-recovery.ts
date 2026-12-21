import { recoveryUrl } from './capture-recovery-url';
import { webext } from './extension';
import { uiText } from './i18n';
import { getCaptureActions, getSettings } from './repository';
import type { CaptureService } from './social';
import type { ExtensionRequest } from './types';
import { UserError } from './user-error';

// handleRequest が有効な連携先からの送信と確認した後、復旧時点の操作設定も照合する。
export async function validateCaptureRecovery(
  message: Extract<ExtensionRequest, { type: 'RECOVER_CAPTURE' }>,
  sender: chrome.runtime.MessageSender,
  { origin, service }: { origin: string; service: CaptureService },
): Promise<string | undefined> {
  const { tab, url: page } = sender;
  if (
    sender.id !== webext().runtime.id ||
    !page ||
    new URL(page).origin !== origin ||
    (sender.origin !== undefined && sender.origin !== origin) ||
    sender.frameId !== 0 ||
    !tab?.active ||
    tab.incognito ||
    tab.id == null ||
    (tab.url !== undefined && tab.url !== page) ||
    (sender.documentLifecycle !== undefined && sender.documentLifecycle !== 'active') ||
    (message.url !== undefined &&
      (typeof message.url !== 'string' || recoveryUrl(service, origin, message.url) !== message.url))
  )
    throw new UserError(
      uiText('保存元または連携の設定を確認してください。', 'Check the source and integration settings.'),
    );
  if (
    (service === 'x' && !(await getSettings()).captureEnabled) ||
    !(await getCaptureActions(service, origin)).includes(message.action)
  )
    throw new UserError(uiText('この操作の連携はオフです。', 'This action is disabled.'));
  return message.url;
}
