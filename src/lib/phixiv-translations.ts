export const phixivTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'The web app needs an image path in addition to the artwork URL. If the path is missing, use “Open on phixiv” on the card.':
    [
      '웹 버전에서는 작품 URL 외에 이미지 경로도 필요합니다. 경로가 없으면 카드의 ‘phixiv에서 열기’를 이용하세요.',
      '网页版还需要作品网址以外的图片路径。若缺少路径，请在卡片上选择“在 phixiv 上打开”。',
      '網頁版除了作品網址，還需要圖片路徑。若缺少路徑，請在卡片上選擇「在 phixiv 上開啟」。',
    ],
  'The first image path is missing. The preview may be cropped.': [
    '첫 번째 이미지의 경로가 없어 미리보기가 잘릴 수 있습니다.',
    '缺少第一张图片的路径，预览图可能会被裁剪。',
    '缺少第一張圖片的路徑，預覽圖可能會遭裁切。',
  ],
  'Couldn’t load the first image from phixiv. The preview may be cropped.': [
    'phixiv에서 첫 번째 이미지를 불러오지 못했습니다. 미리보기가 잘릴 수 있습니다.',
    '无法从 phixiv 加载第一张图片。预览图可能会被裁剪。',
    '無法從 phixiv 載入第一張圖片。預覽圖可能會遭裁切。',
  ],
  'Covers are on, but access to phixiv is missing.': [
    '표지 표시가 켜져 있지만 phixiv 접근 권한이 없습니다.',
    '封面显示已开启，但尚未获准访问 phixiv。',
    '已開啟封面顯示，但尚未獲准存取 phixiv。',
  ],
  'Couldn’t check access to phixiv.': [
    'phixiv 접근 권한을 확인하지 못했습니다.',
    '无法确认 phixiv 访问权限。',
    '無法確認 phixiv 存取權限。',
  ],
  'Access to phixiv is granted.': [
    'phixiv 접근이 허용되었습니다.',
    '已获准访问 phixiv。',
    '已獲准存取 phixiv。',
  ],
  'Access is granted, but some covers failed to load.': [
    '접근이 허용되었지만 일부 표지를 불러오지 못했습니다.',
    '已获得访问权限，但部分封面加载失败。',
    '已獲得存取權限，但部分封面載入失敗。',
  ],
  'Check access and retry': ['권한 확인 후 다시 시도', '检查权限并重试', '檢查權限並重試'],
  'phixiv timed out. Reload the library later.': [
    'phixiv 응답 시간이 초과되었습니다. 나중에 목록을 새로고침하세요.',
    'phixiv 响应超时，请稍后重新加载列表。',
    'phixiv 回應逾時，請稍後重新載入清單。',
  ],
  'Open on phixiv': ['phixiv에서 열기', '在 phixiv 上打开', '在 phixiv 上開啟'],
  'Access to phixiv was not granted.': [
    'phixiv 접근이 허용되지 않았습니다.',
    '未获准访问 phixiv。',
    '未獲准存取 phixiv。',
  ],
  'The extension asks for access to www.phixiv.net. If the image path is missing or no longer works, it asks phixiv directly for that artwork ID when the card comes into view.':
    [
      '확장 프로그램에서 www.phixiv.net 접근 권한을 요청합니다. 이미지 경로를 모르거나 기존 경로에서 불러올 수 없으면 카드가 보일 때 작품 ID로 phixiv에 직접 문의합니다.',
      '扩展程序会请求访问 www.phixiv.net 的权限。图片路径缺失或失效时，会在卡片出现在屏幕上时用作品 ID 直接向 phixiv 查询。',
      '擴充功能會要求存取 www.phixiv.net 的權限。圖片路徑缺少或失效時，會在卡片出現在畫面上時以作品 ID 直接向 phixiv 查詢。',
    ],
  'Show pixiv covers via phixiv': [
    'phixiv로 pixiv 표지 표시',
    '通过 phixiv 显示 pixiv 封面',
    '透過 phixiv 顯示 pixiv 封面',
  ],
  'Show the full first image for existing and new works when its path is available. Loading it shares the artwork ID, image path and your IP address with the external service phixiv. This applies only in this browser and keeps custom and hidden covers.':
    [
      '이미지 경로를 알 수 있는 기존 작품과 새 작품의 첫 번째 이미지를 자르지 않고 표시합니다. 불러올 때 외부 서비스인 phixiv에 작품 ID, 이미지 경로와 IP 주소가 전달됩니다. 이 브라우저에만 적용되며 직접 선택하거나 숨긴 표지는 유지됩니다.',
      '对于已保存和新保存的作品，如果有图片路径，就会完整显示第一张图。加载时，外部服务 phixiv 会收到作品 ID、图片路径和你的 IP 地址。仅对本浏览器生效，保留手动选择或隐藏的封面。',
      '對於已儲存和新儲存的作品，若有圖片路徑，就會完整顯示第一張圖。載入時，外部服務 phixiv 會收到作品 ID、圖片路徑和你的 IP 位址。僅對此瀏覽器生效，保留手動選取或隱藏的封面。',
    ],
  'Optional plugin. Choose separately in AI integration whether to share viewing links.': [
    '선택 사항인 플러그인입니다. 감상용 링크 공유는 AI 연동에서 따로 선택하세요.',
    '这是可选插件。是否分享查看链接可在“AI 集成”中单独设置。',
    '這是選用外掛程式。是否分享瀏覽連結可在「AI 整合」中另行設定。',
  ],
  'Give AI links to view pixiv artwork': [
    'AI에 pixiv 작품 감상용 링크 제공',
    '向 AI 提供查看 pixiv 作品的链接',
    '向 AI 提供瀏覽 pixiv 作品的連結',
  ],
  'AI gets a viewing link alongside the original URL. If AI opens it, the external service phixiv receives the artwork ID. TrueFav does not fetch the image from this link. Some AI apps may see only part of the image or none at all.':
    [
      '원래 URL과 함께 감상용 링크를 AI에 제공합니다. AI가 링크를 열면 외부 서비스인 phixiv에 작품 ID가 전달됩니다. TrueFav는 이 링크에서 이미지를 가져오지 않습니다. AI에 따라 이미지의 일부만 보이거나 전혀 보이지 않을 수 있습니다.',
      '除了原始网址，AI 还会收到查看作品的链接。AI 打开链接时，外部服务 phixiv 会收到作品 ID。TrueFav 不会通过此链接获取图片。某些 AI 应用可能只能看到部分图片或无法打开图片。',
      '除了原始網址，AI 還會收到瀏覽作品的連結。AI 開啟連結時，外部服務 phixiv 會收到作品 ID。TrueFav 不會透過此連結擷取圖片。部分 AI 應用程式可能只能看到部分圖片或無法開啟圖片。',
    ],
  'Viewing link (phixiv)': ['감상용 링크(phixiv)', '查看作品的链接（phixiv）', '瀏覽作品的連結（phixiv）'],
  'Viewing links for pixiv are on.': [
    'pixiv 작품 감상용 링크가 켜져 있습니다.',
    '已开启 pixiv 作品查看链接。',
    '已開啟 pixiv 作品瀏覽連結。',
  ],
  'Viewing links for pixiv are off.': [
    'pixiv 작품 감상용 링크가 꺼져 있습니다.',
    '已关闭 pixiv 作品查看链接。',
    '已關閉 pixiv 作品瀏覽連結。',
  ],
  'To change what you share, disconnect and choose again when you reconnect.': [
    '공유 항목을 변경하려면 연결을 해제하고 다시 연결할 때 항목을 다시 선택하세요.',
    '要更改共享内容，请先断开连接，然后在重新连接时再次选择。',
    '如要變更分享內容，請先中斷連線，然後在重新連線時再次選擇。',
  ],
  'To change what you share, stop automatic updates and start again with a new file.': [
    '공유 항목을 변경하려면 자동 업데이트를 중지하고 새 파일로 다시 시작하세요.',
    '要更改共享内容，请停止自动更新并选择新文件重新开始。',
    '如要變更分享內容，請停止自動更新並選擇新檔案重新開始。',
  ],
  'Could not verify support for phixiv links. Turn off pixiv viewing links or check the server.': [
    '이 서버가 phixiv 링크를 지원하는지 확인할 수 없습니다. pixiv 작품 감상용 링크를 끄거나 서버를 확인하세요.',
    '无法确认服务器是否支持 phixiv 链接。请关闭 pixiv 作品查看链接或检查服务器。',
    '無法確認伺服器是否支援 phixiv 連結。請關閉 pixiv 作品瀏覽連結或檢查伺服器。',
  ],
};
