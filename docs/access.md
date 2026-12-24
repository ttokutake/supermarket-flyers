# Workers Builds と Access

本番の [スーパーのチラシ](https://supermarket-flyers.tadatoshi-tokutake.workers.dev/) は許可されたアカウントの Google ログイン後に公式チラシを表示します。アプリのデプロイは Cloudflare Workers Builds が行い、GitHub Actions が Builds と Access の設定を管理します。

## ビルドと配信

リポジトリのルートで `pnpm install --frozen-lockfile` の後に実行します。以下の確認には本番の認証情報は不要です。

```sh
pnpm build
export RUNNER_TEMP="$(mktemp -d)" WRANGLER_SEND_METRICS=false
export WRANGLER_PACKAGE="$RUNNER_TEMP/cli/node_modules/wrangler/package.json"
npm install --prefix "$RUNNER_TEMP/cli" --ignore-scripts --min-release-age=3 --no-audit --no-fund wrangler@4.176.0
cli="$RUNNER_TEMP/cli/node_modules/.bin/wrangler"
"$cli" deploy --config wrangler.jsonc --dry-run --outdir "$RUNNER_TEMP/bundle"
mkdir "$RUNNER_TEMP/release"
cp "$RUNNER_TEMP/bundle/index.js" wrangler.jsonc "$RUNNER_TEMP/release/"
(cd "$RUNNER_TEMP/release" && "$cli" deploy index.js --config wrangler.jsonc --no-bundle --dry-run --outdir "$RUNNER_TEMP/verify" && cmp index.js "$RUNNER_TEMP/verify/index.js")
pnpm exec playwright install chromium
pnpm test:e2e
node --test infra/workers-builds/check-workers-builds.test.mjs infra/access/audit.test.mjs
```

- [Workers Builds の宣言](../infra/workers-builds/workers-builds.json) は main のビルドを `pnpm run build`、デプロイを `npx wrangler deploy` に指定します。非本番ブランチのビルドは `previews_enabled: false` で停止します。公開プレビュー URL とは別の設定です。ビルド変数とデプロイトークンは対象外です。
- `infra/package-worker.mjs` は Vite の出力と PDF.js を `.worker/index.mjs` にまとめます。[Cloudflare の静的アセットルーター](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) は `ctx.access` を引き継がないため、HTML・画像・スクリプトも Worker 内で認証します。
- [Wrangler](../wrangler.jsonc) は既存の workers.dev ホストを維持し、プレビューと追加ルートは無効です。全経路で `ctx.access` がなければ403を返します。富士ガーデンは認証後、アプリからの同一オリジンの POST に限り、掲載期間内の公式 PDF を検証して配信します。紙面を取得できない場合は公式 PDF または浦和コルソの新着へのリンクを表示します。

## 直接配信への切替と復旧

[CI](../.github/workflows/ci.yml) の `e2e` は Worker を1回バンドルし、`--no-bundle` のドライランとバイト単位で比較します。workerd で実行した JS の SHA-256 と、JS・設定の両方のチェックサムを検証します。切替後の保護された main への初回 push 実行だけが2ファイルを1日保存します。`publish` はチェックアウトせず、同じ実行の成果物を照合してから `--no-bundle` で配信します。同じ SHA の CodeQL が成功しない場合、main が進んだ場合、Cloudflare のビルドチェックがある場合、再実行の場合は配信しません。

1. ほかのマージを止め、PR の `verify`、CodeQL、`Workers Builds / production drift` の成功と、2人の Access 設定の一致を確認します。現在の配信バージョン、Builds の連携先・宣言9項目・変数とトークンの復元方法を控えます。
2. main 専用の `cloudflare-production` に `CLOUDFLARE_DEPLOY_TOKEN` を用意します。既存の適切な登録があればそのまま使います。[アカウント所有のトークン](https://developers.cloudflare.com/workers/authorization/) に Individual Workers の `supermarket-flyers` のみ Editor を付与します。Routes、DNS、Access、他の Worker の権限は不要です。既存の `CLOUDFLARE_ACCOUNT_ID` を再利用します。
3. 切替の承認後、チラシの Workers Builds だけを切断し、待機中・実行中のビルドがないことを確認します。Repository Variable `FLYERS_DIRECT_DEPLOY` を `enabled` にしてから移行 PR をマージします。変数だけでは Cloudflare の自動ビルドを止められません。
4. main の `publish` と Access 照合、配信先のバージョン・SHA、未ログインの HTML・PDF.js・PDF の拒否を確認します。PR の照合名は維持し、切替後は Builds 固有の照合と更新だけを止めます。復旧期間中は Builds の宣言とツールを残します。

失敗したらマージを止め、変数を解除して、開始済みの配信が終了したことを確認します。配信済みなら必要に応じて Cloudflare で直前の正常版に戻します。以前の設定で Builds を再接続し、照合と未ログイン拒否を再確認します。Access は切断しません。再配信は修正 PR を経た新しい main で行います。

## 設定変更と復旧

[Access の宣言](../infra/access/access.json) は既存の Worker 全体を対象とし、許可されたアカウントの Google 認証を要求します。ログイン期限は時間単位です。アプリや Google OAuth の新規作成は行いません。

- [PR の照合](../.github/workflows/builds-drift.yml) は CI の後、main のコードと読み取り専用トークンで実行します。PR からは宣言ファイルだけを取得し、本番が変更前後のどちらとも違う場合は差分を報告します。
- [main の反映](../.github/workflows/builds-apply.yml) は宣言か反映ワークフローの変更時に実行します。前後の宣言と実設定を照合し、対象の差分だけを反映して読み戻します。初回の Access 宣言で既存設定を上書きしません。
- 取り消すときは変更した宣言を前の値に戻して PR を作ります。照合が失敗したら対象 Worker、ログイン条件、トークン権限を確認します。アプリへのログインと設定管理の認証は別です。

## Access ポリシーの照合

ポリシーの利用先はスーパーのチラシだけです。アプリ一覧と詳細、ポリシーの利用件数と利用先 ID を照合し、他のアプリや別アカウントでの利用があれば停止します。

このリポジトリから更新できる Access 設定はチラシ自身のアプリ期限だけです。ポリシーの期限や許可メールへの書き込みが必要な差分では `SHARED_POLICY_OWNER` で停止します。

## GitHub の登録先

| 場所                                | 種別      | 名前                         |
| ----------------------------------- | --------- | ---------------------------- |
| Repository                          | Variables | `CLOUDFLARE_ACCOUNT_ID`      |
| Repository                          | Secrets   | `ACCESS_ALLOWED_EMAILS_JSON` |
| Environment `cloudflare-read`       | Variables | `CLOUDFLARE_WORKER_TAG`      |
| Environment `cloudflare-read`       | Secrets   | `CLOUDFLARE_READ_TOKEN`      |
| Environment `cloudflare-production` | Secrets   | `CLOUDFLARE_WRITE_TOKEN`     |

`ACCESS_ALLOWED_EMAILS_JSON` には許可済みのメールアドレスを `["first@example.com","second@example.com"]` のように JSON 配列で登録します。現在は2件です。重複、件数の違い、実際の許可先との不一致があれば照合で停止します。実アドレスはリポジトリに記載しません。

両 Environment ともに main だけを許可します。読み取りには Worker メタデータ、Workers CI Read、`Access: Apps Read`、`Access: Policies Read` が必要です。アプリとポリシーの読み取り権限は別々に確認します。書き込み用にも照合に必要な読み取り権限を付けます。チラシ側で変更するのは Builds とチラシのアプリなので、Access の編集は `Access: Apps Edit` のみです。

[Access の宣言](../infra/access/access.json) の `google_idp_selector` は、既存の Google 連携を識別します。照合時は同じアカウントと Google IdP から同じ値を計算します。GitHub へのセレクタ登録や新しい OAuth クライアントは不要です。本人メールは照合専用です。Worker にメールや AUD を再登録する必要はありません。
