export const phixivTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'Allow each pixiv work in its card sharing preview. Previous settings alone no longer share phixiv links or image URLs. The AI service’s policies and settings determine how retrieved images are handled, including use for training.':
    [
      '카드 공유 미리보기에서 pixiv 작품별로 허용하세요. 기존 설정만으로는 phixiv 링크나 이미지 URL을 공유하지 않습니다. 가져온 이미지의 학습 이용 등 처리 방식은 AI 서비스 정책과 설정에 따라 다릅니다.',
      '请在卡片的共享预览中逐个授权 pixiv 作品。仅有之前的设置不会共享 phixiv 链接或图片网址。AI 获取图片后的处理方式（包括是否用于训练）取决于服务政策和设置。',
      '請在卡片的分享預覽中逐一授權 pixiv 作品。僅有先前的設定不會分享 phixiv 連結或圖片網址。AI 取得圖片後的處理方式（包括是否用於訓練）取決於服務政策與設定。',
    ],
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
  'Allow pixiv viewing links per artwork': [
    'pixiv 감상용 링크를 작품별로 허용',
    '逐件允许分享 pixiv 作品查看链接',
    '逐件允許分享 pixiv 作品瀏覽連結',
  ],
  'For both existing and new works, grant permission in “AI sharing for this card” on the sharing device. If AI opens a viewing link, the external service phixiv receives the artwork ID.':
    [
      '기존 작품과 새 작품 모두 공유를 설정한 기기의 ‘이 카드의 AI 공유’에서 개별적으로 허용하세요. AI가 감상용 링크를 열면 외부 서비스인 phixiv에 작품 ID가 전달됩니다.',
      '无论是之前还是新保存的作品，都要在发起共享的设备上，通过“此卡片的 AI 共享范围”逐件授权。AI 打开查看链接时，外部服务 phixiv 会收到作品 ID。',
      '無論是之前或新儲存的作品，都要在發起分享的裝置上，透過「此卡片的 AI 分享範圍」逐件授權。AI 開啟瀏覽連結時，外部服務 phixiv 會收到作品 ID。',
    ],
  'TrueFav shares links to phixiv. If an AI service retrieves an image, its policies and settings determine how it handles the image and whether it uses it for model training. Respect the artist’s restrictions on AI use. Only allow works you have the right to share.':
    [
      'TrueFav는 phixiv 링크를 전달합니다. AI 서비스가 이미지를 가져온 경우 AI 학습에 사용하는지 등 이미지 처리 방식은 해당 서비스의 정책과 설정에 따라 달라집니다. 작가가 AI 이용을 금지한 작품은 공유하지 말고, 직접 만든 작품 등 공유할 권리가 있는 작품만 허용하세요.',
      'TrueFav 分享的是 phixiv 链接。如果 AI 服务获取了图片，图片的处理方式（包括是否用于模型训练）取决于该服务的政策和设置。请勿分享作者禁止用于 AI 的作品。请只授权分享你有权分享的作品，例如自己的作品。',
      'TrueFav 分享的是 phixiv 連結。如果 AI 服務取得圖片，圖片的處理方式（包括是否用於模型訓練）取決於該服務的政策與設定。請勿分享作者禁止用於 AI 的作品。請只授權分享你有權分享的作品，例如自己的作品。',
    ],
  'Changing the card selection or pixiv link settings resets individual artwork permissions.': [
    '공유 대상 카드 범위나 pixiv 링크 설정을 변경하면 작품별 허용 설정이 초기화됩니다.',
    '更改卡片共享范围或 pixiv 链接设置会重置所有单件作品的授权。',
    '變更卡片分享範圍或 pixiv 連結設定會重設所有個別作品的授權。',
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
  'First image URL (phixiv)': [
    '첫 번째 이미지 URL(phixiv)',
    '第一张图片的 URL（phixiv）',
    '第一張圖片的 URL（phixiv）',
  ],
  'For approved works with saved image details, AI also receives the first image path, including the artwork ID and timestamp. Opening the image sends these details to phixiv.':
    [
      '허용한 작품에 저장된 이미지 정보가 있으면 AI에 작품 ID와 날짜 및 시간이 포함된 첫 번째 이미지 경로도 전달됩니다. 이미지를 열면 phixiv에도 전달됩니다.',
      '对于已授权且保存了图片信息的作品，AI 还会收到含作品 ID 和日期时间的第一张图片路径。打开图片时，这些信息也会传给 phixiv。',
      '對於已授權且儲存了圖片資訊的作品，AI 也會收到含作品 ID 和日期時間的第一張圖片路徑。開啟圖片時，這些資訊也會傳給 phixiv。',
    ],
  'No first image URL is included. It is omitted when the image path is missing or the cover is hidden or set manually.':
    [
      '이미지 경로가 없거나 표지가 숨겨져 있거나 직접 지정된 경우 첫 번째 이미지 URL을 포함하지 않습니다.',
      '图片路径缺失、封面已隐藏或手动指定时，不提供第一张图片的 URL。',
      '缺少圖片路徑、封面已隱藏或手動指定時，不提供第一張圖片的 URL。',
    ],
  'Include the first image URL for approved works': [
    '허용한 작품의 첫 번째 이미지 URL도 공유',
    '同时分享已允许作品的第一张图片网址',
    '同時分享已允許作品的第一張圖片網址',
  ],
  'This work shares only its original URL and basic details such as the title. No phixiv links are included.':
    [
      '이 작품은 원본 URL과 제목 등의 기본 정보만 공유합니다. phixiv 링크는 포함하지 않습니다.',
      '此作品只分享原始网址和标题等基本信息，不包含 phixiv 链接。',
      '這件作品只分享原始網址和標題等基本資訊，不包含 phixiv 連結。',
    ],
  'To choose which images to share, turn on “{0}” in AI integration.': [
    '공유할 이미지를 선택하려면 AI 연동에서 ‘{0}’을 켜세요.',
    '要选择分享哪些图片，请在“AI 集成”中开启“{0}”。',
    '若要選擇分享哪些圖片，請在「AI 整合」中開啟「{0}」。',
  ],
  'Viewing link and first image URL if available': [
    '감상용 링크 및 가능한 경우 첫 번째 이미지 URL',
    '查看链接及第一张图片的网址（如有）',
    '瀏覽連結及第一張圖片的網址（若有）',
  ],
  'Allow links for this artwork': [
    '이 작품의 링크 공유 허용',
    '允许分享此作品的链接',
    '允許分享這件作品的連結',
  ],
  'Revoke permission for this artwork': [
    '이 작품의 공유 허용 취소',
    '撤销对此作品的授权',
    '撤銷這件作品的授權',
  ],
  'AI services may keep data they already retrieved even after you revoke permission.': [
    '허용을 취소해도 AI 서비스에 이미 전달된 내용은 남을 수 있습니다.',
    '即使撤销授权，AI 服务也可能保留已获取的内容。',
    '即使撤銷授權，AI 服務仍可能保留已取得的內容。',
  ],
  'Allow sharing this artwork ({0})?': [
    '이 작품의 공유를 허용할까요? ({0})',
    '允许分享此作品吗？（{0}）',
    '要允許分享這件作品嗎？（{0}）',
  ],
  'Approval adds the following links — {0}': [
    '허용 시 추가되는 항목 — {0}',
    '授权后会添加{0}。',
    '授權後會加入{0}。',
  ],
  'Sharing allowed for this artwork.': [
    '이 작품의 공유를 허용했습니다.',
    '已允许分享此作品。',
    '已允許分享這件作品。',
  ],
  'Permission revoked for this artwork.': [
    '이 작품의 공유 허용을 취소했습니다.',
    '已撤销对此作品的授权。',
    '已撤銷這件作品的授權。',
  ],
  'If AI opens the link, phixiv receives the artwork ID.': [
    'AI가 링크를 열면 phixiv에 작품 ID가 전달됩니다.',
    'AI 打开链接时，phixiv 会收到作品 ID。',
    'AI 開啟連結時，phixiv 會收到作品 ID。',
  ],
  'This shares posts and summaries on all selected cards for this work, plus notes and article text if enabled.':
    [
      '이 작품의 공유 대상 카드에 있는 게시물, 요약 및 설정에서 허용한 메모와 기사 본문도 공유합니다.',
      '也会分享此作品在共享范围内的所有卡片中的帖子、摘要和设置中允许分享的笔记与文章正文。',
      '也會分享這件作品在分享範圍內的所有卡片中的貼文、摘要和設定中允許分享的筆記與文章內文。',
    ],
  'This shares posts and summaries on all selected cards for this work, plus notes, article text and approved attachments if enabled.':
    [
      '이 작품의 공유 대상 카드에 있는 게시물, 요약 및 설정에서 허용한 메모, 기사 본문과 첨부 이미지도 공유합니다.',
      '也会分享此作品在共享范围内的所有卡片中的帖子、摘要和设置中允许分享的笔记、文章正文与附件。',
      '也會分享這件作品在分享範圍內的所有卡片中的貼文、摘要和設定中允許分享的筆記、文章內文與附件。',
    ],
  'Could not confirm the update for {0}. Previously shared data may still be available. Check AI integration and update again.':
    [
      '{0} 업데이트를 확인하지 못했습니다. 이전에 공유한 내용이 남아 있을 수 있습니다. AI 연동에서 설정을 확인하고 다시 업데이트하세요.',
      '无法确认“{0}”是否已更新。之前分享的内容可能仍可访问。请在“AI 集成”中检查设置并再次更新。',
      '無法確認「{0}」是否已更新。之前分享的內容可能仍可存取。請在「AI 整合」中檢查設定並再次更新。',
    ],
  'First image URLs are not shared.': [
    '첫 번째 이미지 URL은 공유하지 않습니다.',
    '不共享第一张图片的 URL。',
    '不分享第一張圖片的 URL。',
  ],
  'Could not verify support for phixiv links. Turn off pixiv viewing links or check the server.': [
    '이 서버가 phixiv 링크를 지원하는지 확인할 수 없습니다. pixiv 작품 감상용 링크를 끄거나 서버를 확인하세요.',
    '无法确认服务器是否支持 phixiv 链接。请关闭 pixiv 作品查看链接或检查服务器。',
    '無法確認伺服器是否支援 phixiv 連結。請關閉 pixiv 作品瀏覽連結或檢查伺服器。',
  ],
};
