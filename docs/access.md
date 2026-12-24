# 直接配信と Access

本番の [スーパーのチラシ](https://supermarket-flyers.tadatoshi-tokutake.workers.dev/) は許可されたアカウントの Google ログイン後に公式チラシを表示します。GitHub Actions から Wrangler で既存の Worker に配信します。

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
node --test infra/access/audit.test.mjs
```

- `infra/package-worker.mjs` は Vite の出力と PDF.js を `.worker/index.mjs` にまとめます。[Cloudflare の静的アセットルーター](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) は `ctx.access` を引き継がないため、HTML・画像・スクリプトも Worker 内で認証します。
- [Wrangler](../wrangler.jsonc) は既存の workers.dev ホストを維持し、プレビューと追加ルートは無効です。全経路で `ctx.access` がなければ403を返します。富士ガーデンは認証後、アプリからの同一オリジンの POST に限り、掲載期間内の公式 PDF を検証して配信します。紙面を取得できない場合は公式 PDF または浦和コルソの新着へのリンクを表示します。

## 直接配信と復旧

[CI](../.github/workflows/ci.yml) の `e2e` は Worker を1回バンドルし、再バンドルを無効にしたドライランの出力とバイト単位で比較します。workerd で実行した JS の SHA-256 と、JS・設定の両方のチェックサムを検証します。

保護された main への push の初回実行だけが2ファイルを1日保存します。`publish` は同じコミットの `verify`、CodeQL、Access 照合・反映の成功を待ちます。リポジトリをチェックアウトせず、同じ実行の成果物を照合して `--no-bundle` で配信します。main が進んだ場合、Cloudflare 側でもビルドが走った場合、再実行の場合は配信しません。

配信に失敗したらマージを止め、Deployments で配信中のバージョンを確認します。配信済みの不具合は直前の正常版のメニューから [Rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) し、未ログインの HTML・PDF.js・PDF 拒否を確認します。Access は維持し、修正 PR を経た新しい main で再配信します。

## 設定変更と復旧

[Access の宣言](../infra/access/access.json) は既存の Worker 全体を対象とし、許可されたアカウントの Google 認証を要求します。ログイン期限は時間単位です。アプリや Google OAuth の新規作成は行いません。

- [PR の照合](../.github/workflows/access-drift.yml) は CI の後、main のコードと読み取り専用トークンで実行します。PR からは宣言ファイルだけを取得し、本番が変更前後のどちらとも違う場合は差分を報告します。
- [main の反映](../.github/workflows/access-apply.yml) はmain への push ごとに実行します。前後の宣言と実設定を照合し、対象の差分だけを反映して読み戻します。初回の Access 宣言で既存設定を上書きしません。
- 取り消すときは変更した宣言を前の値に戻して PR を作ります。照合が失敗したら対象 Worker、ログイン条件、トークン権限を確認します。アプリへのログインと設定管理の認証は別です。

## Access ポリシーの照合

ポリシーの利用先はスーパーのチラシだけです。アプリ一覧と詳細、ポリシーの利用件数と利用先 ID を照合し、他のアプリや別アカウントでの利用があれば停止します。

このリポジトリから更新できる Access 設定はチラシ自身のアプリ期限だけです。ポリシーの期限や許可メールへの書き込みが必要な差分では `SHARED_POLICY_OWNER` で停止します。

## GitHub の登録先

| 場所                                | 種別      | 名前                         |
| ----------------------------------- | --------- | ---------------------------- |
| Repository                          | Variables | `CLOUDFLARE_ACCOUNT_ID`      |
| Repository                          | Secrets   | `ACCESS_ALLOWED_EMAILS_JSON` |
| Environment `cloudflare-production` | Secrets   | `CLOUDFLARE_DEPLOY_TOKEN`    |
| Environment `cloudflare-read`       | Secrets   | `CLOUDFLARE_READ_TOKEN`      |
| Environment `cloudflare-production` | Secrets   | `CLOUDFLARE_WRITE_TOKEN`     |

`ACCESS_ALLOWED_EMAILS_JSON` には許可済みのメールアドレスを `["first@example.com","second@example.com"]` のように JSON 配列で登録します。現在は2件です。重複、件数の違い、実際の許可先との不一致があれば照合で停止します。実アドレスはリポジトリに記載しません。

両 Environment ともに main だけを許可します。読み取りには Worker メタデータ、`Access: Apps Read`、`Access: Policies Read` が必要です。アプリとポリシーの読み取り権限は別々に確認します。書き込み用にも照合に必要な読み取り権限を付けます。Access の編集は `Access: Apps Edit` のみです。

配信用の `CLOUDFLARE_DEPLOY_TOKEN` には[アカウント所有のトークン](https://developers.cloudflare.com/workers/authorization/) を使い、Individual Workers の `supermarket-flyers` だけに Editor を付与します。

[Access の宣言](../infra/access/access.json) の `google_idp_selector` は、既存の Google 連携を識別します。照合時は同じアカウントと Google IdP から同じ値を計算します。GitHub へのセレクタ登録や新しい OAuth クライアントは不要です。本人メールは照合専用です。Worker にメールや AUD を再登録する必要はありません。
