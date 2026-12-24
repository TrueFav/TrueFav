import type { TranslationTable } from './table';

export const migrationMessages: TranslationTable = {
  'The compared copies changed. Select Sync now to check again.': [
    '비교한 내용이 변경되었습니다. 지금 동기화를 눌러 다시 확인하세요.',
    '比较的内容已更改。请选择“立即同步”重新检查。',
    '比較的內容已變更。請選擇「立即同步」重新檢查。',
  ],
  'Permanent deletion record': ['영구 삭제 기록', '永久删除记录', '永久刪除記錄'],
  'Card in the trash': ['휴지통에 있는 카드', '回收站中的卡片', '垃圾桶中的卡片'],
  'All card fields': ['카드의 모든 항목', '卡片的所有字段', '卡片的所有欄位'],
  'Compare cloud copies ({0})': [
    '클라우드 버전 비교({0}개)',
    '比较云端版本（{0} 项）',
    '比較雲端版本（{0} 項）',
  ],
  'The newer format may contain an older edit. Choose one copy per card. Unsynced local edits are checked afterwards.':
    [
      '새 형식에 이전 편집 내용이 있을 수 있습니다. 카드별로 남길 내용을 선택하세요. 전송하지 않은 기기 변경 사항은 그 후에 확인합니다.',
      '新格式也可能包含较早的内容。请为每张卡片选择要保留的版本，之后再核对设备上未同步的修改。',
      '新格式也可能包含較早的內容。請為每張卡片選擇要保留的版本，之後再核對裝置上未同步的修改。',
    ],
  'Previous comparison': ['이전 비교', '上一项比较', '上一項比較'],
  'Next comparison': ['다음 비교', '下一项比较', '下一項比較'],
  'Selected {0} of {1}': ['{1}개 중 {0}개 선택', '已选 {0} 项，共 {1} 项', '已選 {0} 項，共 {1} 項'],
  'Unselected copies will be removed from cloud storage. I checked deletions, restorations and tag-based AI sharing.':
    [
      '선택하지 않은 버전은 클라우드에서 삭제됩니다. 삭제, 복원 및 태그에 따른 AI 공유에 미치는 영향을 확인했습니다.',
      '未选的版本将从云端移除。我已确认删除、恢复和按标签与 AI 共享的影响。',
      '未選的版本將從雲端移除。我已確認刪除、復原及依標籤與 AI 分享的影響。',
    ],
  'Resume sync with selected copies': [
    '선택한 버전으로 동기화 재개',
    '使用所选版本继续同步',
    '使用所選版本繼續同步',
  ],
  'Copy to keep ({0} of {1})': ['남길 버전({0}/{1})', '要保留的版本（{0}/{1}）', '要保留的版本（{0}/{1}）'],
  'Old individual file': ['이전 개별 파일', '旧格式的单独文件', '舊格式的個別檔案'],
  'New grouped file': ['새로 묶은 파일', '新格式的合并文件', '新格式的合併檔案'],
  'This device has another copy': [
    '이 기기에도 다른 버전이 있습니다',
    '此设备上还有其他版本',
    '此裝置上還有其他版本',
  ],
  'Last sync details': ['지난 동기화 세부 정보', '上次同步详情', '上次同步詳細資訊'],
  'Last completed sync took {0} seconds': [
    '지난 동기화 완료까지 {0}초',
    '上次完成同步用时 {0} 秒',
    '上次完成同步耗時 {0} 秒',
  ],
  'Cards sent {0} · received {1} · skipped (unchanged) {2}': [
    '카드 변경 사항 전송 {0}개 · 수신 {1}개 · 변경 없이 건너뜀 {2}개',
    '发送 {0} 张 · 接收 {1} 张 · 无变化跳过 {2} 张',
    '傳送 {0} 張 · 接收 {1} 張 · 無變更略過 {2} 張',
  ],
  'Retries count once per card. Counts exclude file transfers and article bodies.': [
    '재시도는 카드당 한 번만 셉니다. 파일 전송 횟수와 기사 본문은 제외됩니다.',
    '同一卡片重试只计一次。不包括文件传输次数和文章正文。',
    '同一卡片重試只計一次。不包含檔案傳輸次數與文章內文。',
  ],
  'Last failure in this tab ({0}) {1}': [
    '이 탭의 최근 실패 시각과 원인 ({0}) {1}',
    '此标签页上次失败时间和原因（{0}）{1}',
    '此分頁上次失敗時間與原因（{0}）{1}',
  ],
};
