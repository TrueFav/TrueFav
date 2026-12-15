import { createLinkChecks } from '../../ui/link-checks';
import type { FeatureList } from './library';

// 一覧画面に同梱する機能を表示順に並べる。追加方法と動くひな形は docs/features.md を参照。
export const libraryFeatures: FeatureList = {
  link: createLinkChecks,
};
