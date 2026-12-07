export function escapeHtml(raw) {
  return String(raw ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const LATEX_SYMBOLS = Object.freeze({
  alpha: 'α', beta: 'β', gamma: 'γ', Gamma: 'Γ', delta: 'δ', Delta: 'Δ',
  epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', Theta: 'Θ',
  iota: 'ι', kappa: 'κ', lambda: 'λ', Lambda: 'Λ', mu: 'μ', nu: 'ν',
  xi: 'ξ', pi: 'π', Pi: 'Π', rho: 'ρ', sigma: 'σ', Sigma: 'Σ',
  tau: 'τ', phi: 'φ', varphi: 'φ', Phi: 'Φ', chi: 'χ', psi: 'ψ', Psi: 'Ψ',
  omega: 'ω', Omega: 'Ω', sum: '∑', prod: '∏', int: '∫', iint: '∬',
  oint: '∮', partial: '∂', nabla: '∇', infty: '∞', approx: '≈',
  equiv: '≡', sim: '∼', neq: '≠', le: '≤', leq: '≤', ge: '≥', geq: '≥',
  ll: '≪', gg: '≫', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆',
  cup: '∪', cap: '∩', forall: '∀', exists: '∃', neg: '¬', land: '∧',
  lor: '∨', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒',
  Leftrightarrow: '⇔', mapsto: '↦', times: '×', cdot: '·', cdots: '⋯',
  ldots: '…', pm: '±', mp: '∓', div: '÷', propto: '∝', perp: '⊥',
  angle: '∠', ell: 'ℓ', hbar: 'ℏ', Re: 'ℜ', Im: 'ℑ',
  sin: 'sin', cos: 'cos', tan: 'tan', log: 'log', ln: 'ln', exp: 'exp',
  lim: 'lim', max: 'max', min: 'min', arg: 'arg', det: 'det', sup: 'sup',
  quad: ' ', qquad: '  '
});

function readBraceGroup(src, start) {
  let depth = 0;
  for (let cur = start; cur < src.length; cur += 1) {
    if (src[cur] === '{') {
      depth += 1;
    } else if (src[cur] === '}') {
      depth -= 1;
      if (depth === 0) {
        return { content: src.slice(start + 1, cur), next: cur + 1 };
      }
    }
  }
  return { content: src.slice(start + 1), next: src.length };
}

function readGroup(src, start) {
  let idx = start;
  while (idx < src.length && src[idx] === ' ') {
    idx += 1;
  }
  if (idx >= src.length) {
    return { content: '', next: idx };
  }
  if (src[idx] === '{') {
    return readBraceGroup(src, idx);
  }
  if (src[idx] === '\\') {
    const m = /^\\[a-zA-Z]+/.exec(src.slice(idx));
    const tok = m ? m[0] : src.slice(idx, idx + 2);
    return { content: tok, next: idx + tok.length };
  }
  return { content: src[idx], next: idx + 1 };
}

function renderFracOrSqrt(cmd, src, after, depth) {
  if (cmd === 'frac') {
    const num = readGroup(src, after);
    const den = readGroup(src, num.next);
    const nHtml = parseLatex(num.content, depth + 1);
    const dHtml = parseLatex(den.content, depth + 1);
    return {
      html: `<span class="math-frac"><span>${nHtml}</span>` +
        `<span class="math-den">${dHtml}</span></span>`,
      next: den.next
    };
  }
  const rad = readGroup(src, after);
  return {
    html: `<span class="math-sqrt">√<span class="math-rad">` +
      `${parseLatex(rad.content, depth + 1)}</span></span>`,
    next: rad.next
  };
}

function renderTextCmd(cmd, src, after) {
  const grp = readGroup(src, after);
  const tag = cmd === 'mathbf' ? 'strong' : 'span';
  return {
    html: `<${tag} class="math-text">${escapeHtml(grp.content)}</${tag}>`,
    next: grp.next
  };
}

function renderEscapedChar(src, start) {
  const ch = src[start + 1] || '';
  const html = ch === ',' || ch === ';' ? ' ' : escapeHtml(ch);
  return { html, next: start + (ch ? 2 : 1) };
}

function handleLatexCommand(src, start, depth) {
  const match = /^\\([a-zA-Z]+)/.exec(src.slice(start));
  if (!match) {
    return renderEscapedChar(src, start);
  }
  const cmd = match[1];
  const after = start + match[0].length;
  if (cmd === 'frac' || cmd === 'sqrt') {
    return renderFracOrSqrt(cmd, src, after, depth);
  }
  if (cmd === 'text' || cmd === 'mathrm' || cmd === 'mathbf') {
    return renderTextCmd(cmd, src, after);
  }
  const sym = Object.prototype.hasOwnProperty.call(LATEX_SYMBOLS, cmd)
    ? LATEX_SYMBOLS[cmd]
    : escapeHtml(match[0]);
  return { html: sym, next: after };
}

function parseLatex(src, depth = 0) {
  if (depth > 8) {
    return escapeHtml(src);
  }
  let out = '';
  let idx = 0;
  while (idx < src.length) {
    const ch = src[idx];
    if (ch === '\\') {
      const res = handleLatexCommand(src, idx, depth);
      out += res.html;
      idx = res.next;
    } else if (ch === '^' || ch === '_') {
      const grp = readGroup(src, idx + 1);
      const tag = ch === '^' ? 'sup' : 'sub';
      out += `<${tag}>${parseLatex(grp.content, depth + 1)}</${tag}>`;
      idx = grp.next;
    } else if (ch === '{' || ch === '}') {
      idx += 1;
    } else {
      out += escapeHtml(ch);
      idx += 1;
    }
  }
  return out;
}

export function renderLatexHtml(rawExpr) {
  return parseLatex(String(rawExpr ?? '').trim(), 0);
}
