import { checkText } from './safety.mjs';

// Parse ordinary UTF-8 unified patches. Keep the code as data, including leading + and -.
function fileName(line, prefix) {
  const name = line.slice(4).split('\t')[0];
  if (name === '/dev/null') return null;
  if (!name || name.startsWith('"')) throw Error('パスを確認してください。Git では -c core.quotePath=false を使用します。');
  const path = name.startsWith(prefix) ? name.slice(2) : name;
  if (!path || path.length > 1024) throw Error('パスの長さを確認してください');
  if (/\.(?:tfstate|tfplan)(?:[./]|$)/i.test(path)) throw Error('state と保存済み plan は差分から除外してください');
  return path;
}

export function parseDiff(text) {
  const normalized = text.replaceAll('\r\n', '\n');
  checkText(normalized, '差分');
  const lines = normalized.split('\n', 50002);
  if (lines.length > 50001) throw Error('差分を 50,000 行以内に分けてください');
  const hunks = [];
  let oldFile, newFile, waiting = false;
  let i = 0;
  function error(reason) {
    throw Error(`diff L${i + 1} 付近 — ${reason}`);
  }
  while (i < lines.length) {
    const row = lines[i];
    if (row === '') { i++; continue; }
    if (row.startsWith('diff --git ')) {
      if (waiting) error('直前のファイルに差分本文がありません');
      oldFile = newFile = undefined;
      waiting = true;
      i++;
      continue;
    }
    if (/^(index |new file mode |deleted file mode |similarity index |rename (from|to) )/.test(row)) {
      i++;
      continue;
    }
    if (row.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ')) {
      if (waiting && oldFile !== undefined) error('直前のファイルに差分本文がありません');
      oldFile = fileName(row, 'a/');
      newFile = fileName(lines[i + 1], 'b/');
      if (!oldFile && !newFile) error('変更前後のパスがありません');
      waiting = true;
      i += 2;
      continue;
    }
    const header = row.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/);
    if (!header || oldFile === undefined) error('通常の unified diff を指定してください。バイナリ、モード変更、移動のみの差分は別途確認します');
    const [, oldStart, oldCount = '1', newStart, newCount = '1'] = header;
    const before = [], after = [];
    if ([oldStart, oldCount, newStart, newCount].some(n => !Number.isSafeInteger(+n))) error('行番号が不正です');
    if ((+oldCount && (!oldFile || !+oldStart)) || (+newCount && (!newFile || !+newStart))) error('ファイルと行番号が一致しません');
    i++;
    let changed = false;
    while (before.length < +oldCount || after.length < +newCount) {
      const line = lines[i];
      if (!line || ![' ', '-', '+'].includes(line[0])) error('差分の行数または先頭記号を確認してください');
      const sign = line[0];
      const entry = { text: line.slice(1), changed: sign !== ' ' };
      changed ||= entry.changed;
      if (sign !== '+') before.push(entry);
      if (sign !== '-') after.push(entry);
      i++;
      if (lines[i]?.startsWith('\\ ')) {
        entry.noNewline = true;
        i++;
      }
    }
    if (!changed || before.length !== +oldCount || after.length !== +newCount) error('差分の行数が不正です');
    if (hunks.length >= 1000) throw Error('差分を 1,000 ブロック以内に分けてください');
    hunks.push({
      id: hunks.length + 1,
      before: { file: oldFile, start: +oldStart, rows: before },
      after: { file: newFile, start: +newStart, rows: after }
    });
    waiting = false;
  }
  if (waiting) error('差分本文がありません');
  if (!hunks.length) throw Error('比較できる差分がありません');
  return hunks;
}

export function location(side) {
  if (!side.file) return 'ファイルなし';
  if (!side.rows.length) return side.file + '（該当行なし）';
  const end = side.start + side.rows.length - 1;
  return `${side.file} L${side.start}${end === side.start ? '' : '–' + end}`;
}
