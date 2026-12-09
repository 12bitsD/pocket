import { escapeHtml } from './latex.js';
import { tokenizeInline } from './inline-tokens.js';
import { mathEngine } from './math-engine.js';

const TOKEN_RENDERERS = Object.freeze({
  text: (t) => escapeHtml(t.content),
  br: () => '<br>',
  code: (t) => `<code class="inline-code">${escapeHtml(t.content)}</code>`,
  mention: (t) => `<span class="mention-chip">${escapeHtml(t.content)}</span>`,
  tag: (t) => `<span class="tag-inline">${escapeHtml(t.content)}</span>`
});

function renderToken(tok, renderMath) {
  const simple = TOKEN_RENDERERS[tok.type];
  if (simple) {
    return simple(tok);
  }
  if (tok.type === 'math') {
    const render = renderMath || ((expr) => mathEngine.render(expr));
    const html = render(tok.content);
    const src = escapeHtml(tok.content);
    return (
      `<span class="inline-math" data-tex="${src}" role="math" ` +
      `aria-label="${src}">${html}</span>`
    );
  }
  if (tok.type === 'link') {
    const label = renderTokens(tokenizeInline(tok.label), renderMath);
    const url = escapeHtml(tok.url);
    return (
      `<a class="inline-link" href="${url}" target="_blank" ` +
      `rel="noopener noreferrer">${label}</a>`
    );
  }
  const inner = renderTokens(tokenizeInline(tok.content), renderMath);
  if (tok.type === 'mark') {
    return `<mark class="ink-mark">${inner}</mark>`;
  }
  if (tok.type === 'strong-em') {
    return `<strong><em>${inner}</em></strong>`;
  }
  return `<${tok.type}>${inner}</${tok.type}>`;
}

function renderTokens(tokens, renderMath) {
  return tokens.map((t) => renderToken(t, renderMath)).join('');
}

export function renderInlineHtml(raw, renderMath = null) {
  return renderTokens(tokenizeInline(raw), renderMath);
}
