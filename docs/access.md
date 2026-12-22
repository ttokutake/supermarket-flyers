# Workers Builds と Access

本番は [スーパーのチラシ](https://supermarket-flyers.tadatoshi-tokutake.workers.dev/) の本人限定デモです。アプリのデプロイは Cloudflare Workers Builds が行い、GitHub Actions が Builds と Access の設定を管理します。

## ビルドと配信

リポジトリのルートで `pnpm install --frozen-lockfile` の後に実行します。以下の確認には本番の認証情報は不要です。

```sh
pnpm build
pnpm --package=wrangler@4.176.0 dlx wrangler deploy --dry-run --outdir .worker/dry-run
node --test infra/workers-builds/check-workers-builds.test.mjs infra/access/audit.test.mjs
```

- [Workers Builds の宣言](../infra/workers-builds/workers-builds.json) は main のビルドを `pnpm run build`、デプロイを `npx wrangler deploy` に指定します。非本番ブランチのビルドは `previews_enabled: false` で停止します。公開プレビュー URL とは別の設定です。ビルド変数とデプロイトークンは対象外です。
- `infra/package-worker.mjs` は Vite の出力と PDF.js を `.worker/index.mjs` にまとめます。[Cloudflare の静的アセットルーター](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) は `ctx.access` を引き継がないため、HTML・画像・スクリプトも Worker 内で認証します。
- [Wrangler](../wrangler.jsonc) は既存の workers.dev ホストを維持し、プレビューと追加ルートは無効です。全経路で `ctx.access` がなければ403を返します。`FLYERS_MODE` は未設定か `demo`、`FUJI_PDF` は無効のままです。

## 設定変更と復旧

[Access の宣言](../infra/access/access.json) は既存の Worker 全体を対象とし、本人の Google 認証を要求します。ログイン期限は時間単位です。セッション期限の変更と許可対象の変更は別の PR に分けます。アプリや Google OAuth の新規作成は行いません。

- [PR の照合](../.github/workflows/builds-drift.yml) は CI の後、main のコードと読み取り専用トークンで実行します。PR からは宣言ファイルだけを取得し、本番が変更前後のどちらとも違う場合は差分を報告します。
- [main の反映](../.github/workflows/builds-apply.yml) は宣言か反映ワークフローの変更時に実行します。前後の宣言と実設定を照合し、対象の差分だけを反映して読み戻します。初回の Access 宣言で既存設定を上書きしません。
- 取り消すときは変更した宣言を前の値に戻して PR を作ります。照合が失敗したら対象 Worker、ログイン条件、トークン権限を確認します。アプリへのログインと設定管理の認証は別です。

## GitHub の登録先

| 場所                                | 種別      | 名前                                                  |
| ----------------------------------- | --------- | ----------------------------------------------------- |
| Repository                          | Variables | `CLOUDFLARE_ACCOUNT_ID`、`ACCESS_GOOGLE_IDP_SELECTOR` |
| Repository                          | Secrets   | `ACCESS_OWNER_EMAIL`                                  |
| Environment `cloudflare-read`       | Variables | `CLOUDFLARE_WORKER_TAG`                               |
| Environment `cloudflare-read`       | Secrets   | `CLOUDFLARE_READ_TOKEN`                               |
| Environment `cloudflare-production` | Secrets   | `CLOUDFLARE_WRITE_TOKEN`                              |

両 Environment ともに main だけを許可します。読み取りには対象アカウントの Worker メタデータ、Workers CI Read、Access アプリとポリシーの照合権限が必要です。書き込み用には対象設定の変更と読み戻しに必要な権限を付けます。

Google のセレクタは既存の連携を識別します。アカウント ID と Google IdP の UUID から [googleSelector](../infra/access/reconcile.mjs) で算出し、チラシ用の値を登録します。本人メールは照合専用です。Worker にメールや AUD を再登録する必要はありません。
