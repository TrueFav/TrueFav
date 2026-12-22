export const backupTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'Create encrypted backup': ['암호화 백업 만들기', '创建加密备份', '建立加密備份'],
  'Encrypt backup': ['백업 암호화', '加密备份', '加密備份'],
  'Encrypt and save': ['암호화하여 저장', '加密并保存', '加密並儲存'],
  'Open encrypted backup': ['암호화 백업 열기', '打开加密备份', '開啟加密備份'],
  'Check a backup (encrypted, JSONL or offline HTML)': [
    '백업 검사(암호화, JSONL, 오프라인 HTML)',
    '检查备份（加密备份、JSONL 或离线 HTML）',
    '檢查備份（加密備份、JSONL 或離線 HTML）',
  ],
  'Could not open the backup. Check the password and file.': [
    '백업을 열 수 없습니다. 비밀번호와 파일을 확인하세요.',
    '无法打开备份。请检查密码和文件。',
    '無法開啟備份。請檢查密碼和檔案。',
  ],
  'Choose a password for this file. TrueFav does not store it. If you forget it, you cannot restore the backup.':
    [
      '이 파일에 사용할 비밀번호를 정하세요. TrueFav는 비밀번호를 저장하지 않습니다. 잊어버리면 백업을 복원할 수 없습니다.',
      '请为此文件设置密码。TrueFav 不会保存密码。如果忘记密码，将无法恢复此备份。',
      '請為此檔案設定密碼。TrueFav 不會儲存密碼。如果忘記密碼，將無法還原此備份。',
    ],
  'Enter the password used to create this file. Restored data follows the current profile’s lock and sync settings.':
    [
      '이 파일을 만들 때 사용한 비밀번호를 입력하세요. 복원한 데이터에는 현재 프로필의 잠금 및 동기화 설정이 적용됩니다.',
      '请输入创建此文件时使用的密码。恢复的数据将使用当前个人资料的锁定和同步设置。',
      '請輸入建立此檔案時使用的密碼。還原的資料會套用目前個人檔案的鎖定和同步設定。',
    ],
  'Save article text, attachments, notes and tags. Choose an encrypted backup (.tfbackup) for password protection. Standard JSONL, offline HTML and other exports are unencrypted. Store them privately.':
    [
      '글 본문, 첨부 이미지, 메모와 태그를 저장합니다. 비밀번호로 보호하려면 암호화 백업(.tfbackup)을 선택하세요. 일반 JSONL, 오프라인 HTML 및 다른 내보내기 파일은 암호화되지 않으니 안전한 곳에 보관하세요.',
      '保存文章正文、附件、笔记和标签。请选择加密备份（.tfbackup）以使用密码保护。普通 JSONL、离线 HTML 和其他导出文件均未加密，请妥善保管。',
      '儲存文章正文、附件、筆記和標籤。請選擇加密備份（.tfbackup）以使用密碼保護。一般 JSONL、離線 HTML 和其他匯出檔案均未加密，請妥善保管。',
    ],
  'Choose a .tfbackup file to enter its password. You can also restore JSONL or offline HTML. Missing articles are restored without overwriting cards or bringing back deleted cards or text.':
    [
      '.tfbackup 파일을 선택한 후 비밀번호를 입력하세요. JSONL 또는 오프라인 HTML도 복원할 수 있습니다. 기존 카드를 덮어쓰거나 삭제한 카드와 본문을 되살리지 않고 누락된 본문만 복원합니다.',
      '选择 .tfbackup 文件后输入密码。也可从 JSONL 或离线 HTML 恢复。会补充缺失的文章正文，不会覆盖现有卡片，也不会恢复已删除的卡片或正文。',
      '選擇 .tfbackup 檔案後輸入密碼。也可從 JSONL 或離線 HTML 還原。會補上缺少的文章正文，不會覆寫現有的卡片，也不會還原已刪除的卡片或正文。',
    ],
};
