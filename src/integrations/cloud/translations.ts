import type { TranslationTable } from '../../lib/messages/table';

export const cloudMessages: TranslationTable = {
  'Could not save the file privately to Google Drive.': [
    'Google Drive에 파일을 비공개로 저장하지 못했습니다.',
    '无法以私密方式将文件保存到 Google 云端硬盘。',
    '無法將檔案以不公開的方式儲存至 Google 雲端硬碟。',
  ],
  'Could not read this file from Google Drive. Check its permissions and the 16 MB limit.': [
    'Google Drive에서 파일을 읽지 못했습니다. 읽기 권한이 있는지, 파일 크기가 16 MiB 이하인지 확인하세요.',
    '无法从 Google 云端硬盘读取文件。请确认有读取权限，且文件不超过 16 MiB。',
    '無法從 Google 雲端硬碟讀取檔案。請確認有讀取權限，且檔案不超過 16 MiB。',
  ],
  'Open the Chrome extension to connect.': [
    'Chrome 확장 프로그램에서 연결하세요.',
    '请打开 Chrome 扩展进行连接。',
    '請打開 Chrome 擴充功能進行連接。',
  ],
  'Unable to reach storage. Check your connection and try again.': [
    '저장소에 연결할 수 없습니다. 인터넷 연결을 확인하고 다시 시도하세요.',
    '无法访问存储空间。请检查网络后重试。',
    '無法存取儲存空間。請檢查網路後再試一次。',
  ],
  'Couldn’t verify authorization. Connect again.': [
    '인증을 확인할 수 없습니다. 다시 연결하세요.',
    '无法验证授权。请重新连接。',
    '無法驗證授權。請重新連接。',
  ],
  'Dropbox permission denied.': [
    'Dropbox 권한이 거부되었습니다.',
    'Dropbox 拒绝授权。',
    'Dropbox 拒絕授權。',
  ],
  'Missing Dropbox read or write access.': [
    'Dropbox 읽기 또는 쓰기 권한이 없습니다.',
    '缺少 Dropbox 读写权限。',
    '缺少 Dropbox 讀寫權限。',
  ],
  'Dropbox authorization canceled.': [
    'Dropbox 인증이 취소되었습니다.',
    '已取消 Dropbox 授权。',
    '已取消 Dropbox 授權。',
  ],
  'Couldn’t verify the Dropbox account.': [
    'Dropbox 계정을 확인할 수 없습니다.',
    '无法验证 Dropbox 账号。',
    '無法驗證 Dropbox 帳號。',
  ],
  'Reconnect to Dropbox.': ['Dropbox를 다시 연결하세요.', '请重新连接 Dropbox。', '請重新連接 Dropbox。'],
  'Google settings changed. Disconnect and reconnect.': [
    'Google 설정이 변경되었습니다. 연결을 해제한 후 다시 연결하세요.',
    'Google 设置已更改。请先断开再重新连接。',
    'Google 設定已更改。請先斷開再重新連接。',
  ],
  'Check that you are signed in to Chrome and have granted Drive access.': [
    'Chrome 로그인과 Drive 접근 권한을 확인하세요.',
    '请确认已登录 Chrome 并授予 Drive 访问权限。',
    '請確認已登入 Chrome 并授予 Drive 存取權限。',
  ],
  'Google Drive rejected access before the expected expiry.': [
    '예상 인증 만료 시간 전에 Google Drive에서 접근을 거부했습니다.',
    'Google Drive 在预计授权到期时间之前拒绝了访问。',
    'Google Drive 在預計授權到期時間之前拒絕了存取。',
  ],
  'Couldn’t verify the previous Google account. Connect again and choose the account you used before.': [
    '이전에 사용한 Google 계정을 확인할 수 없습니다. 다시 연결하여 이전 계정을 선택하세요.',
    '无法确认之前使用的 Google 账号。请重新连接并选择之前使用的账号。',
    '無法確認先前使用的 Google 帳號。請重新連接並選擇先前使用的帳號。',
  ],
  'Couldn’t check Google Drive access. Retrying automatically. Reconnect if this continues.': [
    'Google Drive 접근 권한을 확인할 수 없습니다. 자동으로 다시 시도합니다. 문제가 계속되면 다시 연결하세요.',
    '无法确认 Google Drive 的访问权限。将自动重试。如果问题持续，请重新连接。',
    '無法確認 Google Drive 的存取權限。將自動重試。如果問題持續，請重新連接。',
  ],
  'Revoke previous TrueFav permissions in your Google account and reconnect.': [
    'Google 계정에서 기존 TrueFav 권한을 철회한 후 다시 연결하세요.',
    '请在 Google 账号中撤销 TrueFav 的旧权限，然后重新连接。',
    '請在 Google 帳號中撤銷 TrueFav 的舊權限，然後重新連接。',
  ],
  'Couldn’t verify Google Drive access. Connect again.': [
    'Google Drive 접근 권한을 확인할 수 없습니다. 다시 연결하세요.',
    '无法确认 Google Drive 访问权限。请重新连接。',
    '無法確認 Google Drive 存取權限。請重新連接。',
  ],
  'Google account changed. Disconnect before switching accounts.': [
    'Google 계정이 변경되었습니다. 전환 전에 연결을 해제하세요.',
    'Google 账号已更改。切换前请先断开连接。',
    'Google 帳號已更改。切換前請先斷開連接。',
  ],
  'Couldn’t initialize Google Drive.': [
    'Google Drive를 초기화할 수 없습니다.',
    '无法初始化 Google Drive。',
    '無法初始化 Google Drive。',
  ],
  'Google Drive adapter format changed.': [
    'Google Drive 어댑터 형식이 변경되었습니다.',
    'Google Drive 适配器格式已更改。',
    'Google Drive 介面卡格式已更改。',
  ],
  'Couldn’t list Drive files ({0}).': [
    'Drive 파일 목록을 가져올 수 없습니다 ({0}).',
    '无法列出 Drive 文件（{0}）。',
    '無法列出 Drive 檔案（{0}）。',
  ],
  'no response': ['응답 없음', '无响应', '無回應'],
  'Invalid Drive listing response.': [
    'Drive 목록 응답 오류.',
    'Drive 列表响应无效。',
    'Drive 清單回應無效。',
  ],
  'Invalid Drive list format.': ['Drive 목록 형식 오류.', 'Drive 列表格式无效。', 'Drive 清單格式無效。'],
  'Invalid Drive file list.': ['Drive 파일 목록 오류.', 'Drive 文件列表无效。', 'Drive 檔案清單無效。'],
  'Invalid Drive file metadata.': [
    'Drive 파일 메타데이터 오류.',
    'Drive 文件元数据无效。',
    'Drive 檔案中繼資料無效。',
  ],
  'Missing Drive metadata.': ['Drive 메타데이터가 없습니다.', '缺少 Drive 元数据。', '缺少 Drive 中繼資料。'],
  'Invalid Drive pagination token.': [
    'Drive 페이지 토큰 오류.',
    'Drive 分页令牌无效。',
    'Drive 分頁權杖無效。',
  ],
  'Invalid Drive folder metadata.': [
    'Drive 폴더 메타데이터 오류.',
    'Drive 文件夹元数据无效。',
    'Drive 資料夾中繼資料無效。',
  ],
  'Drive listing exceeds the limit.': [
    'Drive 목록이 한도를 초과합니다.',
    'Drive 列表超过上限。',
    'Drive 清單超過上限。',
  ],
  'Sync stopped because multiple Google Drive files or folders have the same sync path.': [
    'Google Drive에 동기화 경로가 같은 파일이나 폴더가 여러 개 있어 동기화를 중단했습니다.',
    'Google Drive 中有多个文件或文件夹的同步路径相同，已停止同步。',
    'Google Drive 中有多個檔案或資料夾的同步路徑相同，已停止同步。',
  ],
  'Drive returned the same page twice.': [
    'Drive에서 같은 페이지를 두 번 반환했습니다.',
    'Drive 重复返回了同一页。',
    'Drive 重復返回了同一頁。',
  ],
  'Drive upload format changed.': [
    'Drive 업로드 형식이 변경되었습니다.',
    'Drive 上传格式已更改。',
    'Drive 上傳格式已更改。',
  ],
  'Google Drive upload failed ({0}).': [
    'Google Drive 업로드 실패 ({0}).',
    'Google Drive 上传失败（{0}）。',
    'Google Drive 上傳失敗（{0}）。',
  ],
  'Couldn’t verify the Drive upload.': [
    'Drive 업로드를 확인할 수 없습니다.',
    '无法验证 Drive 上传结果。',
    '無法驗證 Drive 上傳結果。',
  ],
  'Missing Drive upload details.': [
    'Drive 업로드 정보가 없습니다.',
    '缺少 Drive 上传信息。',
    '缺少 Drive 上傳資訊。',
  ],
  'Dropbox initialization failed.': ['Dropbox 초기화 실패.', 'Dropbox 初始化失败。', 'Dropbox 初始化失敗。'],
  'Dropbox adapter format changed.': [
    'Dropbox 어댑터 형식이 변경되었습니다.',
    'Dropbox 适配器格式已更改。',
    'Dropbox 介面卡格式已更改。',
  ],
  'Connect to Dropbox first.': ['먼저 Dropbox를 연결하세요.', '请先连接 Dropbox。', '請先連接 Dropbox。'],
  'Invalid Dropbox path.': ['Dropbox 경로 오류.', 'Dropbox 路径无效。', 'Dropbox 路徑無效。'],
  'Invalid Dropbox upload conditions.': [
    'Dropbox 업로드 조건 오류.',
    'Dropbox 上传条件无效。',
    'Dropbox 上傳條件無效。',
  ],
  'File exceeds the Dropbox size limit.': [
    'Dropbox 파일 크기 한도를 초과합니다.',
    '文件超过 Dropbox 大小限制。',
    '檔案超過 Dropbox 大小限制。',
  ],
  'Couldn’t verify the Dropbox upload.': [
    'Dropbox 업로드를 확인할 수 없습니다.',
    '无法验证 Dropbox 上传结果。',
    '無法驗證 Dropbox 上傳結果。',
  ],
  'Dropbox upload failed. Check storage space and permissions.': [
    'Dropbox 업로드 실패. 여유 공간과 권한을 확인하세요.',
    'Dropbox 上传失败，请检查存储空间和权限。',
    'Dropbox 上傳失敗，請檢查儲存空間和權限。',
  ],
  'Missing Dropbox upload details.': [
    'Dropbox 업로드 정보가 없습니다.',
    '缺少 Dropbox 上传信息。',
    '缺少 Dropbox 上傳資訊。',
  ],
  'Sync failed. Check your connection.': [
    '동기화 실패. 네트워크 연결을 확인하세요.',
    '同步失败。请检查网络连接。',
    '同步失敗。請檢查網路連接。',
  ],
  'Storage must use HTTPS.': [
    '저장소에는 HTTPS가 필요합니다.',
    '存储服务必须使用 HTTPS。',
    '儲存服務必須使用 HTTPS。',
  ],
  'No remoteStorage account found at this address.': [
    '이 주소에 remoteStorage 계정이 없습니다.',
    '此地址没有 remoteStorage 账号。',
    '此地址沒有 remoteStorage 帳號。',
  ],
  'Use an address like user@example.com.': [
    'user@example.com 형식의 주소를 입력하세요.',
    '请使用 user@example.com 格式的地址。',
    '請使用 user@example.com 格式的地址。',
  ],
  'Check the storage address.': ['저장소 주소를 확인하세요.', '请检查存储地址。', '請檢查儲存位址。'],
  'Couldn’t discover storage. Check the address and connection.': [
    '저장소를 찾을 수 없습니다. 주소와 연결을 확인하세요.',
    '找不到存储服务。请检查地址和网络。',
    '找不到儲存服務。請檢查地址和網路。',
  ],
  'Authorization timed out. Reconnect.': [
    '인증 시간 초과. 다시 연결하세요.',
    '授权超时，请重新连接。',
    '授權逾時，請重新連接。',
  ],
  'Authorization canceled.': ['인증이 취소되었습니다.', '授权已取消。', '授權已取消。'],
  'Unknown provider. Disconnect and reconnect.': [
    '알 수 없는 서비스입니다. 연결을 해제한 후 다시 연결하세요.',
    '未知服务商，请先断开再重新连接。',
    '未知服務供應商，請先斷開再重新連接。',
  ],
  'Session expired. Reconnect to storage.': [
    '세션이 만료되었습니다. 저장소를 다시 연결하세요.',
    '会话已过期。请重新连接存储服务。',
    '會話已過期。請重新連接儲存服務。',
  ],
  'Check your storage connection and try again.': [
    '저장소 연결을 확인한 후 다시 시도하세요.',
    '请检查存储连接后重试。',
    '請檢查儲存連接後再試一次。',
  ],
  'Sync startup timed out. Close other library tabs and retry.': [
    '동기화 시작 시간 초과. 다른 라이브러리 탭을 닫고 다시 시도하세요.',
    '启动同步超时。请关闭其他收藏库标签页后重试。',
    '啟動同步逾時。請關閉其他收藏庫分頁後再試一次。',
  ],
  'Storage settings changed. Disconnect and reconnect.': [
    '저장소 설정이 변경되었습니다. 연결 해제 후 다시 연결하세요.',
    '存储设置已更改。请先断开再重新连接。',
    '儲存設定已更改。請先斷開再重新連接。',
  ],
  'Google Drive session expired. Reconnect under Storage & sync.': [
    'Google Drive 세션이 만료되었습니다. 저장소 및 동기화에서 다시 연결하세요.',
    'Google Drive 会话已过期。请在「存储与同步」中重新连接。',
    'Google Drive 會話已過期。請在「儲存與同步」中重新連接。',
  ],
  'The previous sync is still running. Wait a moment and try again.': [
    '이전 동기화가 아직 진행 중입니다. 잠시 후 다시 시도하세요.',
    '上一次同步仍在进行中。请稍等片刻再试。',
    '上一次同步仍在進行中。請稍候再試。',
  ],
  'Sync incomplete. Check your connection and try again.': [
    '동기화 미완료. 네트워크를 확인하고 다시 시도하세요.',
    '同步未完成，请检查网络后重试。',
    '同步未完成，請檢查網路後再試一次。',
  ],
  'Sync timed out. Your data is still on this device.': [
    '동기화 시간 초과. 데이터는 이 기기에 남아 있습니다.',
    '同步超时。数据仍保存在此设备上。',
    '同步逾時。資料仍儲存在此裝置上。',
  ],
  'Couldn’t retrieve the remote post.': [
    '원격 게시물을 가져오지 못했습니다.',
    '无法获取远程帖子。',
    '無法取得遠程貼文。',
  ],
  'Couldn’t verify authorization. Connect again in the same browser.': [
    '인증을 확인하지 못했습니다. 같은 브라우저에서 다시 연결하세요.',
    '无法确认授权。请在同一浏览器重新连接。',
    '無法確認授權。請在同一瀏覽器重新連接。',
  ],
  'Storage permission denied.': ['저장소 권한이 거부되었습니다.', '未获得存储权限。', '未獲得儲存權限。'],
  'Open TrueFav over HTTPS to sync.': [
    '동기화하려면 HTTPS로 TrueFav를 여세요.',
    '请通过 HTTPS 打开 TrueFav 进行同步。',
    '請透過 HTTPS 開啟 TrueFav 進行同步。',
  ],
};
