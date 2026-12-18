import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rmdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseDiff, location } from '../.agents/skills/kh-terraform-review/scripts/diff.mjs';
import { render } from '../.agents/skills/kh-terraform-review/scripts/render.mjs';

const dir = new URL('../.agents/skills/kh-terraform-review/', import.meta.url);
const patch = await readFile(new URL('examples/orders.diff', dir), 'utf8');
const data = JSON.parse(await readFile(new URL('examples/orders.json', dir), 'utf8'));
const hunks = parseDiff(patch);

test('変更前後と新規ファイルを復元する', () => {
  assert.equal(hunks.length, 3);
  assert.equal(location(hunks[0].before), 'queue.tf L1–5');
  assert.equal(hunks[0].before.rows[2].text.trimEnd().slice(-3), '180');
  assert.match(hunks[0].after.rows[2].text, /worker\.timeout \* 2$/);
  assert.equal(hunks[0].after.rows[3].changed, false);
  assert.equal(hunks[1].before.file, null);
  assert.equal(hunks[1].after.rows.length, 4);
  assert.deepEqual(parseDiff(patch.replaceAll('\n', '\r\n')), hunks);
});

test('行数省略、複数箇所、行の削除、ファイルの削除と末尾改行を扱う', async () => {
  const changes = parseDiff('--- a/変更.tf\n+++ b/変更.tf\n@@ -2 +2 @@\n-foo\n+bar\n@@ -30 +29,0 @@\n--- item\n--- a/old.tf\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n\\ No newline at end of file\n');
  assert.equal(location(changes[0].after), '変更.tf L2');
  assert.equal(changes[1].before.rows[0].text, '-- item');
  assert.equal(location(changes[1].after), '変更.tf（該当行なし）');
  const html = await render(data, changes);
  assert.match(html, /該当行を削除/);
  assert.match(html, /ファイルを削除/);
  assert.match(html, /末尾改行なし/);
});

test('ヘッダーと一致しない差分や空入力を拒否する', () => {
  for (const bad of ['', 'diff --git a/a b/a', '--- a/a\n+++ b/a\n@@ -1 +1 @@\n-a\n',
    '--- a/a\n+++ b/a\n@@ -0,0 +0,0 @@', patch + '+extra\n', patch + 'Binary files differ\n']) {
    assert.throws(() => parseDiff(bad));
  }
});

test('図から対応するカードに移動でき、1件の判断に複数の差分をまとめられる', async () => {
  const combined = structuredClone(data);
  combined.changes[1].hunks.push(3);
  combined.changes.pop();
  combined.diagram[0].nodes[3].viaRef = 'retention';
  const html = await render(combined, hunks);
  assert.equal(html.match(/class="pair"/g).length, 3);
  assert.equal(html.match(/class="split"/g).length, 2);
  assert.match(html, /class="wire add" href="#card-C"/);
  assert.ok(html.indexOf('class="overview"') < html.indexOf('class="split"'));
  assert.equal(html, await render(combined, hunks));
});

test('未割当、二重計上、参照漏れ、図の循環、解説漏れで中止する', async () => {
  for (const change of [
    d => d.changes[0].hunks = [2], d => d.changes[1].hunks = [4],
    d => d.changes[0].hunks = [1, 3], d => d.diagram[0].nodes[3].viaRef = 'absent',
    d => d.diagram[0].nodes[1].parent = 'worker', d => d.changes[0].terraform = ' ',
    d => d.changes[0].aws = undefined, d => d.changes[1].level = 'maybe'
  ]) {
    const bad = structuredClone(data);
    change(bad);
    await assert.rejects(render(bad, hunks));
  }
  await assert.rejects(render(data, [...hunks, {...hunks[0], id: 4}]), /解説のない差分番号 — 4/);
});

test('差分、原稿、図の文字列をマークアップとして実行しない', async () => {
  const unsafe = '</style><script>alert(1)</script><img src="x">';
  const raw = structuredClone(data);
  raw.title = raw.changes[0].review = raw.diagram[0].nodes[0].name = unsafe;
  const html = await render(raw, parseDiff(patch.replace('180', unsafe)));
  assert.ok(!html.includes(unsafe));
  assert.equal(html.match(/<script>/g).length, 1);
  assert.ok(!html.includes('<img'));
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /default-src 'none'; style-src 'sha256-/);
});

test('CLI で番号を出力し、上書きを防止する', async t => {
  const cli = (...args) => spawnSync(process.execPath, ['scripts/render.mjs', ...args], {cwd: fileURLToPath(dir), encoding:'utf8'});
  const listing = cli('--list', 'examples/orders.diff');
  assert.equal(listing.status, 0);
  assert.match(listing.stdout, /3  ファイルなし → redrive.tf L1–7/);
  const scratch = await mkdtemp(join(process.cwd(), '.review-test-'));
  const path = join(scratch, 'result.html');
  t.after(async () => { await unlink(path); await rmdir(scratch); });
  assert.equal(cli('examples/orders.json', 'examples/orders.diff', path).status, 0);
  const already = cli('examples/orders.json', 'examples/orders.diff', path);
  assert.notEqual(already.status, 0);
  assert.match(already.stderr, /既にあります/);
  assert.equal(await readFile(path, 'utf8'), await render(data, hunks));
});
