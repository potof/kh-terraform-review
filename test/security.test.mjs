import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, stat, symlink, writeFile, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseDiff } from '../.agents/skills/kh-terraform-review/scripts/diff.mjs';
import { render } from '../.agents/skills/kh-terraform-review/scripts/render.mjs';
import { readUtf8 } from '../.agents/skills/kh-terraform-review/scripts/safety.mjs';

const dir = fileURLToPath(new URL('../.agents/skills/kh-terraform-review/', import.meta.url));
const manuscript = join(dir, 'examples/orders.json');
const diff = join(dir, 'examples/orders.diff');
const data = JSON.parse(await readFile(manuscript, 'utf8'));
const patch = await readFile(diff, 'utf8');
const hunks = parseDiff(patch);
const cli = (...args) => spawnSync(process.execPath, [join(dir, 'scripts/render.mjs'), ...args], {encoding:'utf8'});
const marker = 'synthetic-review-marker';
const privateLine = `db_password = "${marker}"`;

test('認証情報の疑いがある削除行、追加行、文脈行を拒否する', () => {
  for (const sign of ['-', '+', ' ']) {
    const changed = patch.replace(new RegExp('^[' + sign + ']  [a-z].*', 'm'), sign + privateLine);
    assert.notEqual(changed, patch);
    assert.throws(() => parseDiff(changed), /認証情報/);
  }
});

test('原稿の値、図、出典に残った認証情報の疑いを検出する', async () => {
  for (const text of [privateLine, 'AKIA' + 'A'.repeat(16), '-----BEGIN ' + 'PRIVATE KEY-----',
    'github_pat_' + 'a'.repeat(24), 'https://example.invalid/?X-Amz-Signature=' + 'a'.repeat(64)]) {
    const raw = structuredClone(data);
    raw.changes[0].evidence = text;
    await assert.rejects(render(raw, hunks), /認証情報/);
    raw.changes[0].evidence = '例';
    raw.diagram[0].nodes[0].detail = text;
    await assert.rejects(render(raw, hunks), /認証情報/);
  }
});

test('マスク済みの値と Terraform の参照式を許容する', () => {
  for (const value of ['"<REDACTED>"', '"<REDACTED_OLD>"', '"<REDACTED_NEW>"', 'var.db_password', '"${var.db_password}"']) {
    const masked = patch.replace('visibility_timeout_seconds = 180', 'db_password = ' + value);
    assert.doesNotThrow(() => parseDiff(masked));
  }
});

test('state、保存済み plan、端末制御文字、双方向制御文字を拒否する', async () => {
  for (const file of ['terraform.tfstate', 'terraform.tfstate.backup', 'prod.tfplan', 'foo\u001b.tf', 'x\u202e.tf']) {
    assert.throws(() => parseDiff(patch.replaceAll('queue.tf',file)), /state|制御文字/);
  }
  await assert.rejects(render({...data, summary:'\u2066説明'}, hunks), /制御文字/);
});

test('入力と図の件数制限を適用する', async () => {
  assert.throws(() => parseDiff(patch + '\n'.repeat(50002)), /行以内/);
  assert.throws(() => parseDiff(patch.repeat(334)), /ブロック/);
  await assert.rejects(render({...data, diagram:[{nodes:Array(257).fill({})}]}, hunks), /256/);
});

test('CSP の許可対象が埋め込まれた CSS と JS のハッシュだけである', async () => {
  const html = await render(data, hunks);
  const digest = s => createHash('sha256').update(s).digest('base64');
  const hash = tag => digest(html.split('<' + tag + '>')[1].split('</' + tag + '>')[0]);
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.equal(policy, `default-src 'none'; style-src 'sha256-${hash('style')}'; script-src 'sha256-${hash('script')}'; base-uri 'none'; form-action 'none'`);
  assert.doesNotMatch(html, /<(?:img|iframe|object|form)\b|\s(?:src|action)=|\shref="(?!#)/i);
  assert.equal(html, await readFile(new URL('../terraform-review-sample.html', import.meta.url), 'utf8'));
});

test('CLI は秘密値をエラーにも HTML にも出力しない', async t => {
  const scratch = await mkdtemp(join(process.cwd(), '.review-test-'));
  const input = join(scratch, 'input.diff'), out = join(scratch,'review.html');
  await writeFile(input, patch.replace('name                       = "orders"', privateLine));
  t.after(async () => { await unlink(input); await rmdir(scratch); });
  for (const result of [cli('--list', input), cli(manuscript, input, out)]) {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /認証情報/);
    assert.ok(!(result.stderr + result.stdout).includes(marker));
  }
  await assert.rejects(stat(out), {code:'ENOENT'});
});

test('入力ファイルの種類とサイズ、出力先のリンクとパーミッションを確認する', async t => {
  const scratch = await mkdtemp(join(process.cwd(), '.review-test-'));
  const target = join(scratch,'target.html'), link = join(scratch,'link.html');
  const huge = join(scratch,'large.diff');
  await writeFile(huge, Buffer.alloc(4 * 1024 * 1024 + 1));
  t.after(async () => { await unlink(huge); await unlink(target); if (process.platform !== 'win32') await unlink(link); await rmdir(scratch); });
  await assert.rejects(readUtf8(huge), /4 MiB/);
  await assert.rejects(readUtf8(scratch), /通常ファイル/);
  if (process.platform !== 'win32') {
    await symlink(target, link);
    await assert.rejects(readUtf8(link), /通常ファイル/);
    assert.notEqual(cli(manuscript, diff, link).status, 0);
    await assert.rejects(stat(target), {code:'ENOENT'});
  }
  assert.equal(cli(manuscript, diff, target).status, 0);
  if (process.platform !== 'win32') assert.equal((await stat(target)).mode & 0o777, 0o600);
});
