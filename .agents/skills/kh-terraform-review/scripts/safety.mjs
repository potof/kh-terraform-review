import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';

const maxBytes = 4 * 1024 * 1024;
const badFile = '入力はシンボリックリンクではない通常ファイルを指定してください';
export async function readUtf8(path) {
  if (!(await lstat(path)).isFile()) throw Error(badFile);
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw Error(badFile);
    if (info.size > maxBytes) throw Error('入力は各ファイル 4 MiB 以内に分けてください');
    // Bound the read even if the file changes after stat().
    const bytes = Buffer.alloc(info.size + 1);
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await handle.read(bytes, used, bytes.length - used);
      if (!bytesRead) break;
      used += bytesRead;
    }
    if (used !== info.size) throw Error('読み込み中にファイルが変わりました');
    return new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(0, used));
  } finally {
    await handle.close();
  }
}

// These checks catch common omissions after redaction. Never include the value in errors.
const controls = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\p{Bidi_Control}]/u;
const credential = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{20,}|[?&]X-Amz-Signature=[a-fA-F0-9]{64}/;
const literal = /(?:^|[^a-z0-9])(?:password|passwd|secret|secret[_-]?access[_-]?key|secret[_-]?key|secret[_-]?string|api[_-]?key|token|private[_-]?key)["']?[ \t]*[:=][ \t]*["'](?!<REDACTED(?:_OLD|_NEW)?>["']|\$\{[^}"'\n]+\}["'])[^"'\n]+/i;

export function checkText(text, source) {
  if (controls.test(text)) throw Error(`${source} に制御文字または双方向制御文字があります。可視表記に置き換えてください`);
  if (credential.test(text) || literal.test(text)) {
    throw Error(`${source} に認証情報の疑いがあります。値を <REDACTED> に置き換えてください`);
  }
}

export function checkManuscript(value, depth = 0) {
  if (depth > 32) throw Error('原稿の入れ子が深すぎます');
  if (typeof value === 'string') checkText(value.replaceAll('\r\n', '\n'), '原稿');
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) checkManuscript(item, depth + 1);
  }
}
