# エージェント指示

作業を記録するときは `new-issue`、記録した作業に取り組むときは `work-on-issue` を使う。

## 開発プロセスの設定

| 設定項目 | 値 |
| --- | --- |
| 開発記録の言語 | 日本語 |
| リモート issue の管理先 | GitHub Issues（https://github.com/ambi/gitplan/issues） |
| ローカル issue の Git 管理 | 追跡しない |
| 設計文書 | 要件は `docs/product/prd.md`、基本設計は `docs/design/basic-design.md` |
| 局所検査 | `mise run test`（単体テスト）。検査の入口は [README](README.md#検査) |
| 集約検査 | `mise run check` |
