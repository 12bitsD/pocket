import { isEscaped, readSpecial } from './inline-tokens.js';

function stripOuterPipes(raw) {
  let src = raw;
  if (src.startsWith('|')) {
    src = src.slice(1);
  }
  if (src.endsWith('|') && !isEscaped(src, src.length - 1)) {
    src = src.slice(0, -1);
  }
  return src;
}

function readLiteralSpan(src, idx) {
  const ch = src[idx];
  if (ch !== '$' && ch !== '`') {
    return null;
  }
  const tok = readSpecial(src, idx);
  return tok && (tok.type === 'math' || tok.type === 'code') ? tok : null;
}

export function splitTableRow(line) {
  const src = stripOuterPipes(String(line || '').trim());
  const cells = [];
  let buf = '';
  let idx = 0;
  while (idx < src.length) {
    if (src[idx] === '|' && !isEscaped(src, idx)) {
      cells.push(buf.trim().replaceAll('\\|', '|'));
      buf = '';
      idx += 1;
      continue;
    }
    const tok = readLiteralSpan(src, idx);
    if (tok) {
      buf += src.slice(idx, tok.end);
      idx = tok.end;
    } else {
      buf += src[idx];
      idx += 1;
    }
  }
  cells.push(buf.trim().replaceAll('\\|', '|'));
  return cells;
}
