export const sidePanelTranslations: Readonly<Record<string, readonly [string, string, string]>> = {
  'Quick actions': ['빠른 작업', '快捷操作', '快速操作'],
  'Focus search': ['검색창으로 이동', '前往搜索框', '前往搜尋欄'],
  'Save a URL': ['URL 저장', '保存网址', '儲存網址'],
  'Choose a card to edit tags': ['태그를 편집할 카드 선택', '选择要编辑标签的卡片', '選取要編輯標籤的卡片'],
  'Saved filters': ['저장한 필터', '已保存的筛选条件', '已儲存的篩選條件'],
  'Delete saved filter': ['저장한 필터 삭제', '删除已保存的筛选条件', '刪除已儲存的篩選條件'],
  'Delete this saved filter?': ['저장한 필터를 삭제할까요?', '删除此筛选条件？', '要刪除此篩選條件嗎？'],
  Delete: ['삭제', '删除', '刪除'],
  'Include search text': ['검색어도 저장', '同时保存搜索词', '同時儲存搜尋字詞'],
  'Save on this device': ['이 기기에 저장', '保存到本设备', '儲存到此裝置'],
  'Save filters by name': ['필터에 이름을 붙여 저장', '为筛选条件命名并保存', '為篩選條件命名並儲存'],
  'Filter name': ['필터 이름', '筛选条件名称', '篩選條件名稱'],
  'Use 1–48 characters for the name and up to 512 for search text.': [
    '이름은 1~48자, 검색어는 512자까지 입력하세요.',
    '名称为 1 至 48 个字符，搜索词最多 512 个字符。',
    '名稱為 1 至 48 個字元，搜尋字詞最多 512 個字元。',
  ],
  'Saved filter deleted.': ['저장한 필터를 삭제했습니다.', '已删除筛选条件。', '已刪除篩選條件。'],
  'Choose a different name.': ['다른 이름을 입력하세요.', '请使用其他名称。', '請使用其他名稱。'],
  'You can save up to 30 filters.': [
    '필터는 최대 30개까지 저장할 수 있습니다.',
    '最多可保存 30 个筛选条件。',
    '最多可儲存 30 個篩選條件。',
  ],
  'Filter saved.': ['필터를 저장했습니다.', '已保存筛选条件。', '已儲存篩選條件。'],
  'Add a tag': ['태그 추가', '添加标签', '新增標籤'],
  'Add tag (match all)': ['태그 추가(모두 일치)', '添加标签（全部匹配）', '新增標籤（全部符合）'],
  'Match all tags': ['모든 태그 일치', '匹配所有标签', '符合所有標籤'],
  'Remove tag filter': ['태그 필터 해제', '移除标签筛选', '移除標籤篩選'],
  'Remove filter “{0}”': ['‘{0}’ 필터 해제', '移除筛选条件“{0}”', '移除篩選條件「{0}」'],
  'Match all selected tags. Separate keywords with spaces. Use -word to exclude.': [
    '선택한 태그가 모두 있는 항목을 찾습니다. 검색어는 공백으로 구분하고, 제외할 단어 앞에 -를 붙이세요.',
    '匹配所有选中的标签。用空格分隔关键词，在要排除的词前加 -。',
    '符合所有選取的標籤。用空格分隔關鍵字，在要排除的字詞前加 -。',
  ],
  'Pinned and recent': ['고정 및 최근 저장', '置顶和最近保存', '釘選和最近儲存'],
  'Quick search': ['빠른 검색', '快速搜索', '快速搜尋'],
  'Use the sidebar, the keyboard shortcut, a new tab or the address bar (type tf and press Tab). Your TrueFav library always searches saved items only.':
    [
      '사이드바, 키보드 단축키, 새 탭 또는 주소 표시줄에서 사용할 수 있습니다. 주소 표시줄에서는 tf를 입력하고 Tab을 누르세요. TrueFav 라이브러리에서는 항상 저장된 항목만 검색합니다.',
      '可通过侧边栏、键盘快捷键、新标签页或地址栏（输入 tf 后按 Tab）使用快速搜索。TrueFav 收藏库始终只搜索已保存的内容。',
      '可透過側邊欄、鍵盤快速鍵、新分頁或網址列（輸入 tf 後按 Tab）使用快速搜尋。TrueFav 收藏庫一律只搜尋已儲存的項目。',
    ],
  'Include web search': ['웹 검색 포함', '包含网页搜索', '包含網頁搜尋'],
  'On for new installations. Press Enter without choosing a suggestion to open a URL directly or send search terms to Chrome’s default search engine. Turn this off to search only TrueFav.':
    [
      '새로 설치하면 켜져 있습니다. 추천 항목을 선택하지 않고 Enter를 누르면 URL은 바로 열리고 검색어는 Chrome의 기본 검색엔진으로 전송됩니다. 끄면 TrueFav 안에서만 검색합니다.',
      '全新安装时默认开启。未选择建议时按 Enter，会直接打开网址或将搜索词发送到 Chrome 的默认搜索引擎。关闭后仅在 TrueFav 中搜索。',
      '全新安裝時預設開啟。未選取建議時按 Enter，會直接開啟網址或將搜尋字詞傳送至 Chrome 的預設搜尋引擎。關閉後只會在 TrueFav 中搜尋。',
    ],
  'Choosing a suggestion skips web search. Outside the address bar, Shift+Enter searches only TrueFav. Chrome handles address bar input according to its own settings.':
    [
      '추천 항목을 선택하면 웹 검색을 실행하지 않습니다. 주소 표시줄 이외의 검색창에서는 Shift+Enter를 눌러 TrueFav 안에서만 검색할 수 있습니다. 주소 표시줄의 입력은 Chrome 설정에 따라 처리됩니다.',
      '选择建议时不会进行网页搜索。在地址栏以外的搜索框中按 Shift+Enter 可只搜索 TrueFav。地址栏中的输入由 Chrome 根据其设置处理。',
      '選取建議時不會進行網頁搜尋。在網址列以外的搜尋框中按 Shift+Enter 可只搜尋 TrueFav。網址列的輸入由 Chrome 依自身設定處理。',
    ],
  'Suggest open tabs': ['열린 탭 추천', '推荐已打开的标签页', '建議已開啟的分頁'],
  'Allow access to Chrome tabs to match titles and URLs on this device. Incognito tabs are excluded. Choose a suggestion to switch to that tab. This works even with web search off.':
    [
      'Chrome 탭에 대한 접근을 허용하면 이 기기에서 탭 제목과 URL을 검색합니다. 시크릿 탭은 제외됩니다. 추천 항목을 선택하면 해당 탭으로 이동합니다. 웹 검색을 꺼도 사용할 수 있습니다.',
      '允许访问 Chrome 标签页后，TrueFav 会在本设备上匹配标题和网址，不包括无痕标签页。选择建议即可切换到相应标签页。关闭网页搜索后仍可使用。',
      '允許存取 Chrome 分頁後，TrueFav 會在這部裝置上比對標題與網址，不包含無痕分頁。選取建議即可切換至該分頁。關閉網頁搜尋後仍可使用。',
    ],
  'Show search suggestions on new tabs': [
    '새 탭에 검색 추천 표시',
    '在新标签页显示搜索建议',
    '在新分頁顯示搜尋建議',
  ],
  'On for new installations. TrueFav New Tab 1.1.0 or later receives titles and URLs of suggested saved links. Open tabs and Chrome history (1.2.1 or later) are included only if you allow each source. Tab suggestions include the ID needed to switch tabs. Incognito tabs are excluded.':
    [
      '새로 설치하면 켜져 있습니다. TrueFav New Tab 1.1.0 이상에 저장한 링크 중 추천하는 항목의 제목과 URL을 전달합니다. 열린 탭과 Chrome 방문 기록(1.2.1 이상)은 각각 허용한 경우에만 추천에 포함합니다. 탭을 전환하는 데 필요한 탭 ID도 함께 전달합니다. 시크릿 탭은 제외됩니다.',
      '全新安装时默认开启。TrueFav New Tab 1.1.0 或更高版本会收到推荐的已保存链接的标题和网址。只有分别获得许可后，建议中才会包含已打开的标签页和 Chrome 浏览记录（1.2.1 或更高版本）。标签页建议还包含切换所需的标签页 ID。无痕标签页除外。',
      '全新安裝時預設開啟。TrueFav New Tab 1.1.0 或更新版本會收到建議的已儲存連結標題和網址。只有個別取得許可後，建議中才會包含已開啟的分頁和 Chrome 瀏覽記錄（1.2.1 或更新版本）。分頁建議也包含切換所需的分頁 ID。無痕分頁除外。',
    ],
  'Keyboard shortcut · {0}': ['키보드 단축키 · {0}', '键盘快捷键 · {0}', '鍵盤快速鍵 · {0}'],
  'No keyboard shortcut assigned': ['단축키가 지정되지 않음', '尚未分配快捷键', '尚未指派快速鍵'],
  'Change shortcut': ['단축키 변경', '更改快捷键', '變更快速鍵'],
  'In Chrome, choose a shortcut for “{0}”.': [
    'Chrome에서 ‘{0}’에 사용할 단축키를 지정하세요.',
    '请在 Chrome 中为“{0}”设置所需的快捷键。',
    '請在 Chrome 中為「{0}」設定想使用的快速鍵。',
  ],
  'In Chrome, assign a shortcut to “{0}”. We recommend Alt+Shift+F.': [
    'Chrome에서 ‘{0}’에 단축키를 지정하세요. Alt+Shift+F를 권장합니다.',
    '请在 Chrome 中为“{0}”分配快捷键。建议使用 Alt+Shift+F。',
    '請在 Chrome 中為「{0}」指派快速鍵。建議使用 Alt+Shift+F。',
  ],
  'Couldn’t open settings. Enter chrome://extensions/shortcuts in Chrome’s address bar to change the TrueFav shortcut.':
    [
      '설정을 열지 못했습니다. Chrome 주소창에 chrome://extensions/shortcuts 를 입력하고 TrueFav 단축키를 변경하세요.',
      '无法打开设置。请在 Chrome 地址栏中输入 chrome://extensions/shortcuts，然后更改 TrueFav 快捷键。',
      '無法開啟設定。請在 Chrome 網址列輸入 chrome://extensions/shortcuts，然後變更 TrueFav 快速鍵。',
    ],
  'Check the shortcut at chrome://extensions/shortcuts.': [
    'chrome://extensions/shortcuts 에서 단축키를 확인할 수 있습니다.',
    '可在 chrome://extensions/shortcuts 查看快捷键。',
    '可在 chrome://extensions/shortcuts 查看快速鍵。',
  ],
  'Open tab suggestions stay off without access to tabs.': [
    '탭 접근 권한이 없어 열린 탭 추천은 꺼진 상태로 유지됩니다.',
    '未获得标签页访问权限，已打开的标签页不会出现在建议中。',
    '未取得分頁存取權限，已開啟的分頁不會出現在建議中。',
  ],
  'Open tab suggestions are off, but Chrome still allows access to tabs.': [
    '열린 탭 추천은 꺼졌지만 Chrome의 탭 접근 권한은 유지됩니다.',
    '标签页建议已关闭，但 Chrome 仍允许访问标签页。',
    '分頁建議已關閉，但 Chrome 仍允許存取分頁。',
  ],
  'Couldn’t verify quick search settings. Reopen settings.': [
    '빠른 검색 설정을 확인할 수 없습니다. 설정을 다시 여세요.',
    '无法确认快速搜索设置。请重新打开设置。',
    '無法確認快速搜尋設定。請重新開啟設定。',
  ],
  'Couldn’t change the setting. Check its current state.': [
    '설정을 변경하지 못했습니다. 현재 상태를 확인하세요.',
    '无法更改设置。请检查当前状态。',
    '無法變更設定。請確認目前的狀態。',
  ],
  Search: ['검색', '搜索', '搜尋'],
  'Edit card': ['카드 편집', '编辑卡片', '編輯卡片'],
  'Close the editor in the library and try again.': [
    '라이브러리의 편집 창을 닫고 다시 시도하세요.',
    '请关闭收藏库中的编辑窗口后重试。',
    '請關閉收藏庫中的編輯視窗後再試一次。',
  ],
  'Check the library for the save result.': [
    '라이브러리에서 저장 결과를 확인하세요.',
    '请在收藏库中查看保存结果。',
    '請在收藏庫中查看儲存結果。',
  ],
  'Outside the current view.': [
    '현재 목록에는 표시되지 않습니다.',
    '不在当前显示范围内。',
    '不在目前顯示範圍內。',
  ],
  'Save cancelled.': ['저장을 취소했습니다.', '已取消保存。', '已取消儲存。'],
  'Compact tag view': ['태그 중심의 간단한 보기', '以标签为主的紧凑视图', '以標籤為主的精簡檢視'],
  'You can pin up to 50 links.': [
    '링크는 50개까지 고정할 수 있습니다.',
    '最多可以置顶 50 个链接。',
    '最多可以釘選 50 個連結。',
  ],
  'Find a tag': ['태그 찾기', '查找标签', '尋找標籤'],
  'Open a saved search in the library': [
    '라이브러리에서 저장한 검색 열기',
    '在收藏库中打开已保存的搜索',
    '在收藏庫中開啟已儲存的搜尋',
  ],
  'Browse by tag': ['태그로 찾기', '按标签查找', '依標籤尋找'],
  'Show pinned cards in the sidebar': [
    '사이드바에 고정한 카드 표시',
    '在侧边栏显示置顶卡片',
    '在側邊欄顯示釘選的卡片',
  ],
  'Show pinned cards on new tabs': [
    '새 탭에 고정한 카드 표시',
    '在新标签页显示置顶卡片',
    '在新分頁顯示釘選的卡片',
  ],
  'Show pinned links and notes first. Change their order in the library.': [
    '고정한 링크와 메모를 맨 위에 표시합니다. 목록에서 순서를 변경할 수 있습니다.',
    '优先显示置顶的链接和笔记。可在收藏库中调整顺序。',
    '優先顯示釘選的連結與筆記。可在收藏庫中調整順序。',
  ],
  'Only pins from Main are shown. The companion receives titles and link URLs or a reference for opening a note. Note contents and files stay private. Notes require TrueFav New Tab 1.1.3 or later.':
    [
      '메인에 고정한 항목만 표시합니다. 보조 확장 프로그램에는 제목과 링크 URL 또는 메모를 열기 위한 식별 정보만 전달하며, 메모 본문과 파일은 전달하지 않습니다. 메모를 보려면 TrueFav New Tab 1.1.3 이상이 필요합니다.',
      '仅显示主收藏库中的置顶项。配套扩展只会收到标题以及链接网址或用于打开笔记的标识，不会收到笔记正文和文件。显示笔记需要 TrueFav New Tab 1.1.3 或更高版本。',
      '只顯示主收藏庫中的釘選項目。配套擴充功能只會收到標題，以及連結網址或用於開啟筆記的識別資訊，不會收到筆記內文與檔案。顯示筆記需要 TrueFav New Tab 1.1.3 或更新版本。',
    ],
  'To see pins, enable new tab display under Sidebar in TrueFav’s advanced settings.': [
    'TrueFav 고급 설정의 사이드바에서 새 탭에 고정한 카드 표시를 켜세요.',
    '请在 TrueFav 高级设置的侧边栏选项中启用在新标签页显示置顶卡片。',
    '請在 TrueFav 進階設定的側邊欄選項中啟用在新分頁顯示釘選的卡片。',
  ],
  'Only previously pinned links are shown. To include notes, allow them under Sidebar in TrueFav’s advanced settings.':
    [
      '기존에 고정한 링크만 표시합니다. 메모도 포함하려면 TrueFav 고급 설정의 사이드바에서 허용하세요.',
      '仅显示之前置顶的链接。要显示笔记，请在 TrueFav 高级设置的侧边栏选项中允许。',
      '只顯示先前釘選的連結。若要顯示筆記，請在 TrueFav 進階設定的側邊欄選項中允許。',
    ],
  'Pinned cards': ['고정한 카드', '置顶卡片', '釘選的卡片'],
  'Pin links or notes in your main library or sidebar to see them here.': [
    '메인 목록이나 사이드바에서 링크나 메모를 고정하면 여기에 표시됩니다.',
    '在主收藏库或侧边栏中置顶链接或笔记后，会显示在这里。',
    '在主收藏庫或側邊欄釘選連結或筆記後，會顯示在這裡。',
  ],
  'Use TrueFav on new tabs': ['새 탭에서 TrueFav 사용', '在新标签页使用 TrueFav', '在新分頁使用 TrueFav'],
  'Install the separate TrueFav New Tab extension to open or search your library from new tabs. Disable it in Chrome’s extension manager to restore your previous page.':
    [
      '별도 확장 프로그램 TrueFav New Tab을 설치하면 새 탭에서 라이브러리를 열거나 검색할 수 있습니다. 이전 화면으로 돌아가려면 Chrome의 확장 프로그램 관리에서 이 확장 프로그램을 끄세요.',
      '安装独立扩展程序 TrueFav New Tab，即可从新标签页打开或搜索收藏库。在 Chrome 扩展程序管理中停用它即可恢复之前的页面。',
      '安裝獨立擴充功能 TrueFav New Tab，即可在新分頁開啟或搜尋收藏庫。在 Chrome 擴充功能管理中停用它即可恢復原本的頁面。',
    ],
  'Extension to use': ['사용할 확장 프로그램', '使用的扩展程序', '使用的擴充功能'],
  'Search saved cards': ['저장된 카드 검색', '搜索已保存的卡片', '搜尋已儲存的卡片'],
  'Enable a compatible TrueFav extension and reopen this tab.': [
    '호환되는 TrueFav 확장 프로그램을 켜고 탭을 다시 여세요.',
    '请启用兼容的 TrueFav 扩展程序，然后重新打开此标签页。',
    '請啟用相容的 TrueFav 擴充功能，然後重新開啟此分頁。',
  ],
  'Side panel': ['측면 패널', '侧边栏', '側邊面板'],
  'Show site icons': ['사이트 아이콘 표시', '显示网站图标', '顯示網站圖示'],
  'TrueFav loads icons for visible cards. Saved sites and any sites they redirect to can see your IP address and the request time. Page paths and search terms are not sent.':
    [
      '화면에 보이는 카드의 아이콘을 저장한 사이트에서 직접 가져옵니다. 저장한 사이트와 리디렉션 대상에 IP 주소와 접속 시각이 알려집니다. 저장한 페이지의 경로나 검색어는 보내지 않습니다.',
      '直接从所收藏的网站加载屏幕上可见卡片的图标。网站及其重定向目标可以看到你的 IP 地址和访问时间，但不会收到页面路径或搜索词。',
      '直接從收藏的網站載入畫面上可見卡片的圖示。網站及其重新導向的目的地可以看到你的 IP 位址和連線時間，但不會收到網頁路徑或搜尋詞。',
    ],
  'No icons are requested until you apply your selection. You can change this later in Advanced settings.': [
    '선택을 적용하기 전에는 아이콘을 요청하지 않습니다. 나중에 고급 설정에서 변경할 수 있습니다.',
    '应用选择前不会请求图标。之后可在高级设置中修改。',
    '套用選擇前不會要求圖示。之後可在進階設定中變更。',
  ],
  'Could not save settings.': ['설정을 저장하지 못했습니다.', '无法保存设置。', '無法儲存設定。'],
  'Apply selection to ask Chrome for permission to show icons from this device in your library and sidebar.':
    [
      '선택 사항을 적용하면 Chrome에 권한을 요청하여 이 기기의 아이콘을 목록과 사이드바에 표시합니다.',
      '应用选择时将请求 Chrome 授权，在收藏列表和侧边栏中显示本机的图标。',
      '套用選擇時會向 Chrome 要求權限，在收藏清單和側邊欄中顯示本機的圖示。',
    ],
  'Permission was denied. Uncheck any options you don’t need or try again.': [
    '권한이 거부되었습니다. 필요 없는 항목의 선택을 해제하거나 다시 시도하세요.',
    '未获得授权。请取消勾选不需要的选项或重试。',
    '未取得權限。請取消勾選不需要的選項或再試一次。',
  ],
  'Open from other extensions': ['다른 확장 프로그램에서 열기', '从其他扩展程序打开', '從其他擴充功能開啟'],
  'Allowed ({0})': ['허용 {0}개', '已允许 {0} 个', '已允許 {0} 個'],
  'Only add trusted extensions that support TrueFav. They can open the sidebar in tabs TrueFav can access. They won’t receive your saved cards.':
    [
      'TrueFav 연동을 지원하는 신뢰할 수 있는 확장 프로그램만 추가하세요. 허용한 확장 프로그램은 TrueFav가 접근할 수 있는 탭에서 사이드바를 열 수 있습니다. 저장한 카드 정보는 전달되지 않습니다.',
      '请只添加你信任且支持调用 TrueFav 的扩展程序。获准的扩展程序可以在 TrueFav 有权访问的标签页中打开侧边栏。TrueFav 不会向它们提供你保存的卡片信息。',
      '請只新增你信任且支援呼叫 TrueFav 的擴充功能。獲准的擴充功能可以在 TrueFav 有權存取的分頁中開啟側邊欄。TrueFav 不會將你儲存的卡片資訊提供給這些擴充功能。',
    ],
  'Open the extension’s Details at chrome://extensions and copy the 32 letters after “id=” in the address bar.':
    [
      'chrome://extensions 에서 해당 확장 프로그램의 세부정보를 열고 주소 표시줄에서 “id=” 뒤에 있는 영문자 32개를 복사하세요.',
      '在 chrome://extensions 中打开目标扩展程序的“详细信息”，复制地址栏中“id=”后面的 32 个字母。',
      '在 chrome://extensions 開啟該擴充功能的「詳細資料」，複製網址列中「id=」後面的 32 個英文字母。',
    ],
  'Extension ID': ['확장 프로그램 ID', '扩展程序 ID', '擴充功能 ID'],
  'Add and allow': ['추가 및 허용', '添加并允许', '新增並允許'],
  'Revoke access': ['허용 취소', '撤销授权', '撤銷授權'],
  'Revoke access for extension {0}': [
    '확장 프로그램 {0}의 허용 취소',
    '撤销对扩展程序 {0} 的授权',
    '撤銷對擴充功能 {0} 的授權',
  ],
  'Enter a 32-letter ID using only a through p.': [
    'a부터 p까지의 영문자 32개로 된 ID를 입력하세요.',
    '请输入由 a 到 p 之间的 32 个英文字母组成的 ID。',
    '請輸入由 a 到 p 之間的 32 個英文字母組成的 ID。',
  ],
  'This extension is already allowed.': [
    '이미 허용한 확장 프로그램입니다.',
    '此扩展程序已获授权。',
    '此擴充功能已獲授權。',
  ],
  'This extension ID can’t be added.': [
    '이 확장 프로그램 ID는 추가할 수 없습니다.',
    '无法添加此扩展程序 ID。',
    '無法新增這個擴充功能 ID。',
  ],
  'The library and sidebar use icons from Chrome on this device. TrueFav does not contact external sites for icons or store them.':
    [
      '목록과 사이드바에서 이 기기의 Chrome에 있는 아이콘을 사용합니다. TrueFav는 아이콘을 가져오기 위해 외부 사이트에 접속하거나 아이콘을 저장하지 않습니다.',
      '收藏列表和侧边栏使用本机 Chrome 中的图标。TrueFav 不会访问外部网站获取图标，也不会保存图标。',
      '收藏清單和側邊欄使用本機 Chrome 中的圖示。TrueFav 不會連線至外部網站取得圖示，也不會儲存圖示。',
    ],
  'Site icons remain off.': [
    '사이트 아이콘은 꺼진 상태로 유지됩니다.',
    '网站图标仍处于关闭状态。',
    '網站圖示仍為關閉狀態。',
  ],
  'Couldn’t revoke icon access. Try again.': [
    '아이콘 접근 권한을 취소하지 못했습니다. 다시 시도하세요.',
    '无法撤销访问图标的权限。请重试。',
    '無法撤銷存取圖示的權限。請再試一次。',
  ],
  'Couldn’t check icon access. Reopen settings.': [
    '아이콘 접근 권한을 확인하지 못했습니다. 설정을 다시 여세요.',
    '无法检查访问图标的权限。请重新打开设置。',
    '無法檢查存取圖示的權限。請重新開啟設定。',
  ],
  Sidebar: ['사이드바', '侧边栏', '側邊欄'],
  'Toolbar icon': ['도구 모음 아이콘', '工具栏图标', '工具列圖示'],
  'TrueFav library': ['TrueFav 라이브러리', 'TrueFav 收藏库', 'TrueFav 收藏庫'],
  'Open your saved cards directly.': [
    '저장한 카드 목록을 바로 엽니다.',
    '直接打开保存的卡片列表。',
    '直接開啟已儲存的卡片清單。',
  ],
  'In-page sidebar': ['페이지 내 사이드바', '页内侧边栏', '頁面內側邊欄'],
  'Resize sidebar': ['사이드바 너비 조절', '调整侧边栏宽度', '調整側邊欄寬度'],
  'Close sidebar in all tabs': [
    '모든 탭에서 사이드바 닫기',
    '关闭所有标签页中的侧边栏',
    '關閉所有分頁中的側邊欄',
  ],
  'Overlays the right side of the page. Drag the left edge to resize it.': [
    '페이지 오른쪽에 겹쳐서 표시됩니다. 왼쪽 가장자리를 드래그하면 너비를 조절할 수 있습니다.',
    '叠加在页面右侧。拖动左边缘可调整宽度。',
    '疊加在網頁右側。拖曳左側邊緣即可調整寬度。',
  ],
  'Click the TrueFav toolbar icon to open the sidebar in all tabs TrueFav can access. Click again or use × to close it across this Chrome profile.':
    [
      '툴바의 TrueFav 아이콘을 누르면 접근이 허용된 모든 탭에서 사이드바가 열립니다. 아이콘을 다시 누르거나 ×를 누르면 이 Chrome 프로필의 모든 탭에서 닫힙니다.',
      '点击工具栏上的 TrueFav 图标，即可在允许访问的所有标签页中打开侧边栏。再次点击图标或点击「×」，即可在当前 Chrome 个人资料的所有标签页中关闭侧边栏。',
      '按一下工具列上的 TrueFav 圖示，即可在所有允許存取的分頁中開啟側邊欄。再按一下圖示或按「×」，即可在目前 Chrome 設定檔的所有分頁中關閉側邊欄。',
    ],
  'Auto-hide when the pointer leaves the sidebar': [
    '포인터가 사이드바를 벗어나면 자동으로 숨기기',
    '指针移出侧边栏后自动隐藏',
    '滑鼠游標移出側邊欄後自動隱藏',
  ],
  'After the delay, the sidebar hides only in that tab.': [
    '지정한 시간이 지나면 해당 탭에서만 사이드바가 숨겨집니다.',
    '经过设定的时间后，只会隐藏该标签页中的侧边栏。',
    '經過設定的時間後，只會隱藏該分頁中的側邊欄。',
  ],
  'Delay in seconds (1–{0})': [
    '숨기기 전 대기 시간(1~{0}초)',
    '隐藏前的等待时间（1–{0} 秒）',
    '隱藏前的等待時間（1–{0} 秒）',
  ],
  'Enter a whole number from 1 to {0}. The previous delay has been restored.': [
    '1~{0} 사이의 정수를 입력하세요. 이전 대기 시간으로 되돌렸습니다.',
    '请输入 1 到 {0} 之间的整数。已恢复之前的等待时间。',
    '請輸入 1 到 {0} 之間的整數。已還原先前的等待時間。',
  ],
  'Open the sidebar automatically on all sites': [
    '모든 사이트에서 사이드바 자동 열기',
    '在所有网站上自动打开侧边栏',
    '在所有網站上自動開啟側邊欄',
  ],
  'The sidebar opens when a supported page loads. Closing it manually pauses automatic display even on new pages until you reopen it from the toolbar. This requires permission to read and change data on all HTTP and HTTPS sites. Reload pages that are already open.':
    [
      '지원되는 페이지를 불러오면 사이드바가 열립니다. 직접 닫으면 도구 모음 아이콘으로 다시 열 때까지 새 페이지에서도 자동으로 열리지 않습니다. 모든 HTTP 및 HTTPS 사이트의 데이터를 읽고 변경할 수 있는 권한이 필요합니다. 이미 열려 있는 페이지는 새로고침하세요.',
      '加载支持的页面时会打开侧边栏。手动关闭后，即使打开新页面也不会自动显示，直到你通过工具栏图标重新打开侧边栏。需要获得读取和更改所有 HTTP 和 HTTPS 网站数据的权限。请刷新已打开的网页。',
      '載入支援的網頁時會開啟側邊欄。手動關閉後，即使開啟新網頁也不會自動顯示，直到你透過工具列圖示重新開啟側邊欄。需要讀取及變更所有 HTTP 和 HTTPS 網站資料的權限。請重新載入已開啟的網頁。',
    ],
  'Turning this off keeps Chrome’s permissions. To restrict access, go to Manage extensions → TrueFav → Details → Site access and choose On click. Other integrations may need permission again.':
    [
      '꺼도 Chrome에 부여한 권한은 유지됩니다. 권한을 제한하려면 확장 프로그램 관리 → TrueFav → 세부정보 → 사이트 액세스에서 클릭 시를 선택하세요. 다른 연동 기능을 사용할 때 권한이 다시 필요할 수 있습니다.',
      '关闭后 Chrome 仍会保留权限。要限制访问权限，请在管理扩展程序 → TrueFav → 详情 → 网站访问权限中选择「点击时」。使用其他集成功能时可能需要重新授权。',
      '關閉後 Chrome 仍會保留權限。若要限制存取權，請在管理擴充功能 → TrueFav → 詳細資料 → 網站存取權中選擇「點選時」。使用其他整合功能時可能需要重新授權。',
    ],
  'Couldn’t turn on automatic display. Allow access to all sites in Chrome.': [
    '자동 표시를 켤 수 없습니다. Chrome에서 모든 사이트에 대한 액세스를 허용하세요.',
    '无法启用自动显示。请在 Chrome 中允许访问所有网站。',
    '無法啟用自動顯示。請在 Chrome 中允許存取所有網站。',
  ],
  'Default view': ['기본 보기', '默认视图', '預設檢視'],
  'Links to show': ['표시할 링크', '要显示的链接', '要顯示的連結'],
  Bookmarks: ['북마크', '书签', '書籤'],
  'Social posts': ['SNS 게시물', '社交帖子', '社群貼文'],
  'All links': ['모든 링크', '全部链接', '全部連結'],
  'Personal tag': ['내 태그', '我的标签', '我的標籤'],
  'Social site': ['SNS 사이트', '社交网站', '社群網站'],
  'All social sites': ['모든 SNS 사이트', '所有社交网站', '所有社群網站'],
  'Couldn’t save side panel settings.': [
    '측면 패널 설정을 저장할 수 없습니다.',
    '无法保存侧边栏设置。',
    '無法儲存側邊面板設定。',
  ],
  'Open library': ['라이브러리 열기', '打开收藏库', '開啟收藏庫'],
  'Save this page': ['현재 페이지 저장', '保存当前页面', '儲存目前的網頁'],
  'Search saved links': ['저장한 링크 검색', '搜索已保存的链接', '搜尋已儲存的連結'],
  'Recent saves': ['최근 저장한 항목', '最近保存的内容', '最近儲存的項目'],
  'Search results': ['검색 결과', '搜索结果', '搜尋結果'],
  'No matching links': ['일치하는 링크가 없습니다', '没有匹配的链接', '沒有符合的連結'],
  'No bookmarks yet': ['아직 북마크가 없습니다', '还没有书签', '還沒有書籤'],
  'No social posts yet': ['아직 SNS 게시물이 없습니다', '还没有社交帖子', '還沒有社群貼文'],
  'No saved links yet': ['아직 저장한 링크가 없습니다', '还没有保存的链接', '還沒有儲存的連結'],
  'Social posts are listed separately.': [
    'SNS 게시물은 별도로 표시됩니다.',
    '社交帖子会单独列出。',
    '社群貼文會另行列出。',
  ],
  'Couldn’t load links.': ['링크를 불러올 수 없습니다.', '无法加载链接。', '無法載入連結。'],
  'Couldn’t open the library.': ['라이브러리를 열 수 없습니다.', '无法打开收藏库。', '無法開啟收藏庫。'],
  'To save this page, right-click it and choose TrueFav, or click the TrueFav toolbar icon with the panel shortcut enabled.':
    [
      '이 페이지를 저장하려면 페이지를 마우스 오른쪽 버튼으로 클릭하고 TrueFav를 선택하세요. 도구 모음 아이콘으로 측면 패널을 열도록 설정했다면 TrueFav 아이콘을 클릭해도 됩니다.',
      '要保存当前页面，请在页面上点击鼠标右键，选择 TrueFav。如果已设置为点击工具栏图标打开侧边栏，也可以点击工具栏上的 TrueFav 图标。',
      '若要儲存目前的網頁，請在網頁上按滑鼠右鍵，選擇 TrueFav。如果已設定為按一下工具列圖示開啟側邊面板，也可以按一下工具列上的 TrueFav 圖示。',
    ],
  'Check the confirmation window to finish saving.': [
    '확인 창에서 저장을 완료하세요.',
    '请在确认窗口中完成保存。',
    '請在確認視窗中完成儲存。',
  ],
  'Saved to social posts.': ['SNS 게시물에 저장했습니다.', '已保存到社交帖子。', '已儲存至社群貼文。'],
  'Link saved.': ['링크를 저장했습니다.', '链接已保存。', '已儲存連結。'],
  'Only the link was saved.': ['링크만 저장했습니다.', '仅保存了链接。', '只儲存了連結。'],
  'Use these filters by default': [
    '이 필터를 기본값으로 사용',
    '将这些筛选条件设为默认值',
    '將這些篩選條件設為預設值',
  ],
  'Default filters saved.': ['기본 필터를 저장했습니다.', '默认筛选条件已保存。', '已儲存預設篩選條件。'],
  Filters: ['필터', '筛选条件', '篩選條件'],
  'Couldn’t save this page.': [
    '현재 페이지를 저장할 수 없습니다.',
    '无法保存当前页面。',
    '無法儲存目前的網頁。',
  ],
  'Note formatting': ['메모 서식', '笔记格式', '筆記格式'],
  Heading: ['제목', '标题', '標題'],
  Bold: ['굵게', '加粗', '粗體'],
  Italic: ['기울임꼴', '斜体', '斜體'],
  'Insert link': ['링크 삽입', '插入链接', '插入連結'],
  'Link text': ['링크 텍스트', '链接文字', '連結文字'],
  'Bulleted list': ['글머리 기호 목록', '无序列表', '項目符號清單'],
  'Numbered list': ['번호 매기기 목록', '有序列表', '編號清單'],
  Checklist: ['체크리스트', '核对清单', '核取清單'],
  'Code formatting': ['코드 서식', '代码格式', '程式碼格式'],
  'Notes can contain up to 100,000 characters.': [
    '메모는 최대 100,000자까지 입력할 수 있습니다.',
    '笔记最多可输入 100,000 个字符。',
    '筆記最多可輸入 100,000 個字元。',
  ],
  'Select one line without square brackets for the link text.': [
    '링크 텍스트는 대괄호가 없는 한 줄을 선택하세요.',
    '请选择不含方括号的单行文本作为链接文字。',
    '請選取不含方括號的單行文字作為連結文字。',
  ],
};
