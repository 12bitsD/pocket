function dynamicFence(raw) {
  const runs = String(raw || '').match(/`+/g) || [];
  const maxRun = runs.reduce((acc, r) => Math.max(acc, r.length), 0);
  return '`'.repeat(Math.max(3, maxRun + 1));
}

const MD_FORMATTERS = Object.freeze({
  heading: (b) => {
    const lvl = Math.max(1, Math.min(6, Number(b.props?.level) || 1));
    return `${'#'.repeat(lvl)} ${b.text || ''}`;
  },
  quote: (b) =>
    String(b.text || '')
      .split('\n')
      .map((ln) => (ln ? `> ${ln}` : '>'))
      .join('\n'),
  callout: (b) => {
    const tone = String(b.props?.tone || 'note').toUpperCase();
    const lines = String(b.text || '').split('\n');
    return [
      `> [!${tone}] ${lines[0] || ''}`.trimEnd(),
      ...lines.slice(1).map((ln) => (ln ? `> ${ln}` : '>'))
    ].join('\n');
  },
  divider: () => '---',
  math: (b) => `$$\n${b.text || ''}\n$$`,
  code: (b) => {
    const f = dynamicFence(b.text);
    return `${f}${b.props?.lang || ''}\n${b.text || ''}\n${f}`;
  },
  html_canvas: (b) => {
    const f = dynamicFence(b.content);
    return `${f}html:canvas\n${b.content || ''}\n${f}`;
  },
  whiteboard: (b) => {
    const f = dynamicFence(b.content);
    return `${f}whiteboard\n${b.content || ''}\n${f}`;
  },
  diagram: (b) => {
    const f = dynamicFence(b.content);
    return `${f}mermaid\n${b.content || ''}\n${f}`;
  },
  media: (b) => {
    const kind = b.props?.kind || b.props?.media_kind;
    if (kind === 'image') {
      const alt = b.caption || b.props?.title || b.text || 'image';
      return `![${alt}](${b.props?.src || ''})`;
    }
    return `> 语音纪要：${b.props?.transcript || b.text || ''}`;
  },
  pocket_ref: (b) => {
    const k = b.props?.entity_kind || 'ref';
    return `- [${k} ${b.props?.entity_id || ''}] ${b.text || ''}`;
  },
  entry_stamp: (b) =>
    `**${b.props?.time || ''}** \`${b.props?.author || 'me'}\` ${b.text || ''}`,
  events: (b) => `> **日程** · ${b.text || b.props?.range || 'today'}`
});

function formatBlockMd(blk) {
  const fn = MD_FORMATTERS[blk.kind];
  const body = fn ? fn(blk) : blk.text || '';
  return blk.caption && blk.kind !== 'media'
    ? `${body}\n\n*${blk.caption}*`
    : body;
}

export function exportNoteMarkdown(note) {
  const fm = ['---', `title: ${JSON.stringify(note.title || '')}`];
  if (note.collection) {
    fm.push(`collection: ${JSON.stringify(note.collection)}`);
  }
  if (note.tags?.length) {
    fm.push(`tags: [${note.tags.map((t) => JSON.stringify(t)).join(', ')}]`);
  }
  if (note.write_policy) {
    fm.push(`write_policy: ${note.write_policy}`);
  }
  fm.push('---', '', `# ${note.title}`, '');
  if (note.summary) {
    fm.push(`> ${note.summary}`, '');
  }
  for (const blk of note.blocks || []) {
    fm.push(`<!-- blk:${blk.id} -->`, formatBlockMd(blk), '');
  }
  return fm.join('\n').trim() + '\n';
}
