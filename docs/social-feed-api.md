# SNS の履歴を読み取る仕組み

[共通の取得処理](../src/integrations/social-feed.ts)が接続先と種類を検証し、各サービスの `feed.ts` に1ページ分の読み取りを依頼する。1ページは最大40件。各連携は候補と続きの位置だけを返す。認証情報の保管、更新間隔、利用者の選択、カードの追加は呼び出し側で扱う。既存カードの読み方は [social.ts](../src/lib/social.ts) に残る。

## 使い方

1. メインで「設定とデータ管理」を開く。Web版・Chrome拡張は「バックアップとデータ管理」から、モバイルはデータ管理の「SNSから取り込む」から始める。Web版の「スマホから保存」、拡張版の「SNS連携」にも同じ入口がある。
2. 必要なら「自動で付けるマイタグ」でサービスごとにタグを設定する。アプリで共有したリンクの補完は任意。画面を開いて処理する場合に限り Bluesky、misskey.io、mastodon.social の該当先に問い合わせる。X 等は共有された本文やURLを利用する。
3. サービスと操作を選ぶ。Blueskyは専用アプリパスワード、Mastodon・Misskeyは自分のサーバーが発行したユーザートークンを使う。通常のログインパスワードを入力しない。YouTubeはAndroidのGoogle認可か、ほかの環境では手元の読み取り用アクセストークンを使用する。CSVだけなら接続不要。
4. 「一覧を取得」を押し、公開投稿の中から選んで保存する。初期選択は0件。「続きを取得」で過去分を確認できる。同じURLの保存済みカードやゴミ箱は変更しない。タグを含む新規カードには既存の同期とAI共有の選択が適用される。
5. 新着を自動保存する場合は、最初のページに投稿がある状態で自動保存の説明を確認してチェックし、確定する。過去分の選択とは別で、取得時より後の新着が対象。1台で同じ接続先と操作の組合せにつき1件、合計8件まで。接続先と認証情報は端末ごとに管理する。
6. Androidは約1時間ごとにバックグラウンドで確認する。OSの制限で遅れる場合がある。ほかの環境は一覧を表示中に確認する。「今すぐ確認」も使える。前回確認した投稿が5ページ以内に見つからない場合は自動追加を保留する。解除後に一覧を取得し直し、足りない分を選ぶ。解除してもカードは残る。不要なアプリパスワードやトークンは発行元でも無効にする。

Androidで他のアプリから投稿を共有するときは、共有先で「TrueFavに保存」を選ぶ。共有ごとに内容を確認し、必要ならタグやメモを入力して保存する。

## 認証と読み取り範囲

| 接続先 | 対象と必要な権限 | 取り扱い |
| --- | --- | --- |
| Bluesky | [いいね](https://github.com/bluesky-social/atproto/blob/main/lexicons/app/bsky/feed/getActorLikes.json) と [保存](https://github.com/bluesky-social/bsky/blob/main/lexicons/app/bsky/bookmark/getBookmarks.json) | `bsky.social` に限定。[アプリパスワードによるセッション](https://atproto.com/specs/xrpc)を使う。いいねの対象は `getSession` で確認した本人の DID。保存は [対象 URI と投稿](https://github.com/bluesky-social/bsky/blob/main/lexicons/app/bsky/bookmark/defs.json) が一致する場合だけ扱う。 |
| Mastodon | [お気に入り](https://docs.joinmastodon.org/methods/favourites/) は `read:favourites`、[ブックマーク](https://docs.joinmastodon.org/methods/bookmarks/) は `read:bookmarks` | ユーザートークンを使う。次ページは同じサーバー、同じ API の `Link` ヘッダーから `max_id` だけを読む。ブラウザでヘッダーが公開されない場合はそのページまで。 |
| Misskey | [お気に入り](https://github.com/misskey-dev/misskey/blob/develop/packages/backend/src/server/api/endpoints/i/favorites.ts) は `read:favorites`、[リアクション](https://github.com/misskey-dev/misskey/blob/develop/packages/backend/src/server/api/endpoints/users/reactions.ts) は [本人の ID 確認](https://github.com/misskey-dev/misskey/blob/develop/packages/backend/src/server/api/endpoints/i.ts) に `read:account` | 選んだサーバーに [トークン](https://misskey-hub.net/en/docs/for-developers/api/token/) を JSON の `i` として送る。本人の ID 以外のアカウント情報は使わない。次ページは履歴の `untilId` で指定する。 |
| YouTube Data API | [高評価](https://developers.google.com/youtube/v3/docs/videos/list) と [指定した再生リスト](https://developers.google.com/youtube/v3/docs/playlistItems/list) は `https://www.googleapis.com/auth/youtube.readonly` | 手動の一時表示用。動画ごとに公開状態を確認し、公開動画の ID・タイトル・視聴 URL だけを一時表示する。高評価は API 側で最大1,000件。「後で見る」と再生履歴は対象外。 |

Mastodon と Misskey は本人が選んだ HTTPS サーバーの公開投稿だけを対象にする。限定公開、フォロワー限定、閲覧注意、非表示の投稿などは候補から除く。連合先の URL、引用先、画像、添付ファイルにはアクセスしない。Bluesky は非ログイン時の非表示指定、ブロック、ミュートなどを確認する。各サーバーの応答に含まれない制限は判別できない。

通信側はリダイレクト、Cookie、参照元の送信を止め、応答を4,000,000バイトまでに制限する。サーバー指定時は IP アドレス、ローカル用の名前、資格情報やポート付きの URL を受け付けない。ブラウザから DNS の解決先までは検証できない。Web 版で CORS によりアクセスできないサーバーは、別サーバーを介して読み取らない。

## YouTube の履歴を保存する場合

API で得た一覧は定期取得、カード保存、同期、バックアップの対象外。[YouTube API サービスの開発者ポリシー](https://developers.google.com/youtube/terms/developer-policies) III.E.4 は通常の認可データを保持する場合、30日以内の更新または削除を求める。削除依頼やアプリ内での認可取り消し時は7日以内、Google 側での認可取り消し時は30日以内に対象データを削除する必要がある。配布前に同ポリシーの認可取り消し手順、プライバシーの説明、Google の設定ページへの案内も確認する。

手元の [Google Takeout](https://support.google.com/accounts/answer/3024190?hl=ja) から保存する場合は、展開した再生リストごとの [動画 CSV](https://developers.google.com/data-portability/schema-reference/youtube?hl=ja) を選ぶ。動画 ID と追加日時の2列に対応し、先頭にリスト概要がある旧形式も扱う。1回に2,000行、100万文字まで。読み取り時の外部通信はなく、動画 ID だけから視聴 URL を作る。非公開・削除済み動画も CSV に含まれ得るため、現在の視聴可否は判定できない。

## 今回の API 取得対象に含めないサービス

- **X** は [公式料金表](https://docs.x.com/x-api/getting-started/pricing) の通常の投稿読み取りで1件0.005米ドル。仮に100人が毎日10件ずつ新しい投稿を取得すると、30日で30,000件、投稿分だけで150米ドルの試算になる。実際は取得した結果の件数、同日の重複排除、追加で取得する情報に左右される。開発者アプリの所有者本人が自分のいいねやブックマークを読む場合の単価は1件0.001米ドル。配布アプリを別の人が使う場合にはこの単価を前提にできない。課金主体や費用の上限を決める前に定期取得を有効にしない。
- **pixiv** の [ブックマークの説明](https://www.pixiv.help/hc/en-us/articles/235646967-What-are-Bookmarks) と **ニコニコ** の [開発者向け情報](https://dwango.github.io/niconico/) からは、本人のいいねや保存履歴を外部アプリに許可して読む公開 API を確認できなかった。ニコニコの[動画ごとの集計値](https://dwango.github.io/niconico/genre_ranking/ranking_log/)からは本人の履歴を判断できない。ログイン Cookie や非公開 API は使用しない。

## 検証

`node --import tsx --test tests/social-feed.test.ts tests/migration-csv.test.ts tests/social-posts.test.ts` で架空の応答を使い、宛先、認証、ページ送り、公開範囲、異常応答、CSV、過去の投稿リンクとの互換性を確認する。実アカウント、各サーバーの CORS、実際の利用制限は別途確認が必要。
