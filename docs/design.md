# スーパーのチラシ 設計と運用

利用者から見た動作は [仕様](spec.md) を参照してください。

## コードとデータ

| ファイル                                | 責務                                                 |
| --------------------------------------- | ---------------------------------------------------- |
| `index.html`、`src/today.ts`            | タブ、紙面、拡大率、読み込み中の中断と失敗表示       |
| `src/stores.ts`、`src/official.ts`      | 店舗の順序、URL のハッシュ、配信先とリンクの検査     |
| `server.ts`、`src/worker.ts`            | Vite のループバック限定 API と、Access 配下の Worker |
| `src/listings.ts`、`src/delivery.ts`    | 店舗別の固定取得先、掲載期間、号の選択               |
| `src/fuji-pdf.ts`、`src/fuji-reader.ts` | 富士ガーデンの PDF 検査、版の照合、ブラウザー描画    |

ブラウザーが同じオリジンの `/listing/` 以下から掲載情報を受け取ります。画像と公式ビューアは配信元から直接読み込みます。ザ・ガーデンの印刷版は公式の HTML をそのまま表示します。

## 富士ガーデンの再利用

同じオリジンの空の `POST /listing/fuji` だけを受け付けます。店舗の掲載号を毎回確認し、許可した PDF のサイズ、形式、内容の SHA-256 を検査します。任意の URL は受け付けません。

コルソの店舗ページ・記事・PDF はアプリ名を示す `User-Agent` と `Accept-Language: ja` を付けて取得します。言語を指定しないと掲載中の記事にも公開終了のページが返る場合があります。Worker の検証時は中継する HTTP クライアントがこれらのヘッダーを自動補完しないようにします。取得先が HTTP エラーを返した場合、認証済みの画面には取得段階とステータスだけを伝えます。

ブラウザーは表示した1件をタブのメモリに保持し、同じ号と内容なら本文なしの 204 を受けて描き直します。配信元への再取得は前回から1時間後の最初の閲覧か「更新」の操作で行います。保持は最長7日か掲載終了までです。再利用禁止や取得失敗時に古い紙面を表示しません。Worker のメモリがリクエスト間で残ることには依存しません。

## 検証と依存管理

- [CI](../.github/workflows/ci.yml) は PR と main で実行します。`checks` が Biome、Knip、型検査、Vitest、設定宣言と模擬 API のテストを、`e2e` がビルドと Chromium の動作を確認します。両方の成功を `verify` が判定します。
- PR では依存関係の変更を検査し、重大度 high 以上の脆弱性を含む追加を止めます。[CodeQL](../.github/workflows/codeql.yml) は JavaScript・TypeScript と Actions を解析します。
- [Renovate](../renovate.json) と [pnpm](../pnpm-workspace.yaml) は通常の npm 更新で公開から3日待ちます。Renovate の脆弱性修正は待機の対象外です。自動マージには GitHub App の対象登録とリポジトリでの自動マージ許可が必要です。

## 本番配信

[Workers Builds と Access](access.md) にビルドと認証の確認方法をまとめています。Worker は HTML、静的ファイル、掲載情報、PDF のすべてで `ctx.access` を確認します。
