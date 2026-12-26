import type { TranslationTable } from './table';

export const localMcpMessages: TranslationTable = {
  'Edit local sharing settings': ['PC 공유 설정 변경', '更改电脑共享设置', '變更電腦分享設定'],
  'Update this shared file': ['같은 파일에 공유 내용 업데이트', '更新此共享文件', '更新此分享檔案'],
  'Shared file settings updated.': [
    '공유 파일 설정을 업데이트했습니다.',
    '共享文件设置已更新。',
    '分享檔案設定已更新。',
  ],
  '“{0}” will be replaced with {1} matching cards. Clients using --follow will see the changes on their next read.':
    [
      '“{0}” 파일을 해당 카드 {1}개로 교체합니다. --follow를 사용하는 클라이언트에서는 다음에 읽을 때 변경 내용이 반영됩니다.',
      '将用 {1} 张匹配的卡片重写“{0}”。使用 --follow 的客户端下次读取时会看到更改。',
      '將以 {1} 張符合條件的卡片改寫「{0}」。使用 --follow 的用戶端下次讀取時會看到變更。',
    ],
  'The shared tag is fixed while writing on this PC is enabled. Allowing note replacement also requires sharing notes.':
    [
      '이 PC에서 쓰기를 허용하는 동안 공유 태그를 변경할 수 없습니다. 메모 바꾸기를 허용하려면 메모도 공유하세요.',
      '在这台电脑上启用写入时，无法更改共享标签。允许替换笔记还需要共享笔记。',
      '在這台電腦上啟用寫入時，無法變更共享標籤。允許取代筆記也需要共享筆記。',
    ],
  'Direct URLs for the first pixiv image are also enabled.': [
    'pixiv 첫 이미지의 직접 URL 공유도 켜져 있습니다.',
    '也已启用 pixiv 第一张图片的直链共享。',
    '也已啟用 pixiv 第一張圖片的直接網址分享。',
  ],
};
