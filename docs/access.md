# Workers Builds と Access

## ビルド

リポジトリのルートで `pnpm install --frozen-lockfile` を実行した後、次の2行でデプロイせずにバンドルを確認できます。

```sh
pnpm run build
pnpm --package=wrangler@4.176.0 dlx wrangler deploy --dry-run --outdir .worker/dry-run
```

[Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) の本番ブランチは `main`、ルートは `/`、Build command は `pnpm run build`、Deploy command は `npx wrangler deploy` です。非本番ブランチのプレビューは無効にします。

Vite が作った `dist/` から、`infra/package-worker.mjs` が HTML、JS、CSS、アイコン、PDF.js を `.worker/index.mjs` に組み込みます。ルートの `wrangler.jsonc` がこの入口を指定します。[Static Assets の内部ルーターは ctx.access を引き継がない](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)ため、静的ファイルと `/listing/*` を同じ Worker で認証します。`dist/` を別途公開しません。

## 本人限定デモ

許可メールと Google ログインの要件は Cloudflare Access の Allow ポリシーだけで管理します。Worker にメールアドレスや AUD の登録は不要です。すべての経路で Cloudflare が渡す `ctx.access` を確認し、欠けていればリクエストヘッダーにかかわらず403を返します。

- デプロイ前に、既存の本番ホストの全パスが本人限定の Google 認証で保護され、別の許可ルールや Bypass がないことを確認します。確認できるまではマージしません。
- [既存の workers.dev 経路](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)を保つため `workers_dev: true` を明示します。`preview_urls: false` と `routes: []` を維持し、別の入口は追加しません。
- `FLYERS_MODE` は未設定か `demo` のまま、`FUJI_PDF` は無効のままにします。未ログイン時は画面・静的ファイル・API・PDFが取得できず、本人のログイン後は架空5店のみ表示されます。

`pnpm run infra:plan` は Wrangler と Workers Builds の設定ファイルをオフラインで検査します。本番の Access ポリシーは読み書きしません。ログイン画面への転送だけでは許可対象を確認できません。
