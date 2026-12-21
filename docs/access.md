# Cloudflare 初回接続の手順

Cloudflare の設定を変更する前に、実際の接続・経路・Access の状態を確認します。Windows のローカル版には適用しません。

## Workers Builds のコマンド

- Build command は `pnpm run build:worker` です。Wrangler の入口 `.worker/index.mjs` を生成します。`pnpm run build` はローカル用の dist だけを生成します。
- デプロイを伴わない確認は `npx wrangler deploy --dry-run --outdir .worker/dry-run` で行います。Access を確認し、デプロイを承認した後の Deploy command は `npx wrangler deploy` です。
- [Workers Builds の設定](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)で、非本番ブランチのプレビュートリガーも無効であることを確認します。

## まず接続だけ行うとき

1. 所有者が GitHub 連携を非公開の `ttokutake/supermarket-flyers` だけに限定します。ブランチは main、ルートは / です。プレビュー、非本番ブランチのビルド、自動デプロイは無効にします。接続時に URL の有効化や初回デプロイが必須なら、その画面で止めます。
2. `node --run infra:plan` で公開経路が空、ビルドが無効、Allow が2人の見本であることを確認します。これはダミー値によるオフライン検査です。実アカウントの状態は読みません。`infra/workers-builds/workers-builds.json` は将来の照合用です。接続画面には自動適用されません。deploy command の `exit 1` は誤実行防止用です。
3. 本番設定の承認後、外部経路なしで専用 Worker ID を確保します。[workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) と [Preview URLs](https://developers.cloudflare.com/workers/configuration/previews/) の両方が無効で、Routes、Custom Domains、別配信の静的サイトがないことを確認します。

## 夫婦限定の Access を先に確定する

- `infra/access/access.ts` の accessPlan に専用 Worker ID と既存 Google IdP ID、外部入力の ACCESS_OWNER_EMAIL と ACCESS_PARTNER_EMAIL を渡します。異なる2件だけを完全一致で許可します。実値、生成した実ペイロード、資格情報はファイルやログに残しません。Google は既存アプリに合わせた候補です。2人とも利用できることを先に確認します。
- [Worker 全体を保護する Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) の self_hosted アプリ1件を設定し、読み戻して Worker ID、唯一の IdP、24時間、単一の Allow と対象2人を照合します。Bypass、Everyone、ドメイン許可、競合する例外は認めません。アカウント全体の既存設定には触れません。
- Worker 側に同じメール2件とアプリの ACCESS_AUD を Secrets として設定します。`ctx.access` と AUD、本人情報のいずれかが欠けた場合は全パスを403にします。利用者が送ったメールや JWT ヘッダーは信頼しません。Static Assets の内部ルーターでは ctx.access が伝わらないため、HTML、JS、CSS、PDF.js も同じ Worker から返します。
- 経路を閉じたまま Wrangler の dry-run でバンドルとサイズを確認します。[Node 互換](https://developers.cloudflare.com/workers/runtime-apis/nodejs/) を使い、CPU 時間が[無料枠の制限](https://developers.cloudflare.com/workers/platform/limits/) 内に収まるかは実環境で測定します。
- 設定の一致を確認してから、別途承認を得て本番の入口1つだけを有効化します。プレビューは常に無効です。未認証・期限切れ・3人目がトップ、アセット、/listing/*、富士PDFを取得できず、2人だけが使えることを確認します。不一致や停止時は先に入口を閉じ、Access は維持します。

## 表示の切り替え

Worker のサーバー設定 `FLYERS_MODE` だけで切り替えます。値の反映後、画面を再読込してください。

- `demo`、未設定、未知の値では、Access 認証後に架空5店の紙面だけを返します。実アセット、クエリ指定、/listing/* は拒否します。公式サイトへの通信はありません。
- `live` の完全一致で実データ版です。第三者の配信条件を確認してから切り替えます。各配信元へアクセスが発生します。Access の保護範囲はこのアプリだけです。
- 富士の外部環境での PDF 転送は利用条件の確認後に限り別途 `FUJI_PDF=enabled` を許可します。未許可時は対象号の公式リンクまでです。デモ時はこの値にかかわらず紙面を取得しません。

富士はタブ内で描画できた1件に限り、掲載終了と7日間の早い方まで保持します。毎回、公式一覧と記事を照合します。同一号の版・サイズ・検査時刻はそのタブの本文省略だけに使い、Worker は共有キャッシュや永続領域を使いません。1時間後の初回閲覧と「更新」では発行元から取得し、同じ号・同じ SHA-256 なら204、変更時は200で本文を返します。失敗、期限切れ、明示的なキャッシュ指定があれば再利用しません。新しいタブと再読込は初回扱いです。

## 将来 CI を有効にする場合

初回設定は所有者が行います。PR は保護された main のコードと読み取り専用の権限で現状を比較し、変更前後のどちらとも違う状態なら停止します。PR のコードに Secrets を渡しません。適用は承認済み main 最新 SHA の変更対象だけに限り、書き込み権限を分離して読み戻します。定期実行はありません。
