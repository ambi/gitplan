# GitPlan

GitPlan は、GitHub Projects のタスクを表とガントチャートで管理するためのアプリです。既存の Project を開き、表で WBS を編集して GitHub に反映できます。

## 開発環境の準備

[mise](https://mise.jdx.dev/getting-started.html) と、ブラウザテスト用の Google Chrome または Chromium をインストールしてください。標準外の場所に Chrome をインストールしている場合は、環境変数 `BUN_CHROME_PATH` で実行ファイルを指定できます。

リポジトリのルートで実行します。

```sh
mise install
mise exec -- bun install --frozen-lockfile
mise run dev
```

ターミナルに表示される URL（デフォルトは `http://127.0.0.1:3000/`）をブラウザで開きます。

## GitHub Project を開く

1. GitPlan を開き、GitHub の個人アクセストークンを入力します。個人の Project には classic、組織の Project には fine-grained を使います。必要な権限は接続画面に記載しています。
2. 組織の Project を開く場合は、トークン作成時に選んだ組織名も入力して接続します。
3. 一覧から Project を選んで開きます。ガントチャートは日、週、月で切り替えられます。

チームで使う計画を準備するには、Project を開いて「計画を初期設定」を選びます。設定用リポジトリと、開始予定日・終了予定日に使う日付フィールドを指定し、追加するフィールド、設定ファイル、Project README の追記を確認して保存してください。設定用リポジトリは最初のコミットが済んでいるものを使います。ほかの利用者が同じ計画を開くには、そのリポジトリの読み取り権限が必要です。

計画を開いて「WBS を編集」を選ぶと、表でタスクを追加、改名、並べ替え、階層の変更、計画からの取り外しができます。Shift を押しながらタスクを選ぶか、タスクにフォーカスして Shift+↑↓ を押すと、範囲を選べます。選んだタスクをコピーして新しいタスクとして貼り付けたり、未完了の自動タスクの期間をまとめて変更したりできます。「コマンド」または Cmd/Ctrl+K で操作を検索できます。

下書きと反映方式は、同じブラウザで計画を開き直すと復元されます。デフォルトの手動では「反映内容を確認」から GitHub に反映します。自動に切り替えると、最後の編集から 2 秒後に反映します。GitHub 側でも同じ項目を変更した場合は、残す内容を選べます。反映には Projects と対象リポジトリの Issues への書き込み権限が必要です。

表の「表示列」で列の表示と並び順を変更できます。「印刷・PDF」または「SVG を保存」では、その列とガントチャートに表示中の期間を使います。

トークンはデフォルトでタブを閉じると消えます。保存する設定を選んだ場合は、画面上部の「トークンを削除して切断」で削除できます。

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
