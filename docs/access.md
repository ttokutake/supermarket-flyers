# Workers Builds と Access

## ビルド

リポジトリのルートで `pnpm install --frozen-lockfile` を実行した後、次の2行でデプロイせずにバンドルを確認できます。

```sh
pnpm run build
pnpm --package=wrangler@4.176.0 dlx wrangler deploy --dry-run --outdir .worker/dry-run
```

[Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) の本番ブランチは `main`、ルートは `/`、Build command は `pnpm run build`、Deploy command は `npx wrangler deploy` です。非本番ブランチのプレビューは無効にします。

Vite が作った `dist/` から、`infra/package-worker.mjs` が HTML、JS、CSS、アイコン、PDF.js を `.worker/index.mjs` に組み込みます。ルートの `wrangler.jsonc` がこの入口を指定します。[Static Assets の内部ルーターは ctx.access を引き継がない](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)ため、静的ファイルと `/listing/*` を同じ Worker で認証します。`dist/` を別途公開しません。

## 本人限定デモの確認

1. Cloudflare Access の許可対象は本人だけに保ちます。Worker 全体の保護を確認し、Bypass や別の入口を追加しません。`workers_dev` と `preview_urls` は無効、`routes` は空です。ビルド成功だけでは閲覧用 URL は作られません。
2. Worker は Access の AUD と本人情報を照合します。`ACCESS_AUD` が不一致の場合や、現在の実装で必須の `ACCESS_OWNER_EMAIL` と `ACCESS_PARTNER_EMAIL` が未設定・同一の場合は本人も403になります。Worker の照合用設定と Access の許可ポリシーは別です。確認のために Access の許可対象を増やす必要はありません。
3. `FLYERS_MODE` は未設定または `demo` のまま、`FUJI_PDF` は有効化しません。既存の保護済み入口がある場合のみ、未ログインで HTML、静的ファイル、`/listing/*`、富士PDFが取得できないことを確認します。本人のログイン後は架空5店が表示され、公式サイトへの取得は発生しません。デモ中は本人にも実データ用のパスを返しません。

`pnpm run infra:plan` はダミーの2人分の構成例と `infra/workers-builds/workers-builds.json` の期待値を検査します。設定の自動適用は無効です。このコマンドは本番の状態を取得・変更しません。
