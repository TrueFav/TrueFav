# TrueFav

[English](README.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md)

SNS 게시물, 웹 문서, 클라우드 파일 링크와 내 메모를 한곳에 모아 보세요. 태그를 달거나 마음에 든 이유를 적어 두면 나중에 기억나는 단어만으로도 카드를 찾을 수 있습니다. **브라우저에서 저장하고 검색할 때는 회원 가입이 필요 없습니다.**

**[웹 앱 열기](https://truefav.github.io/)** · **[Chrome에 추가](https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=ko)** · [3단계로 체험하기](https://truefav.github.io/index.html?demo=1&tour=1&lang=ko) · [TrueFav 소개](https://truefav.github.io/about/ko/) · [사용 방법](https://truefav.github.io/guide/ko/)

데모에서 가상의 카페를 저장하고 ‘창가’로 검색한 뒤, 모아 둔 카페를 바탕으로 AI와 취향에 관해 이야기하는 예시를 살펴보세요. 예시 카드 24장은 내 라이브러리에 남지 않습니다. 답변은 미리 작성해 두었으며 AI에 데이터를 보내지 않습니다.

YouTube에서 보기　[영어](https://youtu.be/fPPxbu9TdSM) · [일본어](https://youtu.be/g6xLjA_367w)

![게시물과 웹 문서, 메모가 카드로 표시된 TrueFav 한국어 데모](web/about/ko/gallery.png)

## 내 컬렉션을 AI의 외부 기억으로 활용하기

TrueFav MCP(Model Context Protocol)를 연결하면 새 대화에서도 AI가 내가 선택한 카드를 검색할 수 있습니다. 마음에 드는 그림에 ‘표지 아이디어’ 태그를 달고 어떤 점이 좋았는지 적어 보세요. 이 태그가 붙은 카드와 메모를 공유한 뒤 이렇게 물어볼 수 있습니다.

> ‘표지 아이디어’에 남긴 메모에 자주 나오는 색 조합을 찾아 줘. 원작 링크도 달아 주고, 다음 책 표지에 쓸 배색을 두 가지 제안해 줘.

**AI 공유는 기본적으로 꺼져 있습니다.** 민감한 정보가 없는 카드 한 장에 태그를 달고 **설정 → AI 연동**에서 해당 태그를 선택하세요. 편집 화면의 **이 카드의 AI 공유**에서 공유할 내용을 미리 볼 수 있습니다.

- **[클라우드로 ChatGPT 또는 Claude 연결하기](https://truefav.github.io/guide/ko/#cloud-mcp)** — 내 Google Drive나 Dropbox에 검색용 사본을 저장합니다. 컴퓨터를 꺼도 마지막으로 업데이트에 성공한 날부터 7일간 검색할 수 있습니다. 공식 서버에 새로 연결할 때는 30일이나 90일도 선택할 수 있습니다. 공식 서버는 검색이나 요청을 처리하는 동안 공유한 내용을 일시적으로 읽습니다.
- **[내 PC에서 Codex 또는 Claude Desktop 연결하기](https://truefav.github.io/guide/ko/#mcp)** — 내 태그로 고른 카드를 전용 파일로 내보내고 [로컬 MCP 서버](mcp/README.md)에서 해당 파일을 읽도록 설정하세요. 처음에는 읽기 전용으로 사용해 보세요. AI 앱이 검색 결과를 서비스 제공업체에 보낼 수 있습니다.

‘모든 카드’를 선택하면 태그가 없는 카드와 앞으로 저장할 카드도 포함됩니다. 메모와 파일 카드는 각각 공유 여부를 정할 수 있습니다. 클라우드에서 수집한 글 본문을 공유하려면 [분할 저장](https://truefav.github.io/guide/ko/#split)을 선택한 뒤 별도로 허용해야 합니다. 클라우드 AI 연동에는 첨부 이미지나 원본 파일이 포함되지 않습니다. **연결한 AI는 공유 범위에 있는 모든 카드를 가져올 수 있습니다.** 연결을 끊은 뒤에도 가져간 내용이 대화 기록에 남을 수 있습니다.

쓰기 요청을 허용하면 AI에 대화를 요약해 메모로 남겨 달라고 할 수 있습니다. 새 메모 추가와 내용 덧붙이기는 한꺼번에 승인할 수 있습니다. 기존 메모를 바꾸는 요청은 하나씩 확인하세요.

## 첫 카드 저장하기

- **[웹 앱](https://truefav.github.io/guide/ko/#save)** — ‘URL 추가’에 링크를 붙여 넣으세요. 링크가 없는 아이디어는 ‘메모 추가’로 남기세요. [스마트폰에서 공유](https://truefav.github.io/guide/ko/#mobile)하거나 [파일 링크를 저장](https://truefav.github.io/guide/ko/#files)할 수도 있습니다.
- **[Chrome 확장 프로그램](https://truefav.github.io/guide/ko/#chrome)** — 마우스 오른쪽 버튼을 눌러 페이지를 저장하세요. [SNS 연동](https://truefav.github.io/guide/ko/#social)을 사용하면 X에서 새로 좋아요를 누른 게시물을 저장할지 묻습니다. 제목, 작성자, 태그, 메모와 확장 프로그램이 수집한 글 본문으로 [검색](https://truefav.github.io/guide/ko/#search)할 수 있습니다.

확장 프로그램을 새로 설치하고 라이브러리를 처음 열면 자주 사용하는 소셜 사이트를 선택할 수 있습니다. 처음에는 X만 켜져 있습니다. 이 단계를 건너뛰고 나중에 설정에서 변경할 수 있습니다.

**웹 앱과 확장 프로그램은 카드를 따로 저장합니다.** 같은 Chrome 프로필에서 공식 웹 앱의 카드를 스토어 버전으로 한 번 복사하거나, 같은 클라우드 계정으로 [두 라이브러리를 동기화](https://truefav.github.io/guide/ko/#sync)하세요. 양쪽 모두 0.19.2 이상이면 기본 라이브러리를 선택할 수도 있습니다. 선택만으로 카드가 이동하지는 않습니다.

## 스마트폰과 다른 기기에서 같은 카드 사용하기

[Google Drive 또는 Dropbox와 동기화](https://truefav.github.io/guide/ko/#sync)하는 것을 권장합니다. 동기화는 기본적으로 꺼져 있습니다. PC가 고장 나도 새 기기에서 같은 계정에 연결하면 동기화를 마친 카드를 복원할 수 있습니다.

**삭제한 내용도 양쪽에 반영됩니다.** 처음 동기화하거나 업데이트하기 전에 각 라이브러리를 [JSONL로 백업](https://truefav.github.io/guide/ko/#backup)해 별도의 장소에 보관하세요. 링크로 등록한 파일의 원본도 따로 보관하세요. 미리보기를 표시할 때 저장하기 전에도 외부 사이트에 접속할 수 있습니다.

[자주 묻는 질문](https://truefav.github.io/about/ko/#faq) · [오프라인 가이드(일본어)](docs/start.md) · [지원 브라우저(일본어)](docs/browsers.md)

<!-- source-only -->

## 소스에서 실행하기

공식 웹 앱과 이 소스의 버전은 **0.19.4**입니다. 스토어 배포 시점은 심사 상황에 따라 다릅니다. 이전 후 웹 앱에서 저장 공간을 확보하려면 양쪽 모두 0.19.4 이상이어야 합니다. [변경 기록](CHANGELOG.md)

Node.js 22.18 이상을 사용해 프로젝트 최상위 폴더에서 다음 명령을 실행하세요. 이 기기에서 저장하고 검색할 때는 연결 설정을 비워 두어도 됩니다.

```sh
npm run setup:config
npm ci
npm run dev
```

표시된 URL 끝에 `?demo=1&tour=1&lang=ko`를 붙이세요. 안내 없이 둘러보려면 `?demo=1`을 붙이세요. 데모에서 언어를 바꿔도 저장해 둔 언어 설정은 그대로 유지됩니다.

`npm run build`를 실행한 뒤 [Chrome에서 `dist` 폴더를 로드](docs/guide.md#chromeに読み込む)하세요. 웹 앱도 빌드하려면 `npm run build:web`, 전체 검사를 실행하려면 `npm run verify`를 사용하세요.

일본어 개발 문서　[개발 환경 설정](docs/development.md) · [SNS 연동 추가](docs/integrations.md) · [기능 추가](docs/features.md) · [클라우드 MCP 서버 구축](remote/README.md) · [배포 절차](docs/release.md)

## 문제 신고와 개선 제안

[버그 신고](https://github.com/TrueFav/TrueFav/issues/new?template=bug_report.yml) · [기능 제안](https://github.com/TrueFav/TrueFav/issues/new?template=feature_request.yml)

등록한 내용은 공개됩니다. 가상의 데이터로 문제를 설명하고 개인정보, 인증 코드, 공유 링크나 백업은 올리지 마세요.

<!-- /source-only -->

[개인정보 처리방침](docs/privacy.ko.md) · [유지보수와 데이터 이전](docs/continuity.md) · [MIT 라이선스](LICENSE.txt) · [명칭, 로고 및 자료 이용 조건](ASSETS.md)
