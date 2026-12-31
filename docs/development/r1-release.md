# R1 の公開前検証と公開手順

## 概要

R1 の性能は、実 Project の読み込みと 500 タスクの模擬テストを組み合わせて確認します。開発者本人の試用には GitHub Pages の URL を使います。UI の使い勝手は試用後のフィードバックで見直し、第三者に利用を案内する前に専用オリジンへ移します。[R1 の公開条件](https://github.com/ambi/gitplan/issues/6)

## 公開前の検証

1. 対象のコミットで `mise run check` を実行します。検査の結果と対象のコミットを公開の作業記録に残します。
2. 手元で使える実 Project で読み込みを計測し、500 タスクのブラウザ側の性能は模擬応答で確認します。API の時間は、実測した各要求の時間と 500 タスク時のページ数を使って見積もります。初回 5 秒と再訪時 1 秒の目標に対し、実測した範囲と見積もりの前提を[測定記録](../design/measurements.md)に残します。
3. 検証用 Project で初期設定、10 タスクの追加、GitHub への反映を確認します。つまずいた操作や待ち時間が気になった操作を記録します。[UX-7](../product/prd.md#使いやすさの基準) の時間目標は、初めて使う人が参加できる段階で確認します。
4. Chrome、Firefox、Safari で公開候補のビルドを開き、編集・反映と書き出しを確認します。

組織での利用を案内する前に、組織の検証用 Project で接続、権限、主な読み書きを確認します。この検証は [Issue #1](https://github.com/ambi/gitplan/issues/1) で扱います。

## 静的サイトの公開

新しい公開先を使い始めるときは、公開先のアカウント、URL、デプロイするコミット、実施時期を Issue #6 に書き、作業前に承認を得ます。公開時に知らせる相手も、そのときに決めます。承認済みの GitHub Pages の試用サイトは、`main` に push するたびに自動で更新します。

### GitHub Pages を使う場合

開発者本人の試用には、公開リポジトリ `ambi/gitplan` から `https://ambi.github.io/gitplan/` に配信します。同じ `ambi.github.io` 上のページからブラウザに保存したトークンや計画のキャッシュを読めるため、開発者が同じオリジンの配信内容を管理する間の試用先とします。[GitHub Pages の利用条件](https://docs.github.com/en/pages/getting-started-with-github-pages) [同一オリジンポリシー](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy)

1. `origin/main` を取得し、試用時に GitHub に保存した設定を含む最新の `main` に変更を取り込みます。取り込み結果に対して `mise run check` を実行し、成功したコミットを `main` に push します。
2. `ambi/gitplan` の Pages の公開元に GitHub Actions を設定します。`main` に push すると `pages.yml` が `mise run check` を実行し、通過したら `dist/` を配信します。検査に落ちたコミットは配信せず、公開サイトは前のバージョンのまま残ります。push せずに配信し直すときは、`gh workflow run pages.yml --repo ambi/gitplan --ref main` を実行します。
3. 初回の公開では、公開 URL が HTTPS で応答し、`/gitplan/` 配下で JavaScript と CSS が読み込まれることを確認します。検証用 Project で接続、起動、編集、書き出しを確かめます。URL、コミット、実施時刻、検査結果を Issue #6 に記録します。問題が出たら Pages を停止します。2 回目以降の更新では、`pages.yml` の成功を確認します。更新後に問題が出たら、原因のコミットを `main` で取り消して push します。

第三者への案内に使う専用オリジンは、次の手順で設定します。

GitPlan 専用のサブドメインを GitHub Pages のカスタムドメインに設定します。ソースを置く非公開リポジトリで Pages が使える契約なら、そのリポジトリの GitHub Actions で `dist/` をビルドして配信できます。公開用リポジトリを別に設ける場合は、そこに配信する静的ファイルを置きます。[GitHub Pages の利用条件とカスタムドメイン](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/about-custom-domains-and-github-pages)

1. GitPlan 専用のホスト名を決め、GitHub でドメインの所有権を確認します。Pages の設定にホスト名を入力し、DNS の `CNAME` を `<所有者>.github.io` に向けます。DNS の反映後に HTTPS を有効にします。[カスタムドメインの設定手順](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)
2. Pages の公開元を GitHub Actions に設定します。検査を通過したコミットから `dist/` をビルドし、Pages のアーティファクトとしてアップロードします。公開ジョブに `pages: write` と `id-token: write` を付け、`github-pages` 環境へデプロイします。[GitHub Actions での公開手順](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
3. 公開 URL で接続、編集、反映、書き出しを検証用 Project で確認します。URL、コミット、公開時刻、結果を Issue #6 に記録します。問題が出たら、動作確認済みのアーティファクトを再配信するか、初回公開であればサイトを非公開にします。

### Cloudflare Pages を使う場合

Cloudflare Pages を公開先にする場合は、GitPlan 専用の Direct Upload プロジェクトを使います。配信するファイルは `dist/` のビルド成果物です。[Cloudflare Pages の Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)

1. 検証済みのコミットを新しい作業ツリーにチェックアウトし、`mise run build` で静的ファイルを作ります。`dist/index.html` と、そこから参照する JavaScript と CSS がそろっていることを確認します。
2. Cloudflare の Workers & Pages で、承認された GitPlan 専用プロジェクトを選びます。初回は Direct Upload で作成し、割り当てられたオリジンを確認します。
3. `dist/` をプレビューデプロイにアップロードします。HTTPS で開けること、画面が表示されること、接続と読み込み、主要な編集、書き出しが動くことを検証用 Project で確認します。
4. 同じ成果物を本番にデプロイします。公開 URL をブラウザで開き、GitPlan 専用の HTTPS オリジンであることと、プレビューで行った主要操作が動くことを確認します。
5. 公開 URL、コミット、デプロイ ID、時刻、検査結果を Issue #6 に記録します。

事前検証やプレビューで問題が出たら、本番公開に進む前に解消します。本番確認で問題が出たら、動作確認済みの本番デプロイがある場合は Cloudflare のデプロイ一覧から切り戻します。初回公開で切り戻し先がないときの公開停止方法は、公開前にアカウント管理者と決めます。[Cloudflare Pages の切り戻し](https://developers.cloudflare.com/pages/configuration/rollbacks/)
