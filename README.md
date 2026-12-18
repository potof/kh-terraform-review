# kh-terraform-review

Terraform の差分を自分でレビューするための Codex スキルです。AWS の構成図から変更カードに移動できます。左で実際のコードを比較しながら、右で「この式をどう読むか」「AWS で何が起こるか」「マージ前に何を確認するか」を追えます。狭い画面ではコードと解説が縦に並びます。

[完成サンプル](terraform-review-sample.html) は架空の SQS と Lambda の変更です。図の B は不可視時間の変更、C は新しい退避先、D は両者を結ぶルールです。カードの吹き出しでメモを入力し、「メモをまとめる」でファイル名・行番号と一緒にコピーできます。入力内容は保存されないため、ページを閉じる前に必要なメモをコピーしてください。

## Codex で使う

このプロジェクトでは [.agents/skills/kh-terraform-review](.agents/skills/kh-terraform-review/SKILL.md) に配置済みです。ほかの環境で使う場合は、信頼できる版のこのフォルダーをまるごとコピーします。

- 個人用なら `~/.agents/skills/kh-terraform-review/SKILL.md`
- 特定のリポジトリ用なら `.agents/skills/kh-terraform-review/SKILL.md`

生成には Node.js 22 以上を用意します。追加のパッケージや `kh-html-explainer` のインストールは不要です。Codex で対象リポジトリを開き、例のように依頼します。

> $kh-terraform-review このブランチと main の差分をレビューしたいです。Terraform の式を読み解きながら、AWS で変わる挙動と確認事項を HTML にしてください。

> $kh-terraform-review この PR の変更と、添付の機密を除いた plan を照合してください。削除や置換の有無、他環境に波及する変更を重点的に見たいです。

スキルが一覧に出ない場合は `SKILL.md` のパスを指定できます。Codex が対象コードを読み、図と解説を作ります。変換器は差分と解説から HTML を組み立て、入力した差分への説明漏れや重複を検出します。実際の PR の網羅性や機密の除去は変換前に確認します。

実案件の資料には削除前のコードも含まれます。事前に [安全な使い方と自動検査の範囲](SECURITY.md) を確認してください。

![サンプルの概要図とコード比較](preview.png)

## サンプルの再生成

このプロジェクトのルートで実行します。出力先に既存ファイルがあると停止するため、新しい名前を指定してください。

```sh
SKILL=.agents/skills/kh-terraform-review
node "$SKILL/scripts/render.mjs" --list "$SKILL/examples/orders.diff"
node "$SKILL/scripts/render.mjs" "$SKILL/examples/orders.json" "$SKILL/examples/orders.diff" review.html
node --test
```

原稿の詳細は [format.md](.agents/skills/kh-terraform-review/references/format.md) にあります。テーマと操作方法は [kh-html-explainer](https://github.com/potof/kh-html-explainer) を参考にしました。図には汎用アイコンを使い、スタイルと操作用スクリプトを HTML に埋め込んでいます。閲覧時のネットワーク接続は不要です。
