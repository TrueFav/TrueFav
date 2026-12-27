# TrueFav

[English](README.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md)

**어디서 봤는지 잊어도 기억나는 단어로 다시 찾을 수 있어요.**

TrueFav에 SNS 게시물, 웹 문서, 클라우드 파일 링크와 내 메모를 한곳에 모아 보세요. 눈에 띄면 바로 저장하고 태그를 달거나 정리하는 일은 나중에 해도 됩니다. 브라우저에서 저장하고 검색할 때는 회원 가입이 필요 없습니다.

**[웹 앱 열기](https://truefav.github.io/)** · **[Chrome에 추가](https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=ko&utm_source=github&utm_medium=referral&utm_campaign=chrome_extension)** · **[Android 테스트 참여하기](https://truefav.github.io/about/ko/#android-test)** · [3단계로 체험하기](https://truefav.github.io/index.html?demo=1&tour=1&lang=ko) · [TrueFav 소개](https://truefav.github.io/about/ko/) · [사용 방법](https://truefav.github.io/guide/ko/)

> Android 비공개 테스트에 참여할 분을 찾습니다. Google Play에서 사용하는 계정으로 Google 그룹에 가입한 뒤 Google Play에서 테스트 참여를 확정하고 앱을 설치해 주세요. 14일 이상 연속으로 참여하고 사용 소감을 들려주세요.

- **TrueFav 공식 서버는 카드와 메모의 내용을 보관하지 않습니다.** 기기의 브라우저에 저장하며, 동기화를 켜면 브라우저에서 내 클라우드로 직접 보냅니다.
- **공식 서비스가 종료돼도 저장한 내용을 읽을 수 있습니다.** [오프라인 열람용 HTML](docs/continuity.md)을 미리 저장하면 브라우저에서 메모와 기사를 검색하고 첨부 이미지를 볼 수 있습니다. 복원용 JSONL도 추출할 수 있습니다.
- **누구나 개발을 이어갈 수 있습니다.** TrueFav가 직접 작성한 코드는 [MIT 라이선스](LICENSE.txt)로 공개되어 있어 수정하고 재배포할 수 있습니다.

창가에서 조용히 책을 읽을 수 있던 그 카페, 이름이 뭐였더라? 데모에서 가상의 카페를 저장한 뒤 ‘**창가**’로 검색해 보세요. 모아 둔 카페에서 AI가 어떤 취향을 읽어 내는지도 예시로 볼 수 있습니다. 예시 카드 24장은 내 라이브러리에 남지 않습니다. 답변은 미리 작성해 두었으며 AI에 데이터를 보내지 않습니다.

[30초로 보는 TrueFav](https://truefav.github.io/videos/ko/) · YouTube에서 보기　[영어](https://youtu.be/fPPxbu9TdSM) · [일본어](https://youtu.be/g6xLjA_367w)

**[스마트폰과 PC를 오가는 7가지 활용법](https://truefav.github.io/guide/ko/#use-cases)**

퇴근길에 오늘의 메모를 확인하고, 전철에서 저장한 글은 주말에 집에서 PC로 읽어 보세요. 같은 Google Drive나 Dropbox 계정에 두 기기를 동기화하면 집에서든 외출 중이든 같은 목록을 볼 수 있습니다.

![게시물과 웹 문서, 메모가 카드로 표시된 TrueFav 한국어 데모](web/about/ko/gallery.png)

## 일단 저장하고 나중에 찾기

- **[웹 앱](https://truefav.github.io/guide/ko/#save)** — ‘URL 추가’에 링크를 붙여 넣으세요. 링크가 없는 아이디어는 ‘메모 추가’로 남기세요. [스마트폰에서 공유](https://truefav.github.io/guide/ko/#mobile)하거나 [파일 링크를 저장](https://truefav.github.io/guide/ko/#files)할 수도 있습니다.
- **[Chrome 확장 프로그램](https://truefav.github.io/guide/ko/#chrome)** — 페이지에서 마우스 오른쪽 버튼을 눌러 저장하세요. [SNS 연동](https://truefav.github.io/guide/ko/#social)에서 X 게시물에 좋아요를 누르거나 북마크할 때 저장하도록 설정할 수 있습니다.
- **[Chrome 페이지 내 사이드바](https://truefav.github.io/guide/ko/#side-panel)** — 0.20.1부터 도구 모음 아이콘을 누르면 페이지 너비를 그대로 유지하면서 저장한 링크를 찾을 수 있습니다. 왼쪽 가장자리를 드래그해 너비를 조절하세요. 고급 설정 → 사이드바에서 자동으로 숨기기까지 걸리는 시간을 설정할 수 있습니다. 권한을 허용하면 Chrome의 사이트 아이콘도 표시됩니다. 직접 닫으면 같은 Chrome 프로필의 모든 탭에서 닫힙니다. 자동 숨기기는 해당 페이지에만 적용됩니다.
- **[빠른 검색](https://truefav.github.io/guide/ko/#quick-search)** — Chrome에서 사이드바, 중앙 검색창 또는 주소창의 <code>tf</code> + Tab으로 저장한 링크를 열 수 있습니다. 본체 0.21.5를 새로 설치하면 웹 검색과 [TrueFav New Tab 1.1.3](https://truefav.github.io/guide/ko/#new-tab)의 저장한 링크 추천이 켜집니다. 열린 탭 추천은 기본적으로 꺼져 있습니다. 업데이트하면 기존 설정이 유지됩니다.
- **동영상 썸네일** — 확장 프로그램에서 YouTube나 니코니코 동영상 시청 페이지를 저장할 때 해당 동영상과 일치하는 이미지의 URL만 기록합니다. 직접 첨부한 이미지가 우선하며 카드 편집에서 썸네일을 제거할 수 있습니다.
- **[Markdown으로 메모 쓰기](https://truefav.github.io/guide/ko/#search)** — 단독 메모와 카드에 적는 메모 모두 제목, 표, 체크리스트를 지원합니다. 입력란 아래 미리보기에서 표를 편집하거나 Excel에서 복사한 셀을 붙여넣을 수 있습니다. 메모와 첨부 이미지는 하나의 ZIP 파일로 내보낼 수 있습니다.
- **[다른 앱에서 가져오기](https://truefav.github.io/migrate/ko/)** — 브라우저 북마크(HTML), Evernote 노트(ENEX), Google Keep 메모와 체크리스트에서 필요한 것만 가져올 수 있습니다. Raindrop.io와 Pocket의 CSV, Obsidian과 Notion의 Markdown 파일도 지원합니다. TrueFav의 오프라인 열람용 HTML에서도 바로 복원할 수 있습니다.

**0.20.0의 새 기능**

- **링크 중복 방지** — X 연동으로 저장한 게시물의 URL이나 이미 저장한 YouTube 동영상의 단축 URL을 붙여넣으면 기존 카드를 안내합니다. 특정 재생 시점으로 연결되는 링크는 따로 저장할 수 있습니다.
- **[링크 가져오기 및 실행 취소](https://truefav.github.io/guide/ko/#migration)** — Notion 데이터베이스 CSV나 하테나 북마크 HTML에서 원하는 링크를 선택할 수 있습니다. 선택한 항목을 가져온 뒤 **마지막 가져오기 실행 취소**를 누르면 이번에 추가한 카드 중 수정하지 않은 카드만 휴지통으로 이동합니다. 현재 탭을 새로고침하거나 다음 가져오기를 시작하기 전에 실행하세요.
- **[TrueFav New Tab 1.1.3](https://truefav.github.io/guide/ko/#new-tab)** — Chrome용 TrueFav 0.20.0 이상과 함께 이 별도 확장 프로그램을 켜면 새 탭이 TrueFav 검색 화면으로 바뀝니다. 고정 링크는 기본적으로 숨겨져 있습니다. 표시하려면 본체에서 고급 설정 → 사이드바(0.20.0은 일반 → 측면 패널)를 여세요.

제목, 작성자, 저장한 게시물 내용, 확장 프로그램이 가져온 글 본문과 내 메모에서 [검색](https://truefav.github.io/guide/ko/#search)할 수 있습니다. 나중에 태그를 추가해 결과를 좁힐 수도 있습니다.

Chrome 확장 프로그램을 처음 열 때 사용 방식을 선택하세요. **북마크 위주**를 선택하면 X를 포함한 모든 SNS의 자동 저장이 꺼집니다. **소셜 게시물 위주** 또는 **둘 다 사용**을 선택하면 처음에는 X만 켜져 있습니다. 나중에 SNS 연동 설정에서 바꿀 수 있습니다.

**웹 앱과 확장 프로그램은 카드를 따로 저장합니다.** 같은 Chrome 프로필에서 공식 웹 앱의 카드를 스토어 버전으로 한 번 복사하거나, 같은 클라우드 계정으로 [두 라이브러리를 동기화](https://truefav.github.io/guide/ko/#sync)하세요. 양쪽 모두 0.19.2 이상이면 기본 라이브러리를 선택할 수도 있습니다. 선택만으로 카드가 이동하지는 않습니다.

## 스마트폰과 다른 기기에서 같은 카드 사용하기

스마트폰이나 다른 PC에서도 이용하려면 [Google Drive 또는 Dropbox와 동기화](https://truefav.github.io/guide/ko/#sync)하는 것을 권장합니다. 동기화는 기본적으로 꺼져 있습니다. PC가 고장 나도 새 기기에서 같은 계정에 연결하면 동기화를 마친 카드를 복원할 수 있습니다.

**삭제한 내용도 양쪽에 반영됩니다.** 처음 동기화하거나 업데이트하기 전에 각 라이브러리를 [JSONL로 백업](https://truefav.github.io/guide/ko/#backup)해 별도의 장소에 보관하세요. 링크로 등록한 파일의 원본도 따로 보관하세요. 미리보기를 표시할 때 저장하기 전에도 외부 사이트에 접속할 수 있습니다.

## 내가 고른 카드로 AI에 질문하기

TrueFav MCP(Model Context Protocol)를 연결하면 새 대화에서도 AI가 내가 공유한 카드를 검색할 수 있습니다. 예를 들어 ‘카페’ 태그가 붙은 카드 몇 장을 공유하고 이렇게 물어보세요.

> 내가 저장한 카페에는 어떤 공통점이 있어? 다음에 책 읽을 카페를 고를 때 눈여겨볼 조건 두 가지를 알려 줘. 각각 어떤 카드를 참고했는지도 링크로 보여 줘.

**AI 공유는 기본적으로 꺼져 있습니다.** 민감한 정보가 없는 카드 한 장에 태그를 달고 **설정 → AI 연동**에서 해당 태그를 선택하세요. 편집 화면의 **이 카드의 AI 공유**에서 공유할 내용을 미리 볼 수 있습니다.

- **[클라우드로 ChatGPT 또는 Claude 연결하기](https://truefav.github.io/guide/ko/#cloud-mcp)** — 내 Google Drive나 Dropbox에 검색용 사본을 저장합니다. PC를 꺼도 마지막 업데이트에 성공한 뒤 7일간 검색할 수 있습니다. 공식 서버에 새로 연결할 때는 30일이나 90일도 선택할 수 있습니다. 공식 서버는 공유한 내용을 일시적으로 처리하고 연결에 필요한 인증 정보, 만료일, 검증 정보를 보관합니다. 카드와 메모의 내용은 저장하지 않습니다.
- **[내 PC에서 Codex 또는 Claude Desktop 연결하기](https://truefav.github.io/guide/ko/#mcp)** — 내 태그로 고른 카드를 전용 파일로 내보내고 [로컬 MCP 서버](mcp/README.md)에서 해당 파일을 읽도록 설정하세요. 처음에는 읽기 전용으로 사용해 보세요. AI 앱이 검색 결과를 서비스 제공업체에 보낼 수 있습니다.

**연결한 AI는 공유 범위에 있는 모든 카드를 가져올 수 있습니다.** ‘모든 카드’를 선택하면 태그가 없는 카드와 앞으로 저장할 카드도 포함됩니다. 메모와 파일 카드는 각각 공유 여부를 정할 수 있습니다. 이미 가져온 글 본문을 클라우드에서 공유하려면 [분할 저장](https://truefav.github.io/guide/ko/#split)을 선택한 뒤 별도로 허용해야 합니다. 클라우드 AI 연동에는 첨부 이미지나 원본 파일이 포함되지 않습니다. 연결을 끊은 뒤에도 검색 결과가 대화 기록에 남을 수 있습니다.

공유 대상인 pixiv 작품도 개별적으로 허용하기 전에는 원래 URL과 기본 정보만 전달합니다. phixiv 감상용 링크와 첫 번째 이미지 URL은 클라우드와 PC에서 각각 허용합니다.

AI에게 대화의 요점을 메모로 남겨 달라고 요청할 수 있습니다. 클라우드에서 쓰기를 허용한 작업은 공유를 설정한 기기에서 목록을 열거나 동기화할 때 [자동으로 반영됩니다](https://truefav.github.io/guide/ko/#ai-auto-apply). 본문을 자동으로 교체하려면 AI가 읽은 버전과 일치해야 합니다. Android에서는 백그라운드 반영을 별도로 켤 수 있습니다.

[자주 묻는 질문](https://truefav.github.io/about/ko/#faq) · [오프라인 가이드(일본어)](docs/start.md) · [지원 브라우저(일본어)](docs/browsers.md)

<!-- source-only -->

## 소스에서 실행하기

이 소스의 버전은 **0.27.1**입니다. Chrome 확장 프로그램 본체와 TrueFav New Tab은 각각 심사를 받으므로 배포 시점이 다를 수 있습니다. 이전 후 웹 앱에서 저장 공간을 확보하려면 양쪽 모두 0.19.4 이상이어야 합니다. [현재 버전 확인 방법](https://truefav.github.io/guide/ko/#version) · [변경 기록](CHANGELOG.md)

Node.js 22.18 이상을 사용해 프로젝트 최상위 폴더에서 다음 명령을 실행하세요. 이 기기에서 저장하고 검색할 때는 연결 설정을 비워 두어도 됩니다.

```sh
npm run setup:config
npm ci
npm run dev
```

표시된 URL 끝에 `?demo=1&tour=1&lang=ko`를 붙이세요. 안내 없이 둘러보려면 `?demo=1`을 붙이세요. 데모에서 언어를 바꿔도 저장해 둔 언어 설정은 그대로 유지됩니다.

`npm run build`를 실행한 뒤 [Chrome에서 `dist` 폴더를 로드](docs/guide.md#chromeに読み込む)하세요. 웹 앱도 빌드하려면 `npm run build:web`, 전체 검사를 실행하려면 `npm run verify`를 사용하세요.

일본어 개발 문서　[개발 환경 설정](docs/development.md) · [SNS 연동 추가](docs/integrations.md) · [가져올 서비스 추가](docs/migrations.md) · [기능 추가](docs/features.md) · [클라우드 MCP 서버 구축](remote/README.md) · [배포 절차](docs/release.md)

## 문제 신고와 개선 제안

[버그 신고](https://github.com/TrueFav/TrueFav/issues/new?template=bug_report.yml) · [기능 제안](https://github.com/TrueFav/TrueFav/issues/new?template=feature_request.yml)

등록한 내용은 공개됩니다. 가상의 데이터로 문제를 설명하고 개인정보, 인증 코드, 공유 링크나 백업은 올리지 마세요.

<!-- /source-only -->

- **공식 서비스가 종료돼도 저장한 내용을 읽을 수 있습니다.** [오프라인 열람용 HTML](docs/continuity.md)을 미리 저장하면 브라우저에서 메모와 기사를 검색하고 첨부 이미지를 볼 수 있습니다. 복원용 JSONL도 추출할 수 있습니다.
