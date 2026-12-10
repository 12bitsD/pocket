function leadingCut(line) {
  if (line.startsWith('  ')) {
    return 2;
  }
  return line.startsWith('\t') || line.startsWith(' ') ? 1 : 0;
}

function mapIndentedLines(lines, outdent) {
  let firstDelta = 0;
  const mapped = lines.map((line, idx) => {
    if (!outdent) {
      if (idx === 0) {
        firstDelta = 2;
      }
      return `  ${line}`;
    }
    const cut = leadingCut(line);
    if (idx === 0) {
      firstDelta = -cut;
    }
    return line.slice(cut);
  });
  return { text: mapped.join('\n'), firstDelta };
}

export function indentTextareaLines(ta, outdent) {
  const anchor = Math.max(0, ta.selectionStart - 1);
  const start = ta.value.lastIndexOf('\n', anchor) + 1;
  const endIdx = ta.value.indexOf('\n', ta.selectionEnd);
  const end = endIdx < 0 ? ta.value.length : endIdx;
  const { text, firstDelta } = mapIndentedLines(
    ta.value.slice(start, end).split('\n'),
    outdent
  );
  ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
  const selStart = Math.max(start, ta.selectionStart + firstDelta);
  const selEnd = ta.selectionStart === ta.selectionEnd
    ? selStart
    : start + text.length;
  ta.setSelectionRange(selStart, selEnd);
}
