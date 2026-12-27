import { translator } from './i18n';

const t = translator({
  'Sync, restore or import': [
    '동기화·백업 복원·다른 서비스에서 가져오기',
    '同步、恢复备份或从其他服务导入',
    '同步、還原備份或從其他服務匯入',
  ],
  'Demo, phone setup and privacy': [
    '데모·휴대전화 설정·개인정보 보호',
    '演示、手机设置和隐私',
    '示範、手機設定與隱私權',
  ],
  'The web app has its own library. Open the extension to see what you saved there.': [
    '웹 앱에는 별도의 목록이 있습니다. 확장 프로그램에서 저장한 항목은 확장 프로그램에서 확인하세요.',
    '网页版有独立的列表。在扩展程序中保存的内容，请打开扩展程序查看。',
    '網頁版有獨立的清單。請開啟擴充功能查看先前在那裡儲存的內容。',
  ],
  'The extension has its own library. Open the web app to see what you saved there.': [
    '확장 프로그램에는 별도의 목록이 있습니다. 웹 앱에서 저장한 항목은 웹 앱에서 확인하세요.',
    '扩展程序有独立的列表。在网页版保存的内容，请打开网页版查看。',
    '擴充功能有獨立的清單。請開啟網頁版查看先前在那裡儲存的內容。',
  ],
  'Sidebar and automatic saving': ['사이드바 및 자동 저장', '侧边栏和自动保存', '側邊欄與自動儲存'],
});

export const restoreLabel = () =>
  t('同期・バックアップの復元・他サービスからの移行', 'Sync, restore or import');
export const helpLabel = () => t('デモ・スマホの設定・プライバシー', 'Demo, phone setup and privacy');
export const sidebarSetupLabel = () => t('サイドバーと自動保存の設定', 'Sidebar and automatic saving');

export function separateLibraryHint(web: boolean) {
  return web
    ? t(
        'ここはWeb版の一覧です。拡張版で保存したものは拡張版で開けます。',
        'The web app has its own library. Open the extension to see what you saved there.',
      )
    : t(
        'ここは拡張版の一覧です。Web版で保存したものはWeb版で開けます。',
        'The extension has its own library. Open the web app to see what you saved there.',
      );
}
