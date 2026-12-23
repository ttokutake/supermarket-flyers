# Workers Builds と Access

本番の [スーパーのチラシ](https://supermarket-flyers.tadatoshi-tokutake.workers.dev/) は許可されたアカウントの Google ログイン後に公式チラシを表示します。アプリのデプロイは Cloudflare Workers Builds が行い、GitHub Actions が Builds と Access の設定を管理します。

## ビルドと配信

リポジトリのルートで `pnpm install --frozen-lockfile` の後に実行します。以下の確認には本番の認証情報は不要です。

```sh
pnpm build
pnpm --package=wrangler@4.176.0 dlx wrangler deploy --dry-run --outdir .worker/dry-run
node --test infra/workers-builds/check-workers-builds.test.mjs infra/access/audit.test.mjs
```

- [Workers Builds の宣言](../infra/workers-builds/workers-builds.json) は main のビルドを `pnpm run build`、デプロイを `npx wrangler deploy` に指定します。非本番ブランチのビルドは `previews_enabled: false` で停止します。公開プレビュー URL とは別の設定です。ビルド変数とデプロイトークンは対象外です。
- `infra/package-worker.mjs` は Vite の出力と PDF.js を `.worker/index.mjs` にまとめます。[Cloudflare の静的アセットルーター](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) は `ctx.access` を引き継がないため、HTML・画像・スクリプトも Worker 内で認証します。
- [Wrangler](../wrangler.jsonc) は既存の workers.dev ホストを維持し、プレビューと追加ルートは無効です。全経路で `ctx.access` がなければ403を返します。富士ガーデンは認証後、アプリからの同一オリジンの POST に限り、掲載期間内の公式 PDF を検証して配信します。紙面を取得できない場合は公式 PDF または浦和コルソの新着へのリンクを表示します。

## 設定変更と復旧

[Access の宣言](../infra/access/access.json) は既存の Worker 全体を対象とし、許可されたアカウントの Google 認証を要求します。ログイン期限は時間単位です。アプリや Google OAuth の新規作成は行いません。

- [PR の照合](../.github/workflows/builds-drift.yml) は CI の後、main のコードと読み取り専用トークンで実行します。PR からは宣言ファイルだけを取得し、本番が変更前後のどちらとも違う場合は差分を報告します。
- [main の反映](../.github/workflows/builds-apply.yml) は宣言か反映ワークフローの変更時に実行します。前後の宣言と実設定を照合し、対象の差分だけを反映して読み戻します。初回の Access 宣言で既存設定を上書きしません。
- 取り消すときは変更した宣言を前の値に戻して PR を作ります。照合が失敗したら対象 Worker、ログイン条件、トークン権限を確認します。アプリへのログインと設定管理の認証は別です。

## バスケニュースと共有するポリシー

[共有先の宣言](../infra/access/worker.mjs) にある Worker と、Cloudflare が返すポリシーの利用先を両リポジトリで照合します。現在はスーパーのチラシとバスケニュースの2つです。共有先を変えるときは両方の宣言を更新します。

- 共有ポリシーの期限と許可メールは [バスケニュース](https://github.com/ttokutake/basketball-news/tree/main/infra/access) からだけ変更します。変更は両アプリに及びます。反映後にチラシの宣言を合わせて照合します。
- チラシから更新できる Access 設定はチラシ自身のアプリ期限だけです。共有ポリシーへの書き込みが必要な差分では `SHARED_POLICY_OWNER` で停止します。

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

[Access の宣言](../infra/access/access.json) の `google_idp_selector` は、バスケニュースと共用する既存の Google 連携を識別します。照合時は同じアカウントと Google IdP から同じ値を計算します。GitHub へのセレクタ登録や新しい OAuth クライアントは不要です。本人メールは照合専用です。Worker にメールや AUD を再登録する必要はありません。
