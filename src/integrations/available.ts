import type { CaptureService } from '../lib/social';
import { captureAdapters, postAdapters } from './capture';

// ページの操作検出に使える連携だけを返す。古いカード用の識別子はここから独立している。
export function hasCaptureAdapter(service: CaptureService): boolean {
  return service === 'x' ? !!postAdapters.x : !!captureAdapters[service];
}
