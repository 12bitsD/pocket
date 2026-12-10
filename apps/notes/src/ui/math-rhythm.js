const PARA_SELECTOR = 'p, li, blockquote, aside';

function measureTallParagraphs(root) {
  const tall = new Set();
  for (const span of root.querySelectorAll('.inline-math')) {
    const para = span.closest(PARA_SELECTOR);
    if (!para || tall.has(para)) {
      continue;
    }
    const h = span.getBoundingClientRect().height;
    const fontSize =
      parseFloat(globalThis.getComputedStyle(para).fontSize) || 16;
    if (h > fontSize * 1.35) {
      tall.add(para);
    }
  }
  return tall;
}

export function normalizeMathRhythm(root) {
  if (typeof globalThis.getComputedStyle !== 'function') {
    return;
  }
  const tall = measureTallParagraphs(root);
  for (const el of root.querySelectorAll('.has-tall-math')) {
    if (!tall.has(el)) {
      el.classList.remove('has-tall-math');
    }
  }
  for (const el of tall) {
    el.classList.add('has-tall-math');
  }
}
