import { libraryReviewMessages } from './messages/library-review';
import { changeNoticeMessages } from './messages/change-notices';
import { libraryCareMessages } from './messages/library-care';
import { integrationTranslations } from '../integrations/translations';
import type { TranslationTable } from './messages/table';
import { assistanceTranslations } from './assistance-translations';
import { autoSecurityTranslations } from './auto-security-translations';
import { backupTranslations } from './backup-translations';
import { batchTagTranslations } from './batch-tag-translations';
import { launcherTranslations } from './launcher-translations';
import { libraryShortcutTranslations } from './library-shortcut-translations';
import { aiPairingMessages } from './messages/ai-pairing';
import { aiGrantsMessages } from './messages/ai-grants';
import { aiAutoMessages } from './messages/ai-auto';
import { aiIndexMessages } from './messages/ai-index';
import { aiSetupMessages } from './messages/ai-setup';
import { localMcpMessages } from './messages/local-mcp';
import { aiSharingMessages } from './messages/ai-sharing';
import { backupMessages } from './messages/backup';
import { cardsMessages } from './messages/cards';
import { commonMessages } from './messages/common';
import { editingMessages } from './messages/editing';
import { filesMessages } from './messages/files';
import { libraryMessages } from './messages/library';
import { settingsMessages } from './messages/settings';
import { syncMessages } from './messages/sync';
import { migrationMessages } from './messages/migration-review';
import { offlineViewerTranslations } from './offline-viewer-translations';
import { passwordTranslations } from './password-translations';
import { profileNoticeTranslations } from './profile-notice-translations';
import { profileHealthTranslations } from './profile-health-translations';
import { profileTransferTranslations } from './profile-transfer-translations';
import { markdownNavigationTranslations } from './markdown-navigation-translations';
import { workspaceTranslations } from './workspace-translations';
import { profileTranslations } from './profile-translations';
import { protectionTranslations } from './protection-translations';
import { quickSearchTranslations } from './quick-search-translations';
import { releaseTranslations } from './release-translations';
import { newTabTranslations } from './new-tab-translations';
import { sidePanelTranslations } from './side-panel-translations';
import { sidebarSearchTranslations } from './sidebar-search-translations';
import { storageSizeTranslations } from './storage-size-translations';
import { syncWatchTranslations } from './sync-watch-translations';
import { welcomeTranslations } from './welcome-translations';
import { webNoticeMessages } from './messages/web-notices';

// 利用者が保存したタイトル・メモ・タグは翻訳しない。辞書間の重複はテストで検出する。
export const translationTables = {
  libraryReviewMessages,
  changeNoticeMessages,
  libraryCareMessages,
  assistanceTranslations,
  autoSecurityTranslations,
  backupTranslations,
  batchTagTranslations,
  launcherTranslations,
  libraryShortcutTranslations,
  aiPairingMessages,
  aiAutoMessages,
  aiGrantsMessages,
  aiIndexMessages,
  aiSetupMessages,
  aiSharingMessages,
  localMcpMessages,
  backupMessages,
  cardsMessages,
  commonMessages,
  editingMessages,
  filesMessages,
  libraryMessages,
  settingsMessages,
  syncMessages,
  migrationMessages,
  offlineViewerTranslations,
  passwordTranslations,
  profileNoticeTranslations,
  profileHealthTranslations,
  profileTransferTranslations,
  markdownNavigationTranslations,
  workspaceTranslations,
  profileTranslations,
  protectionTranslations,
  quickSearchTranslations,
  releaseTranslations,
  newTabTranslations,
  sidePanelTranslations,
  sidebarSearchTranslations,
  storageSizeTranslations,
  syncWatchTranslations,
  welcomeTranslations,
  webNoticeMessages,
  ...integrationTranslations,
} satisfies Record<string, TranslationTable>;

export const translations: TranslationTable = Object.assign({}, ...Object.values(translationTables));
