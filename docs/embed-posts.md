# 投稿の公式埋め込みを使う条件

2026年12月26日に、Bluesky、misskey.io、mastodon.social の提供元が公開する仕様と利用規約を確認した。対象は、利用者が保存した単一投稿の URL から、公式の表示枠を開く機能。いずれも公式の埋め込み方法があり、この範囲の利用を一律に禁じる記述は見つからなかった。個々の投稿の転載や大量収集まで許可されることを意味しない。

## 共通の扱い

- 投稿 URL の判定は端末内で行う。自動表示は初期オフ。「i」から通信内容を確認でき、表示ボタンで追加確認なしに接続する。外部サービスには IP アドレスや表示対象の識別子が伝わり、表示枠内で画像などの追加通信が発生しうる。
- 元の URL のクエリとフラグメントは表示先に引き継がない。投稿 URL の識別子以外にメモ、タグ、他のカードを送信する処理はない。埋め込みで表示した内容を読み取ってカードに書き戻す処理もない。
- Web版とChrome拡張、対応するAndroid端末では、この端末のメインで個別に許可したサイトだけ、一覧と詳細の表示枠が画面に入ったときに接続する。詳細だけに与えた許可は一覧に引き継がない。追加プロファイルは毎回手動で開く。タイトルや自動取得した投稿者名・アカウントID、投稿日などの基本情報だけなら対象。URL以外の本文、写真、動画本体や手動添付がある場合や、投稿情報を手動で修正・削除した場合は保存内容を優先し、埋め込みを表示しない。表示中は重複するURLを省き、タイトル、メモ、マイタグは残す。Blueskyでは必要に応じてハンドルの照会も行う。
- 元のサービスの公開範囲や削除、表示制限を尊重する。埋め込めなければカードの元のリンクから確認できる。別のサーバーや代理サービスに問い合わせない。

## Bluesky

[公式の埋め込み案内](https://www.bsky.social/about/blog/post-embeds-guide)と[フレームの URL 仕様](https://github.com/bluesky-social/social-app/blob/main/bskyweb/README.embed.md)に従い、`bsky.app/profile/{投稿者}/post/{投稿キー}` だけを対象とする。表示先は `https://embed.bsky.app/embed/{DID}/app.bsky.feed.post/{投稿キー}`。[公式実装](https://github.com/bluesky-social/social-app/blob/main/bskyweb/cmd/embedr/handlers.go)がブロックやログインしていない人への表示制限を判定する。[利用規約](https://www.bsky.social/about/support/tos)では投稿の権利は投稿者に残る。

投稿者がハンドルの場合は、手動で開いたときか、自動表示を許可したカードが画面に入ったときに、[公開 API](https://atproto.com/guides/reading-data) の `public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle` にハンドルだけを渡す。認証情報や参照元を付けず、転送も許可しない。DID が分かっている URL ではこの問い合わせを省く。解決結果はその場の表示にだけ使用する。[AT Protocol の仕様](https://atproto.com/specs/handle)に照らし、一方向の照会結果を投稿者の本人確認や保存済みの投稿者情報の変更には使わない。

## Misskey

[公式の埋め込み仕様](https://misskey-hub.net/ja/docs/for-users/features/embed/)は v2024.9.0 以降に対応し、そのサーバー上のノートだけを対象とする。`https://misskey.io/notes/{ID}` に対して `https://misskey.io/embed/notes/{ID}` を使う。他サーバーのノート ID は流用しない。misskey.io 上で見えるリモートのノートでも、埋め込みが表示されない場合がある。

[Misskey.io の利用規約](https://support.misskey.io/ja/articles/14193143-%E5%88%A9%E7%94%A8%E8%A6%8F%E7%B4%84)では、個人利用の範囲を超えるデータ収集や意図的な負荷を禁止し、年間500件以上のデータ収集には事前の連絡を求めている。これはデータ収集に関する記述で、フレームの表示回数について同じ上限は明記されていない。表示のためにノートを一括取得したり、内容を収集したりしない。

## Mastodon

[公式 oEmbed の例](https://docs.joinmastodon.org/methods/oembed/)に従い、`https://mastodon.social/@{ユーザー名}/{投稿ID}/embed` を使う。他サーバーの URL と、投稿者欄に別のドメインを含む連合先の投稿は対象外。[公式実装](https://github.com/mastodon/mastodon/blob/main/app/controllers/statuses_controller.rb)は非表示扱いの投稿やブーストを除外する。

[mastodon.social の利用規約](https://mastodon.social/terms-of-service)は、利用者の投稿が外部ページなどに埋め込まれる可能性に言及している。[規約の公開 API](https://mastodon.social/api/v1/instance/terms_of_service)で確認した有効版は2026年8月31日発効。他の運営者のサーバーにはこの規約を適用できない。
