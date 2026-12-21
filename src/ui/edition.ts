import { version } from '../../package.json';
import { editionName, identifyEdition } from '../lib/edition';
import { webext } from '../lib/extension';
import { isDemo, web } from './library-state';

// 表示するのは開いている画面の版。別のタブの更新やストアの配信状況には左右されない。
export const edition = identifyEdition(isDemo, web, webext()?.runtime?.id);
export const editionLabel = () => editionName(edition) + ' · ' + version;
