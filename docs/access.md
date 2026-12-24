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
node --permission --allow-fs-read="$PWD/infra/access" infra/access/audit.test.mjs
```

- `infra/package-worker.mjs` は Vite の出力と PDF.js を `.worker/index.mjs` にまとめます。[Cloudflare の静的アセットルーター](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) は `ctx.access` を引き継がないため、HTML・画像・スクリプトも Worker 内で認証します。
- [Wrangler](../wrangler.jsonc) は既存の workers.dev ホストを維持し、プレビューと追加ルートは無効です。全経路で `ctx.access` がなければ403を返します。富士ガーデンは認証後、アプリからの同一オリジンの POST に限り、掲載期間内の公式 PDF を検証して配信します。紙面を取得できない場合は公式 PDF または浦和コルソの新着へのリンクを表示します。

## 直接配信と復旧

[CI](../.github/workflows/ci.yml) の `e2e` は Worker を1回バンドルし、再バンドルを無効にしたドライランの出力とバイト単位で比較します。workerd で実行した JS の SHA-256 と、JS・設定の両方のチェックサムを検証します。

保護された main への push の初回実行だけが2ファイルを1日保存します。`publish` は同じコミットの `verify`、CodeQL、Access 監査の成功を待ちます。リポジトリをチェックアウトせず、同じ実行の成果物を照合して `--no-bundle` で配信します。main が進んだ場合、Cloudflare 側でもビルドが走った場合、再実行の場合は配信しません。

配信に失敗したらマージを止め、Deployments で配信中のバージョンを確認します。配信済みの不具合は直前の正常版のメニューから [Rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) し、未ログインの HTML・PDF.js・PDF 拒否を確認します。Access は維持し、修正 PR を経た新しい main で再配信します。

## 読み取り専用の Access 監査

[宣言](../infra/access/access.json) と本番を GET だけで照合します。アプリとポリシーの両期限、許可する2件のメール、Google IdP と自動転送、Worker のルートと宛先を確認します。アプリ一覧・詳細・ポリシー本体で割り当ての ID と優先順位を照合し、別のアプリやアカウントが同じポリシーを使っていれば停止します。未ログインの HTML・掲載情報・PDF.js が Access のログイン画面に転送されることも確認します。

[PR・日次監査](../.github/workflows/access-drift.yml) は同じキューで順に実行します。監査を行うジョブは保護された main のコードを使い、PR からは対象 SHA の宣言だけを読みます。状態を書き込むジョブには Cloudflare の認証情報を渡しません。

- 同一リポジトリから main への PR は CI 完了後に照合します。毎日 07:17 JST には、開いている全対象 PR の合格をいったん保留にし、main と各 PR を本番と照合します。main が一致しても各 PR の合格には個別の照合が必要です。
- 期限の差分を直す PR は、本番と両期限が一致し、未認証拒否を含む全検査に通れば合格します。main の不一致は日次実行の失敗として残ります。権限不足や取得失敗では合格にしません。許可先など宣言で直せない差分は管理者が復旧します。
- main のルールでは既存の `verify` と CodeQL を維持し、GitHub Actions が記録する `Workers Builds / production drift` を必須にします。再照合には PR 更新、PR の CI 再実行、または次の日次監査を使います。過去の監査の再実行では結果を上書きしません。
- [定期実行](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) が遅延・停止した場合や GitHub に保留を書き込めない場合は以前の結果が残り得ます。実行履歴の `schedule` を対象に日時・実行 ID・結論と `main MATCH: DECLARED` を確認します。
- [配信前監査](../.github/workflows/access-audit.yml) は保護された main への push ごとに実行します。配信には同じ SHA での成功が必要です。どの監査も Access を更新しません。

[セッションの優先順位](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/) により、該当ポリシーに明示した期限がアプリの既定期限に優先します。

## GitHub の登録先

| 場所                                | 種別      | 名前                         |
| ----------------------------------- | --------- | ---------------------------- |
| Repository                          | Variables | `CLOUDFLARE_ACCOUNT_ID`      |
| Repository                          | Secrets   | `ACCESS_ALLOWED_EMAILS_JSON` |
| Environment `cloudflare-production` | Secrets   | `CLOUDFLARE_DEPLOY_TOKEN`    |
| Environment `cloudflare-read`       | Secrets   | `CLOUDFLARE_READ_TOKEN`      |

`ACCESS_ALLOWED_EMAILS_JSON` には許可済みのメールアドレスを `["first@example.com","second@example.com"]` のように JSON 配列で登録します。現在は2件です。重複、件数の違い、実際の許可先との不一致があれば照合で停止します。実アドレスはリポジトリに記載しません。

両 Environment ともに main だけを許可します。読み取りには Worker メタデータ、`Access: Apps Read`、`Access: Policies Read` が必要です。Access の編集権限は不要です。

配信用の `CLOUDFLARE_DEPLOY_TOKEN` には[アカウント所有のトークン](https://developers.cloudflare.com/workers/authorization/) を使い、Individual Workers の `supermarket-flyers` だけに Editor を付与します。

[Access の宣言](../infra/access/access.json) の `google_idp_selector` は、既存の Google 連携を識別します。照合時は同じアカウントと Google IdP から同じ値を計算します。GitHub へのセレクタ登録や新しい OAuth クライアントは不要です。Worker にメールや AUD を再登録する必要はありません。
