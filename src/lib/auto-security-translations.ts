export const autoSecurityTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'Could not unlock automatic backups. Check the password used during setup.': [
    '자동 백업의 잠금을 해제하지 못했습니다. 설정할 때 사용한 비밀번호를 확인하세요.',
    '无法解锁自动备份。请检查设置时使用的密码。',
    '無法解鎖自動備份。請檢查設定時使用的密碼。',
  ],
  'While the library is open, check daily and keep the last three changed backups encrypted. Trash is excluded.':
    [
      '목록이 열려 있는 동안 하루에 한 번 확인하고 변경 사항이 있으면 최근 세 개의 백업을 암호화하여 보관합니다. 휴지통은 제외됩니다.',
      '打开列表时每天检查一次，有更改时加密保存最近三个版本。不包含回收站。',
      '開啟清單時每天檢查一次，有變更時加密儲存最近三個版本。不包含垃圾桶。',
    ],
  'Unlock automatic backups': ['자동 백업 잠금 해제', '解锁自动备份', '解鎖自動備份'],
  'Encrypt automatic backups': ['자동 백업 암호화', '加密自动备份', '加密自動備份'],
  'Automatic backups are encrypted. Each time you reopen the library, enter your password here to resume. Older JSONL files in folders remain unencrypted.':
    [
      '자동 백업이 암호화되었습니다. 라이브러리를 다시 열 때마다 여기에 비밀번호를 입력하면 자동 백업이 재개됩니다. 폴더에 저장한 기존 JSONL 파일은 암호화되지 않은 채로 남습니다.',
      '自动备份已加密。每次重新打开收藏库时，请在此处输入密码以恢复自动备份。之前保存到文件夹的 JSONL 文件仍未加密。',
      '自動備份已加密。每次重新開啟收藏庫時，請在此輸入密碼以繼續自動備份。之前儲存至資料夾的 JSONL 檔案仍未加密。',
    ],
  'Automatic backups are unencrypted. Set a password to encrypt local history and future automatic backups. Earlier JSONL files in folders stay unchanged. Re-enter your password each time you reopen the library.':
    [
      '자동 백업은 암호화되지 않습니다. 전용 비밀번호를 설정하면 이 브라우저의 기록과 이후 자동 백업이 암호화됩니다. 이전에 폴더에 저장한 JSONL 파일은 그대로 유지됩니다. 라이브러리를 다시 열 때마다 비밀번호를 입력해야 합니다.',
      '自动备份未加密。设置专用密码可加密此浏览器的备份记录和以后的自动备份。之前保存到文件夹的 JSONL 文件保持不变。每次重新打开收藏库都需要再次输入密码。',
      '自動備份尚未加密。設定專用密碼後就會加密此瀏覽器的備份紀錄和日後的自動備份。先前儲存至資料夾的 JSONL 檔案會維持原樣。每次重新開啟收藏庫都必須再次輸入密碼。',
    ],
  'Enter your automatic backup password to open encrypted history. Automatic backups pause until you enter it.':
    [
      '암호화된 기록을 열려면 자동 백업 전용 비밀번호를 입력하세요. 비밀번호를 입력할 때까지 자동 백업이 일시 중지됩니다.',
      '请输入自动备份专用密码以打开已加密的备份记录。在输入密码前，自动备份将暂停。',
      '請輸入自動備份專用密碼以開啟加密的備份紀錄。在輸入密碼前，自動備份將暫停。',
    ],
  'Encrypted automatic backups are paused. Enter your password in Backups & data.': [
    '암호화된 자동 백업이 일시 중지되었습니다. 백업 및 데이터 관리에서 비밀번호를 입력하세요.',
    '加密自动备份已暂停。请在“备份与数据管理”中输入密码。',
    '加密自動備份已暫停。請在「備份與資料管理」中輸入密碼。',
  ],
  'Delete all automatic backups in this browser and reset encryption? Cards and external files will remain. Set up encryption again before restarting backups.':
    [
      '이 브라우저의 자동 백업을 모두 삭제하고 암호화 설정도 초기화할까요? 카드와 외부 파일은 그대로 유지됩니다. 자동 백업을 다시 시작하기 전에 암호화를 다시 설정하세요.',
      '确定要删除此浏览器中的所有自动备份并重置加密设置吗？卡片和外部文件将保留。再次启用自动备份前，请重新设置加密。',
      '確定要刪除此瀏覽器中的所有自動備份並重設加密設定嗎？卡片和外部檔案會保留。再次啟用自動備份前，請重新設定加密。',
    ],
  'Restoring keeps existing cards. Older copies may contain deleted cards. Clearing browser data removes local history.':
    [
      '복원해도 기존 카드는 덮어쓰지 않습니다. 이전 백업에는 삭제한 카드가 남아 있을 수 있습니다. 브라우저 데이터를 지우면 로컬 기록도 삭제됩니다.',
      '恢复时会保留现有卡片。旧备份中可能包含已删除的卡片。清除浏览器数据会删除本地备份记录。',
      '還原時會保留現有卡片。舊備份中可能包含已刪除的卡片。清除瀏覽器資料會刪除本機備份記錄。',
    ],
};
