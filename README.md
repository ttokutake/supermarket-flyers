# スーパーのチラシ

浦和駅周辺のスーパー5店のチラシをスマホで切り替えて見比べます。本番では Cloudflare Access で本人の Google 認証後に各店の公式チラシを表示します。

## ローカル起動

[.node-version](.node-version) の Node.js と [package.json](package.json) 指定の pnpm を使います。Cloudflare の認証情報は不要です。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

[開発サーバー](http://127.0.0.1:5188/) を開きます。ビルド後は `pnpm preview` で [プレビュー](http://127.0.0.1:4188/) を確認できます。

- [仕様](docs/spec.md) に店舗ごとの表示、紙面の操作、取得できない場合の動作をまとめています。
- [設計と運用](docs/design.md) にデータの取得、再利用、CI、Cloudflare の構成をまとめています。

## 変更の確認

```sh
pnpm check
pnpm test
pnpm build
pnpm test:e2e
```

`pnpm check:files` は Git の追跡対象を調べます。新しいファイルは `git add` してから確認してください。macOS では Apple Silicon と ARM64 版 Node.js が必要です。

E2E はビルドした Worker とポート 4296 の専用プレビューを使います。初回は `pnpm exec playwright install chromium` を実行します。Windows でインストール済みの Edge を使う場合は、代わりに PowerShell で `$env:FLYERS_BROWSER_CHANNEL = "msedge"` を設定します。
