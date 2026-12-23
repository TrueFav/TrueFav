import type { TranslationTable } from './messages/table';

export const profileHealthTranslations: TranslationTable = {
  'Encryption unknown': ['암호화 여부 미기록', '无加密记录', '無加密記錄'],
  Encrypted: ['암호화됨', '已加密', '已加密'],
  Unencrypted: ['암호화되지 않음', '未加密', '未加密'],
  'Last backup file · {0} · {1}': [
    '마지막 파일 백업 · {0} · {1}',
    '上次文件备份 · {0} · {1}',
    '上次檔案備份 · {0} · {1}',
  ],
  'No backup recorded on this device': [
    '이 기기에 백업 기록이 없습니다',
    '此设备上没有备份记录',
    '此裝置上沒有備份記錄',
  ],
  'Last automatic backup in this browser · {0} · {1}': [
    '이 브라우저의 마지막 자동 백업 · {0} · {1}',
    '此浏览器上次自动备份 · {0} · {1}',
    '此瀏覽器上次自動備份 · {0} · {1}',
  ],
  'Backup records unavailable': ['백업 기록을 확인할 수 없습니다', '无法查看备份记录', '無法查看備份記錄'],
  'The sync file has reached 80% of the limit. Back up the profile before reducing attachments.': [
    '동기화 파일 크기가 한도의 80%에 도달했습니다. 프로필을 백업한 후 첨부 이미지 등을 정리하세요.',
    '同步文件已达到上限的 80%。请先备份配置文件，再整理附加图片等内容。',
    '同步檔案已達上限的 80%。請先備份設定檔，再整理附加圖片等內容。',
  ],
  'Checking sync size…': ['동기화 크기 확인 중…', '正在检查同步大小…', '正在檢查同步大小…'],
  'Sync file for this device · {0} / {1}': [
    '이 기기에서 동기화할 파일 크기 · {0} / {1}',
    '此设备要同步的文件大小 · {0} / {1}',
    '此裝置要同步的檔案大小 · {0} / {1}',
  ],
  'Sync size unavailable': ['동기화 크기를 확인할 수 없습니다', '无法检查同步大小', '無法檢查同步大小'],
  'Automatic backups cover Main only. Open each additional profile to back it up separately or see records from earlier versions.':
    [
      '자동 백업에는 기본 프로필만 포함됩니다. 추가 프로필을 각각 열어 별도로 백업하거나 이전 버전의 기록을 확인하세요.',
      '仅主配置文件会自动备份。请打开其他配置文件，分别备份或查看旧版的记录。',
      '只有主要設定檔會自動備份。請開啟其他設定檔，分別備份或查看舊版的記錄。',
    ],
  'This backup covers only the open profile. For a locked profile, choose an encrypted backup and set a password for the file.':
    [
      '현재 열린 프로필만 백업합니다. 잠금 프로필에는 파일 비밀번호를 설정할 수 있는 암호화 백업을 권장합니다.',
      '只备份当前打开的配置文件。对于已设置锁定的配置文件，建议选择加密备份，并为备份文件设置密码。',
      '僅備份目前開啟的設定檔。對於已設定鎖定的設定檔，建議選擇加密備份，並為備份檔案設定密碼。',
    ],
  'This backup covers only the open profile. Automatic backups of Main do not include it.': [
    '현재 열린 프로필만 백업합니다. 기본 프로필의 자동 백업에는 포함되지 않습니다.',
    '只备份当前打开的配置文件。主配置文件的自动备份不包含此配置文件。',
    '僅備份目前開啟的設定檔。主要設定檔的自動備份不含此設定檔。',
  ],
  'Export without encryption': ['암호화하지 않고 내보내기', '以未加密格式导出', '以未加密格式匯出'],
  'This file will be unencrypted. Anyone with access can read it even when the profile is locked. Export anyway?':
    [
      '이 파일은 암호화되지 않습니다. 프로필을 잠가도 파일에 접근할 수 있는 사람은 누구나 내용을 볼 수 있습니다. 내보낼까요?',
      '此文件不会加密。即使锁定了配置文件，任何能打开此文件的人都能阅读其内容。仍要导出吗？',
      '此檔案不會加密。即使鎖定設定檔，任何能開啟此檔案的人都能閱讀其內容。仍要匯出嗎？',
    ],
};
