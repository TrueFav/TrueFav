# TrueFav

[English](README.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md)

**忘了在哪儿看过？凭记得的几个字就能找回来。**

用 TrueFav 把社交平台的帖子、网页文章、云端文件链接和自己的笔记收在一起。看到感兴趣的内容就先保存，打标签、整理都可以留到以后。在浏览器里保存和搜索，无需注册账号。

**[打开网页版](https://truefav.github.io/)** · **[添加至 Chrome](https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=zh-CN&utm_source=github&utm_medium=referral&utm_campaign=chrome_extension)** · **[参加 Android 版测试](https://truefav.github.io/about/zh-CN/#android-test)** · [三步体验](https://truefav.github.io/index.html?demo=1&tour=1&lang=zh-CN) · [了解 TrueFav](https://truefav.github.io/about/zh-CN/) · [使用指南](https://truefav.github.io/guide/zh-CN/)

> 我们正在招募 Android 版封闭式测试人员。请用同一个 Google 账号加入 Google 群组，在 Google Play 上确认参加测试，然后安装应用。希望你能连续参加至少 14 天，并告诉我们你的使用感受。

- **TrueFav 官方服务器不保存卡片和笔记的内容。** 这些内容保存在本机浏览器中。开启同步后，浏览器会直接将它们发送到你自己的云端存储空间。
- **即使官方服务停止，仍可阅读保存的内容。** 提前导出[离线阅读 HTML](docs/continuity.md)，就能在浏览器中搜索笔记和文章，查看附加的图片。还可从中提取用于恢复的 JSONL 文件。
- **任何人都可以接手开发。** TrueFav 的原创代码以 [MIT 许可证](LICENSE.txt)开源，允许修改和再分发。

那家能坐在窗边安静看书的咖啡馆叫什么来着？在演示中保存一家虚构的咖啡馆，搜“**窗边**”就能找到它。还可以看看 AI 如何从你收藏的店里发现你的偏好。24 张示例卡片不会进入你的收藏库。回答是预先写好的，演示不会向 AI 发送数据。

[30 秒了解 TrueFav](https://truefav.github.io/videos/zh-CN/) · 在 YouTube 上观看[英语视频](https://youtu.be/fPPxbu9TdSM)或[日语视频](https://youtu.be/g6xLjA_367w)。

**[手机与电脑之间的 7 种用法](https://truefav.github.io/guide/zh-CN/#use-cases)**

回家路上查看今天的笔记。地铁上收藏的文章，周末在家用电脑慢慢读。 两台设备同步到同一 Google Drive 或 Dropbox 账号后，在外用手机，在家用电脑，都能打开同一个收藏库。

![TrueFav 简体中文演示中以卡片展示的帖子、文章和笔记](web/about/zh-CN/gallery.png)

## 随手保存，想用时再找

- **[网页版](https://truefav.github.io/guide/zh-CN/#save)**　在“添加网址”里粘贴链接。没有链接的想法可以用“添加笔记”记下来。还可以[从手机分享](https://truefav.github.io/guide/zh-CN/#mobile)或[保存文件链接](https://truefav.github.io/guide/zh-CN/#files)。
- **[Chrome 扩展](https://truefav.github.io/guide/zh-CN/#chrome)**　右键点击网页即可保存。在[社交网站关联](https://truefav.github.io/guide/zh-CN/#social)中，可选择在 X 上点赞或添加书签时保存帖子。
- **[Chrome 页内侧边栏](https://truefav.github.io/guide/zh-CN/#side-panel)**　从 0.20.1 起，点击工具栏图标即可查找已保存的链接，同时保留网页原有宽度。拖动左边缘可调整侧边栏宽度。在“高级设置 → 侧边栏”中还可以设置多久后自动隐藏。获得你的许可后，还能显示 Chrome 中的网站图标。手动关闭会影响同一 Chrome 个人资料下的所有标签页。自动隐藏只影响当前页面。
- **[快速搜索](https://truefav.github.io/guide/zh-CN/#quick-search)**　在 Chrome 中，可通过侧边栏、中央搜索框或地址栏的 <code>tf</code> + Tab 打开已保存的链接。全新安装主扩展程序 0.21.5 时，默认启用网页搜索和 [TrueFav New Tab 1.1.3](https://truefav.github.io/guide/zh-CN/#new-tab) 中的已保存链接建议。已打开的标签页建议默认关闭。更新时保留原有设置。
- **视频缩略图**　通过扩展保存 YouTube 或 Niconico 视频播放页时，只有在确认图片与视频匹配后，才会记录图片网址。手动添加的图片优先显示，也可以编辑卡片来移除缩略图。
- **[用 Markdown 写笔记](https://truefav.github.io/guide/zh-CN/#search)**　独立笔记和卡片备注都支持标题、表格和清单。可以在输入框下方的预览区编辑表格、粘贴从 Excel 复制的单元格，也可以把笔记和附图一起导出为 ZIP 文件。
- **[从其他应用导入](https://truefav.github.io/migrate/zh-CN/)**　可从浏览器书签（HTML）、Evernote 笔记（ENEX）以及 Google Keep 笔记和清单中选择要导入的内容。也支持 Raindrop.io 和 Pocket 的 CSV、Obsidian 和 Notion 的 Markdown 文件。还可以直接从 TrueFav 的离线阅读 HTML 文件还原。

**0.20.0 新功能**

- **防止重复保存链接**　粘贴通过 X 关联功能保存过的帖子链接，或已保存的 YouTube 视频的短链接时，TrueFav 会提示你打开已有卡片。指向特定播放时间的链接仍可单独保存。
- **[导入链接和撤销导入](https://truefav.github.io/guide/zh-CN/#migration)**　可以从 Notion 数据库 CSV 或 Hatena Bookmark 导出的 HTML 中选择链接。导入所选条目后，点击“撤销上次导入”，只会将本次新增且未经修改的卡片移入回收站。请在刷新当前标签页或开始下一次导入前操作。
- **[TrueFav New Tab 1.1.3](https://truefav.github.io/guide/zh-CN/#new-tab)**　这是一款可选的独立扩展程序。与 TrueFav 的 Chrome 主扩展程序 0.20.0 或更高版本一起启用后，新标签页会变为 TrueFav 搜索页面。置顶链接默认隐藏。若要显示，请前往主扩展程序的“高级设置 → 侧边栏”（0.20.0 为“常规 → 侧边栏”）。

你可以在标题、作者、已保存的帖子内容、扩展已获取的文章正文和笔记中[搜索](https://truefav.github.io/guide/zh-CN/#search)。也可以事后加上标签，按标签筛选。

首次打开 Chrome 扩展程序时，可以选择使用方式。“以书签为主”会关闭包括 X 在内的所有社交网站的自动保存。“以社交帖子为主”和“两者都用”默认只启用 X。之后可以在设置中更改。

**网页版和扩展分别保存卡片。** 在同一 Chrome 个人资料中，可以将官方网页版的卡片一次性复制到商店版扩展，也可以用同一个云端账号[同步两个收藏库](https://truefav.github.io/guide/zh-CN/#sync)。双方版本均为 0.19.2 或更高时，还可以选择默认打开哪个收藏库。这个选择不会移动卡片。

## 在手机和其他设备上使用同一批卡片

如果还想在手机或其他电脑上使用，建议[通过 Google 云端硬盘或 Dropbox 同步](https://truefav.github.io/guide/zh-CN/#sync)。同步默认关闭。即使电脑损坏，在新设备上连接同一个账号就能恢复已同步的卡片。

**删除操作也会双向同步。** 首次同步或更新前，请为每个收藏库[导出 JSONL 备份](https://truefav.github.io/guide/zh-CN/#backup)，存放在其他位置。文件链接对应的原文件请另行保管。显示预览时，浏览器可能在保存前就访问外部网站。

## 用自己选的卡片向 AI 提问

连接 TrueFav MCP（模型上下文协议）后，即使开始新对话，AI 也能搜索你共享的卡片。比如，选几张带有“咖啡馆”标签的卡片共享给 AI，然后这样问。

> 我收藏的咖啡馆有哪些共同点？下次想找家适合看书的店，我可以留意哪两个条件？请分别附上你参考的卡片链接。

**默认不与 AI 共享数据。** 建议先给一张不含敏感信息的卡片加上专用标签，在“设置与数据管理 → AI 连接”中选中该标签。打开卡片编辑页的“此卡片的 AI 共享范围”，即可预览共享内容。

- **[通过云端连接 ChatGPT 或 Claude](https://truefav.github.io/guide/zh-CN/#cloud-mcp)**　搜索用的副本保存在你自己的 Google 云端硬盘或 Dropbox 里。自上次成功更新起，默认可搜索 7 天，电脑关机后也能用。新建官方服务器连接时还可以选择 30 天或 90 天。官方服务器会临时处理共享内容，保留连接所需的凭据、有效期和验证信息，不保存卡片和笔记的内容。
- **[在电脑上连接 Codex 或 Claude Desktop](https://truefav.github.io/guide/zh-CN/#mcp)**　按标签选出卡片，导出到专用文件，再让[本地 MCP 服务器](mcp/README.md)读取这个文件。建议先用只读模式。AI 应用仍可能把搜索结果发送给服务提供商。

**连接的 AI 可以读取共享范围内的所有卡片。** 如果选择“所有卡片”，没有标签的卡片和今后保存的卡片也在共享范围内。笔记和文件卡片可以分别选择是否共享。要在云端共享已获取的文章正文，需启用[分文件存储](https://truefav.github.io/guide/zh-CN/#split)并单独授权。云端 AI 连接不传送附件图片或原文件。即使断开连接，已读取的内容也可能留在聊天记录中。

共享范围内的 pixiv 作品在逐件授权前，AI 只能收到原网址和基本信息。phixiv 查看链接和第一张图片网址需要在云端和电脑上分别授权。

可以请 AI 把对话要点整理成笔记。对于已授权的云端写入操作，设置共享的设备会在打开列表或同步时[自动应用更改](https://truefav.github.io/guide/zh-CN/#ai-auto-apply)。只有笔记仍与 AI 读取的版本一致时，系统才会自动替换正文。Android 还可单独开启后台更新。

[常见问题](https://truefav.github.io/about/zh-CN/#faq) · [离线指南（日语）](docs/start.md) · [支持的浏览器（日语）](docs/browsers.md)

<!-- source-only -->

## 从源码运行

此源代码对应 TrueFav **0.26.2**。Chrome 主扩展程序和 TrueFav New Tab 分别接受审核，发布时间可能不同。迁移后要释放网页版占用的空间，双方版本均须为 0.19.4 或更高。详见[如何查看当前版本](https://truefav.github.io/guide/zh-CN/#version) · [更新日志](CHANGELOG.md)。

请使用 Node.js 22.18 或更高版本，在项目根目录运行以下命令。在本地保存和搜索时，连接设置可以留空。

```sh
npm run setup:config
npm ci
npm run dev
```

在显示的网址末尾加上 `?demo=1&tour=1&lang=zh-CN`。直接浏览示例可使用 `?demo=1`。切换演示语言不会更改已保存的语言偏好。

运行 `npm run build` 后，在 [Chrome 中加载 `dist` 文件夹](docs/guide.md#chromeに読み込む)。要同时构建网页版，请运行 `npm run build:web`。要执行完整检查，请运行 `npm run verify`。

日语开发文档　[开发环境](docs/development.md) · [添加社交网站关联](docs/integrations.md) · [添加导入来源](docs/migrations.md) · [添加功能](docs/features.md) · [部署云端 MCP 服务器](remote/README.md) · [发布流程](docs/release.md)

## 反馈问题和建议

[报告问题](https://github.com/TrueFav/TrueFav/issues/new?template=bug_report.yml) · [建议新功能](https://github.com/TrueFav/TrueFav/issues/new?template=feature_request.yml)

提交的内容会公开显示。请使用虚构数据说明问题，不要附上个人信息、授权码、共享链接或备份。

<!-- /source-only -->

- **即使官方服务停止，仍可阅读保存的内容。** 提前导出[离线阅读 HTML](docs/continuity.md)，就能在浏览器中搜索笔记和文章，查看附加的图片。还可从中提取用于恢复的 JSONL 文件。
