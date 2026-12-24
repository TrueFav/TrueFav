import { createLinkChecks } from '../../ui/link-checks';
import type { FeatureList } from './library';

// 両方の一覧に載せる機能はここへ。ブラウザ固有の実装は index.ts に置き、
// 読み込むだけでブラウザ権限や外部への通信を必要とする部品をモバイルに含めない。
export const sharedFeatures: FeatureList = { link: { requires: ['linkChecks'], create: createLinkChecks } };
