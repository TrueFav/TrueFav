import { translator } from './i18n';

export const selectionLinkText = translator({
  'Copy links': ['링크 복사', '复制链接', '複製連結'],
  'Copy or share links': ['링크 복사 또는 공유', '复制或分享链接', '複製或分享連結'],
  '{0} links from {1} selected cards': [
    '선택한 카드 {1}개 중 링크 {0}개',
    '已选 {1} 张卡片，含 {0} 个链接',
    '已選 {1} 張卡片，含 {0} 個連結',
  ],
  'File links and notes other than single URLs are excluded.': [
    '파일 링크와 URL 하나만 있는 메모 이외의 메모는 제외됩니다.',
    '不包括文件链接和内容不是单个网址的笔记。',
    '不包含檔案連結和內容不是單一網址的筆記。',
  ],
  'Link format': ['링크 형식', '链接格式', '連結格式'],
  'URLs only': ['URL만', '仅网址', '僅網址'],
  'Titles and URLs': ['제목과 URL', '标题和网址', '標題和網址'],
  'Markdown links': ['Markdown 링크', 'Markdown 链接', 'Markdown 連結'],
  'Preview links': ['링크 미리보기', '预览链接', '預覽連結'],
  Copy: ['복사', '复制', '複製'],
  'Choose app': ['공유할 앱 선택', '选择分享应用', '選擇分享 App'],
  'Copied {0} links': ['링크 {0}개를 복사했습니다', '已复制 {0} 个链接', '已複製 {0} 個連結'],
  'Copy the selected text manually.': [
    '선택된 텍스트를 직접 복사하세요.',
    '请手动复制选中的文字。',
    '請手動複製選取的文字。',
  ],
  'Could not open the share menu. You can still copy the links.': [
    '공유 메뉴를 열 수 없습니다. 링크는 복사할 수 있습니다.',
    '无法打开分享菜单，仍可复制链接。',
    '無法開啟分享選單，仍可複製連結。',
  ],
  'Too much text to share. Copy the links or select fewer cards.': [
    '공유할 텍스트가 너무 깁니다. 링크를 복사하거나 카드를 더 적게 선택하세요.',
    '分享内容过长，请复制链接或减少所选卡片。',
    '分享內容過長，請複製連結或減少所選卡片。',
  ],
});
