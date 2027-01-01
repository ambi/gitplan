# エージェント指示

作業を記録するときは `new-issue`、issue を見直して次に着手するものを選ぶときは `triage-issues`、記録した作業に取り組むときは `work-on-issue`、コミットや取り込みを頼まれたときは `end-work` を使う。開発記録は日本語で書く。

## 作業ごとの参照先

編集やレビューの前に、変更の種類に当たる文書と、触れる対象に当たる文書を読む。

| 変更の種類 | 読む文書 |
| --- | --- |
| 今の仕様どおりに直す局所的な不具合修正 | [テスト方針](docs/development/testing.md)を読み、直す前に失敗するテストを書く。仕様や公開契約を変える場合や、認証、認可、テナント境界、暗号、保存データの移行に触れる場合は、次の行に従う |
| 製品の振る舞いを変える（機能追加、上に当たらない不具合修正） | [開発ワークフロー](docs/development/workflow.md)に従い、実装前に[要件](docs/product/prd.md)と[基本設計](docs/design/basic-design.md)の該当箇所を更新する。コードを書く前に[コーディングスタイル](docs/development/coding-style.md)と[テスト方針](docs/development/testing.md)を読む |
| 振る舞いを保って製品のコードを変える（リファクタリング、性能改善） | [既存コードの変更](docs/development/existing-code.md)、[コーディングスタイル](docs/development/coding-style.md) |

製品のコードを変えたら、完了前に[変更の記録](docs/development/change-record.md)に従って仕様への影響を記録する。

| 触れる対象 | 読む文書 |
| --- | --- |
| 型、ポート、副作用、エラー | [モジュールの設計](docs/development/module-design.md) |
| モジュールの責務、公開範囲、依存、データの所有 | [モジュールの境界](docs/development/module-boundaries.md) |
| HTTP の入口、必須の依存の配線、イベントのペイロード、エラー応答 | [HTTP と配線のテスト](docs/development/testing-http.md) |
| 外部の標準や製品との連携、外部へリクエストを送るクライアント | [外部契約のテスト](docs/development/testing-external-contracts.md) |
| ライブラリや開発ツールの追加と削除 | [依存の選び方](docs/development/dependencies.md) |
| R1 の公開前検証と公開 | [R1 の公開前検証と公開手順](docs/development/r1-release.md) |

issue を起票するときは、[issue の分類](docs/development/issue-labels.md)からラベルを選ぶ。利用者から見える振る舞いを決める issue では、[製品と外部制約の調査](docs/development/product-comparison.md)に従って既存の製品と比べる。

## 検査

- 局所検査は `mise run test` で単体テストを実行する。
- 集約検査は `mise run check` で実行する。

その他の検査は [README の検査手順](README.md#検査)を参照する。

## skill のデフォルトと違うところ

- 取り込み方法のデフォルトは直接取り込みとする。`end-work` だけを指定されたら、`main` に取り込んで `origin/main` に push する。
