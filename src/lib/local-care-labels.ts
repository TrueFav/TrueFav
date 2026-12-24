import { translator, uiText } from './i18n';

export const transferTitle = () => uiText('機種変更・別の端末への引き継ぎ', 'Move to another device');

const t = translator({
  'This card is being edited. Show it in the library to continue.': [
    '편집 중인 카드입니다. 목록에서 해당 카드를 표시한 후 계속하세요.',
    '此卡片正在编辑中。请在列表中显示该卡片以继续。',
    '這張卡片正在編輯中。請在清單中顯示該卡片以繼續。',
  ],
  'Offline copies are not transferred. Review them under Backups & data → Cards available offline. Free up storage only after removing copies you no longer need.':
    [
      '오프라인 사본은 이전되지 않습니다. 백업 및 데이터 → 오프라인에서 볼 수 있는 카드에서 확인하고 필요 없는 사본을 삭제한 후 공간을 확보하세요.',
      '离线副本不会迁移。请在备份与数据 → 可离线查看的卡片中检查，删除不再需要的副本后再释放空间。',
      '離線副本不會移轉。請在備份與資料 → 可離線查看的卡片中檢查，刪除不再需要的副本後再釋放空間。',
    ],
  'Drafts on this device': ['이 기기의 임시 저장 목록', '此设备上的草稿', '此裝置上的草稿'],
  'Cards available offline': ['오프라인에서 볼 수 있는 카드', '可离线查看的卡片', '可離線查看的卡片'],
  'Check data on this device': ['이 기기의 데이터 확인', '检查此设备上的数据', '檢查此裝置上的資料'],
  'Check again': ['다시 확인', '重新检查', '重新檢查'],
  'New note': ['새 메모', '新建笔记', '新增筆記'],
  'New link': ['새 링크', '新建链接', '新增連結'],
  'Expires {0}': ['보관 기한 {0}', '过期时间 {0}', '到期時間 {0}'],
  'Older draft · no expiry': ['이전 초안 · 기한 없음', '旧版草稿 · 无期限', '舊版草稿 · 無期限'],
  'Drafts · {0} of {1}': ['임시 저장 · {0}/{1}', '草稿 · {0}/{1}', '草稿 · {0}/{1}'],
  'Resume editing': ['편집 계속', '继续编辑', '繼續編輯'],
  'Original card unavailable. Check Trash too.': [
    '원본 카드를 열 수 없습니다. 휴지통도 확인하세요.',
    '原卡片不可用。请检查回收站。',
    '原始卡片無法開啟，請檢查垃圾桶。',
  ],
  'Discard draft': ['임시 저장 삭제', '丢弃草稿', '捨棄草稿'],
  'Discard the draft and its pending attachments? This cannot be undone.': [
    '임시 저장 내용과 편집 중인 첨부 파일을 삭제할까요? 되돌릴 수 없습니다.',
    '丢弃此草稿和编辑中的附件？此操作无法撤销。',
    '要捨棄此草稿及編輯中的附件嗎？此操作無法復原。',
  ],
  'Local copies · {0} · about {1} excluding Trash': [
    '기기 사본 {0}개 · 약 {1} (휴지통 제외)',
    '本地副本 {0} 份 · 约 {1}（不含回收站）',
    '本機副本 {0} 份 · 約 {1}（不含垃圾桶）',
  ],
  'Local copies': ['기기 사본', '本地副本', '本機副本'],
  All: ['전체', '全部', '全部'],
  'Article text': ['기사 본문', '文章正文', '文章內文'],
  Images: ['이미지', '图片', '圖片'],
  Notes: ['메모', '笔记', '筆記'],
  'Posts and summaries': ['게시물 및 요약', '帖子和摘要', '貼文和摘要'],
  'Show more': ['더 보기', '显示更多', '顯示更多'],
  'Filter offline content': ['오프라인 콘텐츠 필터', '筛选离线内容', '篩選離線內容'],
  'Find by title or tag': ['제목 또는 태그로 찾기', '按标题或标签查找', '依標題或標籤尋找'],
  'Matching cards · {0}': ['일치하는 카드 {0}개', '匹配的卡片 {0} 张', '符合的卡片 {0} 張'],
  'Remove local copy': ['기기 사본 삭제', '删除本地副本', '刪除本機副本'],
  'Remove matching local copies ({0})': [
    '필터에 맞는 기기 사본 삭제({0}개)',
    '删除匹配的本地副本（{0} 份）',
    '刪除符合的本機副本（{0} 份）',
  ],
  'Remove {0} local copies (text and images)? This cannot be undone. Cards, saved articles and attachments stay intact.':
    [
      '기기 사본 {0}개(본문 및 이미지)를 삭제할까요? 되돌릴 수 없습니다. 카드, 저장된 기사와 첨부 파일은 남습니다.',
      '删除 {0} 份本地副本（正文及图片）？无法撤销。卡片、已保存文章和附件会保留。',
      '要刪除 {0} 份本機副本（內文及圖片）嗎？無法復原。卡片、已儲存文章及附件都將保留。',
    ],
  'Unsent card changes · {0} · awaiting verification · {1}': [
    '미전송 카드 변경 {0}개 · 확인 대기 {1}개',
    '未发送的卡片更改 {0} 项 · 待核对 {1} 项',
    '未傳送的卡片變更 {0} 項 · 待核對 {1} 項',
  ],
  'Conflicts to review · {0}': ['확인할 충돌 {0}건', '待检查的冲突 {0} 项', '待檢查的衝突 {0} 項'],
  'Original files on this device · {0}': [
    '이 기기의 원본 파일 {0}개',
    '此设备上的原文件 {0} 个',
    '此裝置上的原始檔案 {0} 個',
  ],
  'Additional profiles with sync off · {0}. Check each profile separately.': [
    '동기화가 꺼진 추가 프로필 {0}개. 각 프로필도 확인하세요.',
    '未启用同步的其他个人资料 {0} 个。请分别检查。',
    '未開啟同步的其他個人檔案 {0} 個。請逐一檢查。',
  ],
  'Sync is off. Export a backup before changing devices.': [
    '동기화가 꺼져 있습니다. 기기 변경 전에 백업을 내보내세요.',
    '同步已关闭。换机前请导出备份。',
    '同步已關閉。換機前請匯出備份。',
  ],
  'Sync or connection check in progress. Check again when it finishes.': [
    '동기화 또는 연결 확인 중입니다. 완료 후 다시 확인하세요.',
    '正在同步或检查连接。完成后请重新检查。',
    '正在同步或檢查連線，請在完成後重新檢查。',
  ],
  'Review your sync status.': ['동기화 상태를 확인하세요.', '请检查同步状态。', '請檢查同步狀態。'],
  'Last confirmed backup export · {0}': [
    '마지막으로 확인된 백업 내보내기 · {0}',
    '上次确认导出的备份 · {0}',
    '上次確認匯出的備份 · {0}',
  ],
  'No backup export confirmed. Check your files.': [
    '백업 내보내기 완료 여부를 알 수 없습니다. 저장 위치를 확인하세요.',
    '尚未确认备份导出完成。请检查保存位置。',
    '尚未確認備份匯出完成。請檢查儲存位置。',
  ],
  'Export started · {0}. Check that the file was saved.': [
    '내보내기 시작 · {0}. 파일 저장을 확인하세요.',
    '已开始导出 · {0}。请确认文件已保存。',
    '已開始匯出 · {0}。請確認檔案已儲存。',
  ],
  'On-device automatic backup · {0}. Erasing the device also erases this copy.': [
    '기기 자동 백업 · {0}. 기기를 지우면 함께 삭제됩니다.',
    '设备内自动备份 · {0}。清除设备会一并删除。',
    '裝置內自動備份 · {0}。清除裝置會一併刪除。',
  ],
  'Drafts · {0} · local copies · {1} including Trash. Excluded from sync and backups.': [
    '임시 저장 {0}개 · 사본 {1}개(휴지통 포함). 동기화 및 백업에서 제외됩니다.',
    '草稿 {0} 份 · 本地副本 {1} 份（含回收站）。不参与同步和备份。',
    '草稿 {0} 份 · 本機副本 {1} 份（含垃圾桶）。不會同步或備份。',
  ],
  'Data unavailable. Reopen this screen to try again.': [
    '데이터를 확인하지 못했습니다. 화면을 다시 열어 주세요.',
    '无法检查数据。请重新打开此页面。',
    '無法檢查資料。請重新開啟此畫面。',
  ],
});

export const localLabel = {
  editing: () =>
    t(
      'このカードは編集中です。一覧に表示して続きを編集してください。',
      'This card is being edited. Show it in the library to continue.',
    ),
  stopCleanup: () =>
    t(
      'オフライン用の控えは引き継がれません。Web版の「バックアップとデータ管理」→「オフラインで読めるカード」で確認し、控えが不要になってから削除して、もう一度お試しください。',
      'Offline copies are not transferred. Review them under Backups & data → Cards available offline. Free up storage only after removing copies you no longer need.',
    ),
  drafts: () => t('下書き一覧', 'Drafts on this device'),
  offline: () => t('オフラインで読めるカード', 'Cards available offline'),
  check: () => t('この端末に残るデータを確認', 'Check data on this device'),
  reload: () => t('再確認', 'Check again'),
  newNote: () => t('新しいメモ', 'New note'),
  newLink: () => t('新しいリンク', 'New link'),
  expires: (v0: string | number) => t('保存期限　{0}', 'Expires {0}', v0),
  legacy: () => t('旧版の下書き・期限なし', 'Older draft · no expiry'),
  draftCount: (v0: string | number, v1: string | number) =>
    t('下書き　{0} / {1}件', 'Drafts · {0} of {1}', v0, v1),
  resume: () => t('編集を再開', 'Resume editing'),
  unavailable: () =>
    t('元のカードを開けません。ゴミ箱もご確認ください。', 'Original card unavailable. Check Trash too.'),
  discard: () => t('下書きを破棄', 'Discard draft'),
  discardConfirm: () =>
    t(
      'この下書きと編集中の添付を破棄しますか？ 元に戻せません。',
      'Discard the draft and its pending attachments? This cannot be undone.',
    ),
  copyCount: (v0: string | number, v1: string | number) =>
    t(
      'この端末の控え　{0}件・約{1}（ゴミ箱を除く）',
      'Local copies · {0} · about {1} excluding Trash',
      v0,
      v1,
    ),
  copies: () => t('端末の控え', 'Local copies'),
  all: () => t('すべて', 'All'),
  article: () => t('記事本文', 'Article text'),
  image: () => t('画像', 'Images'),
  note: () => t('メモ', 'Notes'),
  post: () => t('投稿・概要', 'Posts and summaries'),
  more: () => t('さらに表示', 'Show more'),
  filter: () => t('オフラインの種類', 'Filter offline content'),
  search: () => t('タイトルやタグで探す', 'Find by title or tag'),
  results: (v0: string | number) => t('該当するカード　{0}件', 'Matching cards · {0}', v0),
  remove: () => t('控えを削除', 'Remove local copy'),
  removeMany: (v0: string | number) =>
    t('条件に合う控えを削除（{0}件）', 'Remove matching local copies ({0})', v0),
  confirm: (v0: string | number) =>
    t(
      'この端末から{0}件の控え（本文と画像）を削除しますか？ 元に戻せません。カード、保存済み記事、添付画像は残ります。',
      'Remove {0} local copies (text and images)? This cannot be undone. Cards, saved articles and attachments stay intact.',
      v0,
    ),
  pending: (v0: string | number, v1: string | number) =>
    t(
      'カードの未送信の変更　{0}件・照合待ち　{1}件',
      'Unsent card changes · {0} · awaiting verification · {1}',
      v0,
      v1,
    ),
  conflicts: (v0: string | number) => t('要確認の競合　{0}件', 'Conflicts to review · {0}', v0),
  originals: (v0: string | number) =>
    t('この端末にあるファイル原本　{0}件', 'Original files on this device · {0}', v0),
  profiles: (v0: string | number) =>
    t(
      '同期がオフの追加プロファイル　{0}件。各プロファイルでも確認してください。',
      'Additional profiles with sync off · {0}. Check each profile separately.',
      v0,
    ),
  local: () =>
    t(
      '同期はオフです。機種変更前にバックアップを保存してください。',
      'Sync is off. Export a backup before changing devices.',
    ),
  wait: () =>
    t(
      '同期中または接続の確認待ちです。完了後に再確認してください。',
      'Sync or connection check in progress. Check again when it finishes.',
    ),
  problem: () => t('同期の状態を確認してください。', 'Review your sync status.'),
  backed: (v0: string | number) =>
    t('バックアップの書き出しを確認　{0}', 'Last confirmed backup export · {0}', v0),
  noFile: () =>
    t(
      'バックアップの書き出し完了は未確認です。保存先をご確認ください。',
      'No backup export confirmed. Check your files.',
    ),
  download: (v0: string | number) =>
    t(
      '書き出しを開始　{0}。保存先で完了をご確認ください。',
      'Export started · {0}. Check that the file was saved.',
      v0,
    ),
  auto: (v0: string | number) =>
    t(
      '端末内の自動バックアップ　{0}。端末と一緒に消えます。',
      'On-device automatic backup · {0}. Erasing the device also erases this copy.',
      v0,
    ),
  unshared: (v0: string | number, v1: string | number) =>
    t(
      '下書き　{0}件・控え　{1}件（ゴミ箱を含む）。同期やバックアップには含まれません。',
      'Drafts · {0} · local copies · {1} including Trash. Excluded from sync and backups.',
      v0,
      v1,
    ),
  error: () =>
    t(
      'データを確認できません。開き直して再確認してください。',
      'Data unavailable. Reopen this screen to try again.',
    ),
};
