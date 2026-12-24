export const profileTransferTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'Note history stays in the source library on this device until you permanently delete the original card. It is not transferred.':
    [
      '메모 변경 기록은 전송되지 않습니다. 원본 카드를 영구 삭제할 때까지 이 기기의 원래 목록에 남습니다.',
      '笔记历史不会转移。永久删除原卡片之前，历史记录会保留在此设备的原资料库中。',
      '筆記歷程不會轉移。在永久刪除原卡片前，歷程會保留在此裝置的原資料庫中。',
    ],
  'Settings changed. Choose the destination again.': [
    '설정이 변경되었습니다. 대상을 다시 선택하세요.',
    '设置已更改。请重新选择目标。',
    '設定已變更。請重新選擇目的地。',
  ],
  'Open the destination on this device and finish its first sync before transferring.': [
    '이 기기에서 대상 프로필을 열어 첫 동기화를 완료한 후 전송하세요.',
    '请先在此设备上打开目标配置文件并完成首次同步。',
    '請先在此裝置開啟目的地設定檔並完成首次同步。',
  ],
  'Move cards': ['카드 이동', '移动卡片', '移動卡片'],
  'Copy or move': ['복사 또는 이동', '复制或移动', '複製或移動'],
  'Review selected cards': ['선택한 카드 확인', '查看所选卡片', '檢視所選卡片'],
  'Resolve note conflicts before moving cards.': [
    '카드를 이동하기 전에 메모 충돌을 해결하세요.',
    '请先解决笔记冲突，再移动卡片。',
    '請先解決筆記衝突，再移動卡片。',
  ],
  'Cards moved · {0}': ['카드 {0}개 이동됨', '已移动 {0} 张卡片', '已移動 {0} 張卡片'],
  'Cards copied · {0}': ['카드 {0}개 복사됨', '已复制 {0} 张卡片', '已複製 {0} 張卡片'],
  'Cards changed during the transfer were copied and kept in the source ({0}).': [
    '전송 중 변경된 카드 {0}개는 복사만 하고 원본도 남겨 두었습니다.',
    '传输过程中发生更改的 {0} 张卡片仅复制，原卡片已保留。',
    '傳輸期間變更的 {0} 張卡片只會複製，原卡片已保留。',
  ],
  'Existing cards or deletion records at the destination were skipped ({0}). The originals were kept.': [
    '대상에 이미 카드나 삭제 기록이 있는 {0}개는 건너뛰고 원본을 유지했습니다.',
    '已跳过目标中存在卡片或删除记录的 {0} 项。原卡片已保留。',
    '已略過目的地已有卡片或刪除紀錄的 {0} 項。原卡片已保留。',
  ],
  'Skipped cards with drafts, local files, changes or incomplete data ({0}).': [
    '초안 또는 기기 파일이 있거나, 변경되었거나, 데이터가 불완전한 카드 {0}개는 전송하지 않았습니다.',
    '已跳过有草稿、含本地文件、已更改或数据不完整的 {0} 张卡片。',
    '已略過有草稿、含本機檔案、已變更或資料不完整的 {0} 張卡片。',
  ],
  'Verified on this device. If you use sync, open the destination and check that sync finishes.': [
    '이 기기에서 저장을 확인했습니다. 동기화를 사용하는 경우 대상 프로필을 열고 동기화 완료를 확인하세요.',
    '已在此设备上验证保存结果。如使用同步，请打开目标配置文件并确认同步完成。',
    '已在此裝置上確認儲存結果。如使用同步，請開啟目的地設定檔並確認同步完成。',
  ],
  'Finish editing the selected cards first.': [
    '먼저 선택한 카드 편집을 마치세요.',
    '请先完成所选卡片的编辑。',
    '請先完成所選卡片的編輯。',
  ],
  'Transfer to another profile': ['다른 프로필로 전송', '传输到其他配置文件', '傳輸到其他設定檔'],
  'From “{0}” · {1} selected': [
    '“{0}”에서 {1}개 선택',
    '来自“{0}” · 已选择 {1} 项',
    '來自「{0}」 · 已選取 {1} 項',
  ],
  'Create a destination profile first.': [
    '먼저 대상 프로필을 만드세요.',
    '请先创建目标配置文件。',
    '請先建立目的地設定檔。',
  ],
  'Select a destination': ['대상 선택', '选择目标', '選擇目的地'],
  'Transfer to': ['전송 대상', '传输目标', '傳輸目的地'],
  'Save to this unencrypted destination': [
    '암호화되지 않은 대상에 저장합니다',
    '保存到此未加密的目标',
    '儲存至此未加密的目的地',
  ],
  'Destination password': ['대상 프로필 비밀번호', '目标配置文件的密码', '目的地設定檔密碼'],
  'Verified copies go to the destination. Originals stay in the source trash for 30 days, including on synced devices. Existing backups and content already sent to AI remain.':
    [
      '이 기기에서 저장이 확인된 원본만 휴지통으로 옮깁니다. 30일 동안 복원할 수 있으며 동기화된 기기에도 적용됩니다. 이전 백업과 AI에 이미 보낸 내용은 남습니다.',
      '仅将已在此设备验证保存的原卡片移到回收站。可在 30 天内恢复，也会同步到其他设备。以前的备份和已发送给 AI 的内容将保留。',
      '僅將已在此裝置確認儲存的原卡片移到垃圾桶。可於 30 天內還原，也會同步至其他裝置。先前的備份和已傳給 AI 的內容將保留。',
    ],
  'Keep the originals. Existing cards at the destination will not be overwritten.': [
    '원본을 유지하며 대상의 기존 카드를 덮어쓰지 않습니다.',
    '保留原卡片，不会覆盖目标中已有的卡片。',
    '保留原卡片，不會覆寫目的地已有的卡片。',
  ],
  'Main’s sync, AI sharing and automatic backup settings will apply.': [
    '메인의 동기화, AI 공유 및 자동 백업 설정이 적용됩니다.',
    '将应用主收藏库的同步、AI 共享和自动备份设置。',
    '將套用主收藏庫的同步、AI 分享和自動備份設定。',
  ],
  'Opening the destination on this device will sync it to the cloud.': [
    '이 기기에서 대상 프로필을 열면 클라우드와 동기화됩니다.',
    '在此设备上打开目标配置文件时会与云端同步。',
    '在此裝置上開啟目的地設定檔時會與雲端同步。',
  ],
  'Verifying copies…': ['저장 확인 중…', '正在验证副本…', '正在驗證複本…'],
  'Could not verify the transfer. Check both libraries.': [
    '전송을 확인할 수 없습니다. 두 프로필을 확인하세요.',
    '无法验证传输。请检查两个收藏库。',
    '無法驗證傳輸。請檢查兩個收藏庫。',
  ],
};
