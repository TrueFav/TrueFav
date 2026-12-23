import { hasCaptureAdapter } from '../integrations/available';
import { captureTerms, instanceExamples } from '../integrations/capture-descriptions';
import { isManualOnlyUrl } from '../lib/domain-tags';
import { captureOrigins, socialInfo, type CaptureService, type InstanceNetwork } from '../lib/social';
import { el } from './elements';

// 初回選択と設定画面は同じ順序と条件を使う。過去のカード用にだけ残るサイトは表示しない。
export function availableCaptureServices() {
  return (Object.keys(captureOrigins) as CaptureService[]).filter(
    (network) => hasCaptureAdapter(network) && !isManualOnlyUrl(captureOrigins[network]),
  );
}

export function supportsCustomServers(network: CaptureService): network is InstanceNetwork {
  return Object.hasOwn(instanceExamples, network);
}

export function siteLabel(network: CaptureService, origin: string, screen: 'start' | 'settings') {
  const { name } = socialInfo[network];
  if (!supportsCustomServers(network)) return name;
  const host = new URL(origin).hostname;
  return screen === 'start' ? host : name + ' · ' + host;
}

export function siteTerms(network: CaptureService, origin: string) {
  const terms = captureTerms(network, origin);
  if (!terms) return;

  const link = el('a', '', terms.label);
  link.href = terms.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const content = document.createDocumentFragment();
  content.append(link, terms.notice);
  return content;
}
