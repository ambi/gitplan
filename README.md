# GitPlan

GitPlan は、GitHub Projects のタスクを表とガントチャートで管理するためのアプリです。開発中の画面には GitPlan の見出しが表示されます。

## 開発環境の準備

[mise](https://mise.jdx.dev/getting-started.html) と、ブラウザテスト用の Google Chrome または Chromium をインストールしてください。標準外の場所に Chrome をインストールしている場合は、環境変数 `BUN_CHROME_PATH` で実行ファイルを指定できます。

リポジトリのルートで実行します。

```sh
mise install
mise exec -- bun install --frozen-lockfile
mise run dev
```

ターミナルに表示される URL（デフォルトは `http://127.0.0.1:3000/`）をブラウザで開きます。

## 検査

`mise run check` は型検査、lint、整形の確認、単体テスト、ビルド、ブラウザテスト、GitHub Actions のワークフロー検査を実行します。GitHub Actions もこのコマンドを使います。

| コマンド                | 内容                                     |
| ----------------------- | ---------------------------------------- |
| `mise run typecheck`    | TypeScript の型検査                      |
| `mise run lint`         | Biome の lint                            |
| `mise run format:check` | Biome の整形確認                         |
| `mise run format`       | Biome でファイルを整形                   |
| `mise run test`         | Bun の単体テスト                         |
| `mise run build`        | `dist/` に静的ファイルを出力             |
| `mise run test:browser` | ビルド済みのページを Chrome で開くテスト |
| `mise run lint:ci`      | zizmor でワークフローを検査              |
