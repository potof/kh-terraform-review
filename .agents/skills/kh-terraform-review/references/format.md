# HTML 原稿の書式

変換器は [差分](../examples/orders.diff) と [解説](../examples/orders.json) を組み合わせる。HTML の閲覧にはブラウザーだけが必要。図や見出しは JavaScript が無効でも読める。

## 差分を準備する

機密を含まないことを確認した範囲で UTF-8 の unified diff を用意する。Git の例では `BASE` と `HEAD_SHA` は確認したコミット、`PATH_TO_REVIEW` は対象のパスとする。複数のパスも指定できる。以下は PR 用。未コミットの変更を含める場合は比較方法を差し替える。

```sh
git --no-pager --literal-pathspecs -c core.quotePath=false diff --no-color --no-ext-diff --no-textconv --no-renames \
  --src-prefix=a/ --dst-prefix=b/ --unified=3 "$BASE...$HEAD_SHA" -- "$PATH_TO_REVIEW"
```

- 調査中のコードをそのままファイルに落とさない。機密を除いてから `review.diff` に保存する。秘密値が変わった事実は、たとえば `<REDACTED_OLD>` と `<REDACTED_NEW>` で区別する。
- `--- a/…`、`+++ b/…` と `@@ -旧開始行,行数 +新開始行,行数 @@` のヘッダーを残す。文脈行の先頭は空白、削除は `-`、追加は `+`。新規ファイルは旧パス、削除ファイルは新パスを `/dev/null` にする。未追跡は通常ファイルであることを確認し、`git --no-pager diff --no-ext-diff --no-textconv --no-index -- /dev/null path/to/file.tf` などで別途取得する。差がある場合の終了コードは 1。
- 入力ファイルはそれぞれ 4 MiB までの通常ファイルを使う。差分は 50,000 行・1,000 ブロック、図は1図あたり 256 要素まで。超過時は機能ごとに分割し、すべての範囲の対応を明示する。制御文字や双方向制御文字を含む場合はコードポイントを見える形で記し、元との差を説明する。
- 一つの `@@` ブロックが一つの差分番号になる。独立した変更が結合されたら文脈行数を減らす。逆に文脈が足りなければ入力を読み直し、解説に周辺の根拠を補う。変更前と変更後の抜粋しかない場合は両者を比較し、行番号が抜粋内の番号であることを `scope` に明記する。
- パス変更は `--no-renames` の削除・追加を一緒に扱い、移動と明記する。ファイルの削除と AWS 資源の削除を区別する。モードだけの変更、バイナリ、対象外のファイルは別途確認し、その扱いを `scope` や `verification` に書く。無関係なコードをでっち上げない。
- `node "$SKILL/scripts/render.mjs" --list review.diff` で番号と前後の範囲を確認する。変換器が検証できるのは入力した差分の範囲。実際の変更一覧との突き合わせは別に行う。

## JSON を書く

以下は1か所の変更を記述する例。値やファイル名は架空。説明中のインラインコードはバッククォートで囲む。改行は `\n` で表す。HTML や外部 URL は文字列として表示される。

```json
{
  "title": "ログの保持期間を2週間に延長",
  "summary": "障害調査で先週より前のログも参照できます。",
  "scope": "例示用の開発環境 · logs.tf",
  "verification": "静的な確認のみ。plan は未確認。",
  "diagram": [{
    "scope": "ログの保存先。接続の変更なし",
    "nodes": [
      {"id":"logs","service":"CloudWatch Logs","name":"API ログ","detail":"7日 → 14日","state":"change","ref":"days"}
    ]
  }],
  "changes": [{
    "id":"days",
    "title":"ログの保持期間を7日から14日に変更",
    "hunks":[1],
    "level":"ok",
    "review":"調査に必要な14日分を残せる設定です。保存量の増加を見込みます。",
    "terraform":"`retention_in_days = 14` の左辺は引数名、右辺は日数を表す数値です。値を直接書いているので、変数の上書きによる環境差はありません。",
    "aws":"期限が来てすでに削除されたログは復元されません。変更直後から14日分を参照できるわけではありません。",
    "verify":"plan で対象ロググループの `retention_in_days` が 7 から 14 に変わり、削除や置換がないか確かめます。"
  }]
}
```

- `changes` は表示順。`id` は原稿内で一意の文字列。`hunks` に1始まりの整数を並べる。各差分番号をちょうど1回だけ割り当てる。`level` は `fix`、`question`、`ok` のどれか。上記に加えて任意の文字列 `evidence` で根拠を補える。
- `diagram` はカード A 内に縦に並ぶ図の配列。`scope` は境界や経路を表す短い見出し。1図につき起点を1個だけ置く。他のノードには `parent` で親の `id`、`via` で矢印の意味を短く指定する。同じ親から複数に分岐できる。通常は親から子へ描く。逆向きは `reverse: true`。合流や往復は、共通の資源名を使って経路ごとの図に分ける。
- 各ノードには図内で一意の `id`、`service`、`name` が必須。`detail` に変更前後の値と単位を記入する。`kind` は `resource`（既定）、`client`、`queue`、`compute`、`database`、`network`、`storage`、`access`。汎用の線画を表示する。
- ノードの `state`、矢印の `viaState` は `same`（既定）、`add`、`change`、`remove`。ノードの `ref`、矢印の `viaRef` は `changes` 内の `id` を指定する。例として `"ref":"days"` は上の変更カード B にリンクされる。カード記号は自動で割り当てる。長い経路は読みやすい位置で分け、推測の接続を足さない。
