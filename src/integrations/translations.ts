import type { TranslationTable } from '../lib/messages/table';
import { migrationTranslations } from '../lib/migration-translations';
import { phixivTranslations } from '../lib/phixiv-translations';
import { socialDiagnosticsTranslations } from '../lib/social-diagnostics-translations';
import { socialStartTranslations } from '../lib/social-start-translations';
import { socialMessages } from './capture-translations';
import { cloudMessages } from './cloud/translations';
import { instagramMessages } from './instagram/translations';
import { importMessages } from './migrations/messages';
import { playerMessages } from './presentation/translations';
import { pixivMessages } from './pixiv/translations';

// プラグインの辞書だけを登録する。設定や画面の初期化はここから呼ばない。
export const integrationTranslations = {
  migrationTranslations,
  phixivTranslations,
  socialDiagnosticsTranslations,
  socialStartTranslations,
  socialMessages,
  cloudMessages,
  instagramMessages,
  importMessages,
  pixivMessages,
  playerMessages,
} satisfies Record<string, TranslationTable>;
