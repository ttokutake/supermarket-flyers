# 直接配信と Access

本番の [スーパーのチラシ](https://supermarket-flyers.tadatoshi-tokutake.workers.dev/) は許可されたアカウントの Google ログイン後に公式チラシを表示します。GitHub Actions から Wrangler で既存の Worker に配信します。

## ビルドと配信

リポジトリのルートで `pnpm install --frozen-lockfile` の後に実行します。Wrangler は [CI](../.github/workflows/ci.yml) の `WRANGLER_VERSION` を使います。本番の認証情報は不要です。

```sh
pnpm build
export RUNNER_TEMP="$(mktemp -d)" WRANGLER_SEND_METRICS=false
export WRANGLER_PACKAGE="$RUNNER_TEMP/cli/node_modules/wrangler/package.json"
WRANGLER_VERSION=$(awk -F'"' '
  /^  WRANGLER_VERSION:/ { count++ }
  /^  WRANGLER_VERSION: "[0-9]+\.[0-9]+\.[0-9]+"[[:space:]]*$/ { version = $2 }
  END { if (count == 1) print version }
' .github/workflows/ci.yml)
npm install --prefix "$RUNNER_TEMP/cli" --ignore-scripts --min-release-age=3 --no-audit --no-fund "wrangler@${WRANGLER_VERSION:?Check WRANGLER_VERSION in ci.yml}"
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

[宣言](../infra/access/access.json) とチラシの本番設定を GET で照合します。Worker のホストと宛先、アプリの期限、Google IdP、自動転送、一覧と詳細の AUD の一致、唯一のポリシー ID と優先順位、匿名リクエストのログイン転送を確認します。共通ポリシーは確認済みのアカウントと ID の組から計算した SHA-256 で固定します。宣言ファイルからは変更できません。

ポリシーの本文、許可先、利用数、他アプリへの割り当ては監査しません。アプリの監査だけでは実効期限や利用者を証明できません。

PR では実環境に接続せず、宣言と模擬 API をテストします。保護された main では `verify` 成功後に [CI の `audit` ジョブ](../.github/workflows/ci.yml) が変更前後の宣言を同じ形式で検証し、本番設定と照合します。不一致や読取失敗時は配信を止めます。

[日次監査](../.github/workflows/access-audit.yml) は毎日 07:17 JST に main と本番を照合します。手動確認には同じワークフローの main を選びます。どちらも読み取り専用です。[定期実行](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) の遅延や停止を見分けるには、`schedule` の当日分の実行 ID、結論、`main MATCH: DECLARED` を確認します。

[セッションの優先順位](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/) により、該当ポリシーに明示した期限がアプリの既定期限に優先します。

## GitHub の登録先

| 場所                                | 種別      | 名前                      |
| ----------------------------------- | --------- | ------------------------- |
| Repository                          | Variables | `CLOUDFLARE_ACCOUNT_ID`   |
| Environment `cloudflare-production` | Secrets   | `CLOUDFLARE_DEPLOY_TOKEN` |
| Environment `cloudflare-read`       | Secrets   | `CLOUDFLARE_READ_TOKEN`   |

両 Environment ともに main だけを許可します。読み取りにはチラシの Worker メタデータと `Access: Apps Read` が必要です。Access の編集権限は不要です。

配信用の `CLOUDFLARE_DEPLOY_TOKEN` には[アカウント所有のトークン](https://developers.cloudflare.com/workers/authorization/) を使い、Individual Workers の `supermarket-flyers` だけに Editor を付与します。

[Access の宣言](../infra/access/access.json) の `google_idp_selector` は、既存の Google 連携を識別します。照合時は同じアカウントと Google IdP から同じ値を計算します。GitHub へのセレクタ登録や新しい OAuth クライアントは不要です。Worker にメールや AUD を再登録する必要はありません。
