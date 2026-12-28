import type { TranslationTable } from './table';

export const aiGrantsMessages: TranslationTable = {
  'Permission at connection unknown': ['연결 당시 권한을 알 수 없음', '连接时的权限未知', '連線時的權限不明'],
  'Read and permitted writes': ['읽기 및 허용된 쓰기', '读取及已允许的写入', '讀取及已允許的寫入'],
  'Read only': ['읽기 전용', '只读', '唯讀'],
  'Unknown callback host': ['인증 반환 호스트를 알 수 없음', '未知的回调主机', '未知的回呼主機'],
  'Disconnect only this AI': ['이 AI만 연결 해제', '仅断开此 AI', '只中斷此 AI 的連線'],
  'Revoke only this approval? Other connections will stay active. Changes already received and information the AI obtained will remain.':
    [
      '이 권한만 취소할까요? 다른 연결은 유지됩니다. 이미 받은 변경 사항과 AI가 가져간 정보는 삭제되지 않습니다.',
      '仅撤销此授权？其他连接将保持有效。已收到的更改和 AI 已获取的信息不会删除。',
      '只撤銷此授權嗎？其他連線會保留。已收到的變更和 AI 已取得的資訊不會刪除。',
    ],
  'Could not confirm disconnection. Reload the list to check.': [
    '연결 해제 여부를 확인할 수 없습니다. 목록을 다시 불러와 확인하세요.',
    '无法确认是否已断开。请重新获取列表查看。',
    '無法確認是否已中斷連線。請重新取得清單確認。',
  ],
  'Revoked this approval. It may take a while to take effect.': [
    '권한을 취소했습니다. 적용까지 시간이 걸릴 수 있습니다.',
    '已撤销此授权。生效可能需要一些时间。',
    '已撤銷此授權。生效可能需要一些時間。',
  ],
  'This server does not support disconnecting individual AI apps.': [
    '이 서버는 AI별 연결 해제를 지원하지 않습니다.',
    '此服务器不支持单独断开某个 AI。',
    '此伺服器不支援單獨中斷某個 AI 的連線。',
  ],
  'No approvals to display.': ['표시할 권한이 없습니다.', '没有可显示的授权。', '沒有可顯示的授權。'],
  'Approvals shown: {0}': ['표시된 권한 {0}개', '已显示 {0} 项授权', '已顯示 {0} 項授權'],
  'Load list': ['목록 불러오기', '获取列表', '取得清單'],
  'Check the callback host, approval time and permissions for this share. Some older permissions may be unknown.':
    [
      '이 공유의 인증 반환 호스트, 승인 시각과 권한을 확인하세요. 일부 이전 권한은 알 수 없습니다.',
      '查看此共享的认证回调主机、授权时间与权限。部分旧连接的权限可能未知。',
      '查看此分享的驗證回呼主機、授權時間與權限。部分舊連線的權限可能不明。',
    ],
  'Manage approved AI apps': ['연결을 허용한 AI 관리', '管理已授权的 AI', '管理已授權的 AI'],
};
