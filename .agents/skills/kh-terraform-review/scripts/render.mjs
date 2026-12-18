import { realpath, writeFile } from 'node:fs/promises';
import { checkManuscript, readUtf8 } from './safety.mjs';
import { createHash } from 'node:crypto';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { drawDiagram } from './diagram.mjs';
import { parseDiff, location } from './diff.mjs';

const levels = new Map([['fix', '要修正'], ['question', '要確認'], ['ok', '指摘なし']]);
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const prose = s => escape(s).replace(/`([^`\n]+)`/g, '<code>$1</code>');
const hash = s => "'sha256-" + createHash('sha256').update(s).digest('base64') + "'";
const cardId = index => index < 26 ? String.fromCharCode(65 + index) : 'P' + (index + 1);

function required(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw Error(`${name} を入力してください`);
  return value;
}

function list(value, name) {
  if (!Array.isArray(value) || !value.length) throw Error(`${name} は1件以上必要です`);
  return value;
}

function codePanel(side, after) {
  const name = after ? '変更後' : '変更前';
  const sign = after ? '+' : '−';
  const rows = side.rows.map(({ text, changed, noNewline }, index) => {
    const end = noNewline ? '<small>末尾改行なし</small>' : '';
    return `<span class="line${changed ? ' edited' : ''}"><span class="num" aria-hidden="true">${side.start + index}</span><b aria-hidden="true">${changed ? sign : ''}</b><code>${escape(text)}${end}</code></span>`;
  }).join('');
  const empty = side.file ? (after ? '該当行を削除' : '該当行なし（追加）') : (after ? 'ファイルを削除' : 'ファイルなし（新規）');
  const body = rows ? `<div class="code-scroll" role="region" aria-label="${name}のコード"><div>${rows}</div></div>`
    : `<div class="empty">${empty}</div>`;
  const path = side.file ? `<span>${escape(location(side))}</span>` : '';
  return `<section class="panel ${after ? 'after' : 'before'}"><h3>${name}${path}</h3>${body}</section>`;
}

function card(id, title, contents, level = '') {
  const badge = level ? `<span class="verdict ${level}">${levels.get(level)}</span>` : '';
  return `<section id="card-${id}" class="card">
    <header><a class="card-id" href="#card-${id}">${id}</a><h2>${escape(title)}</h2>${badge}
      <button class="comment" aria-controls="note-${id}" aria-expanded="false" title="メモを書く" aria-label="${id} にメモを書く" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14q2 0 2 2v10q0 2-2 2h-9l-6 4v-4q-1 0-1-2V6q0-2 2-2Z"/></svg>
      </button>
    </header>
    ${contents}
    <label class="note" id="note-${id}" hidden>レビュー用メモ<textarea rows="3" spellcheck="false" autocomplete="off" placeholder="質問や確認結果を書きます。ファイルには保存されません。"></textarea></label>
  </section>`;
}

function explain(change) {
  const blocks = [
    ['review', 'レビューの判断材料'], ['terraform', 'Terraform の読み方'],
    ['aws', 'AWS での挙動'], ['verify', '確認方法']
  ];
  if (change.evidence) blocks.push(['evidence', '根拠']);
  return blocks.map(([key, label]) =>
    `<section class="${key}"><h3>${label}</h3><p>${prose(required(change[key], key))}</p></section>`
  ).join('');
}

function article(data, hunks) {
  const ids = new Map(), covered = new Set();
  list(data.changes, 'changes').forEach(({id}, i) => {
    if (ids.has(required(id, 'change.id'))) throw Error('変更 ID が重複しています');
    ids.set(id, cardId(i + 1));
  });
  const drawings = list(data.diagram, 'diagram').map(d => drawDiagram(d, ids, escape, required)).join('');
  const overview = card('A', 'アーキテクチャ概要', `<div class="overview">${drawings}
    <div class="meta"><p><strong>比較範囲</strong>${prose(required(data.scope, 'scope'))}</p>
    <p><strong>検証状況</strong>${prose(required(data.verification, 'verification'))}</p></div></div>`);
  const detail = data.changes.map(change => {
    if (!levels.has(change.level)) throw Error('level は fix / question / ok のいずれかです');
    const diff = list(change.hunks, 'hunks').map(id => {
      if (!Number.isInteger(id) || !hunks[id - 1] || covered.has(id)) throw Error('差分番号が不正または重複しています');
      covered.add(id);
      const {before, after} = hunks[id - 1];
      return `<div class="pair">${codePanel(before, false)}${codePanel(after, true)}</div>`;
    }).join('');
    return card(ids.get(change.id), required(change.title, 'change.title'),
      `<div class="split"><div class="diff">${diff}</div><div class="explain">${explain(change)}</div></div>`, change.level);
  }).join('\n');
  const missing = hunks.filter(h => !covered.has(h.id));
  if (missing.length) throw Error('解説のない差分番号 — ' + missing.map(h => h.id).join(', '));
  return overview + detail;
}

function tools() {
  return `<div class="tools" hidden>
    <div class="group" role="group" aria-label="テーマ">
      <button data-mode="light" aria-pressed="true">ライト</button><button data-mode="dark" aria-pressed="false">ダーク</button>
    </div>
    <div class="group" role="group" aria-label="文字サイズ">
      <button data-step="-1" aria-label="文字を小さく">A−</button><button data-step="1" aria-label="文字を大きく">A＋</button>
    </div>
    <button id="collect" aria-expanded="false" aria-controls="notes" disabled>メモをまとめる</button>
  </div>`;
}

export async function render(data, hunks) {
  checkManuscript(data);
  const [css, js] = await Promise.all(['theme.css', 'controls.js'].map(file =>
    readUtf8(new URL('../assets/' + file, import.meta.url)).then(s => s.replaceAll('\r\n', '\n'))));
  const csp = `default-src 'none'; style-src ${hash(css)}; script-src ${hash(js)}; base-uri 'none'; form-action 'none'`;
  const title = escape(required(data.title, 'title'));
  return `<!doctype html>
<html lang="ja" data-mode="light">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="format-detection" content="telephone=no">
<title>${title}</title>
<style>${css}</style>
</head>
<body><main id="top">
<header class="intro"><h1>${title}</h1>${tools()}</header>
<p class="summary">${prose(required(data.summary, 'summary'))}</p>
<div id="notes" hidden>
<label>レビュー用メモの一覧<textarea rows="5" readonly spellcheck="false" autocomplete="off"></textarea></label>
<button id="copy">コピー</button><span id="feedback" role="status"></span>
</div>
${article(data, hunks)}
<footer><a href="#top">先頭に戻る ↑</a><span>Terraform Review</span></footer>
</main><script>${js}</script></body>
</html>
`;
}

async function main(args) {
  if (args[0] === '--list' && args.length === 2) {
    const hunks = parseDiff(await readUtf8(args[1]));
    for (const h of hunks) console.log(`${h.id}  ${location(h.before)} → ${location(h.after)}`);
    return;
  }
  const [json, patch, output] = args;
  if (args.length !== 3 || extname(output) !== '.html') throw Error('node render.mjs --list INPUT.diff  /  node render.mjs REVIEW.json INPUT.diff OUTPUT.html');
  let data;
  try {
    data = JSON.parse(await readUtf8(json));
  } catch (err) {
    if (err instanceof SyntaxError) throw Error('原稿の JSON が不正です');
    throw err;
  }
  const result = await render(data, parseDiff(await readUtf8(patch)));
  await writeFile(output, result, {flag: 'wx', mode: 0o600});
  console.log(resolve(output));
}

const entry = process.argv[1] && await realpath(process.argv[1]).catch(() => null);
if (entry && import.meta.url === pathToFileURL(entry).href) {
  main(process.argv.slice(2)).catch(err => {
    console.error(err.code === 'EEXIST' ? '出力ファイルが既にあります。別の名前を指定してください。' : err.message);
    process.exitCode = 1;
  });
}
