import { escapeHtml } from '../domain/blocks.js';
import {
  SLASH_GROUPS,
  detectTrigger,
  filterMentionItems,
  filterSlashCommands
} from '../domain/commands.js';
import { ICONS } from './icons.js';
import { playTactileCue } from './tactile.js';

const MENTION_GROUPS = ['关联日程', 'Agent 协作', '引用 Paper'];

function groupItems(items, groups) {
  const rows = [];
  for (const g of groups) {
    const slice = items.filter((it) => (it.group || '基础') === g);
    if (slice.length === 0) {
      continue;
    }
    rows.push(`<div class="pop-group">${escapeHtml(g)}</div>`);
    for (const it of slice) {
      const idx = items.indexOf(it);
      const icon = ICONS[it.icon] || ICONS.calendar;
      const iconHtml = it.icon ? icon : '';
      rows.push(
        `<button type="button" class="pop-item" data-pop-index="${idx}" ` +
        `role="option" aria-selected="false" id="pop-opt-${idx}">` +
        `${iconHtml ? `<span class="pop-icon">${iconHtml}</span>` : ''}` +
        `<span class="pop-text"><span class="pop-label">${escapeHtml(it.label)}</span>` +
        `<span class="pop-hint">${escapeHtml(it.hint || '')}</span></span></button>`
      );
    }
  }
  return rows.join('');
}

function caretViewportRect(field) {
  const rect = field.getBoundingClientRect();
  const style = globalThis.getComputedStyle(field);
  const mirror = document.createElement('div');
  const props = [
    'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth',
    'borderLeftWidth', 'whiteSpace', 'wordWrap', 'overflowWrap'
  ];
  mirror.style.position = 'fixed';
  mirror.style.visibility = 'hidden';
  mirror.style.pointerEvents = 'none';
  mirror.style.boxSizing = 'border-box';
  mirror.style.overflow = 'hidden';
  mirror.style.top = `${rect.top}px`;
  mirror.style.left = `${rect.left}px`;
  mirror.style.width = `${rect.width}px`;
  for (const p of props) {
    mirror.style[p] = style[p];
  }
  const caret = field.selectionStart ?? field.value.length;
  mirror.textContent = field.value.slice(0, caret);
  const marker = document.createElement('span');
  marker.textContent = field.value.slice(caret, caret + 1) || ' ';
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  mirror.scrollTop = field.scrollTop;
  const mRect = marker.getBoundingClientRect();
  mirror.remove();
  const lineH = Number.parseFloat(style.lineHeight) || 24;
  return { left: mRect.left, top: mRect.top, bottom: mRect.top + lineH };
}

function visualBounds() {
  const vv = globalThis.visualViewport;
  if (!vv) {
    return {
      width: globalThis.innerWidth || 1024,
      bottom: globalThis.innerHeight || 768,
      top: 0,
      left: 0
    };
  }
  return {
    width: vv.width,
    bottom: vv.offsetTop + vv.height,
    top: vv.offsetTop,
    left: vv.offsetLeft
  };
}

function resolvePopoverTop(menu, anchor, vp) {
  const belowY = anchor.bottom + 6;
  const spaceBelow = vp.bottom - belowY - 10;
  const spaceAbove = anchor.top - vp.top - 14;
  const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
  const room = Math.max(140, openUp ? spaceAbove : spaceBelow);
  const cap = Math.min(340, room);
  menu.style.maxHeight = `${cap}px`;
  const h = Math.min(menu.offsetHeight || 300, cap);
  const y = openUp ? anchor.top - h - 6 : belowY;
  return Math.max(vp.top + 8, Math.min(y, vp.bottom - h - 8));
}

function positionPopover(host, anchor) {
  const menu = host.firstElementChild;
  if (!menu) {
    return;
  }
  const vp = visualBounds();
  const w = menu.offsetWidth || 300;
  const maxLeft = vp.left + vp.width - w - 12;
  const left = Math.max(vp.left + 12, Math.min(anchor.left - 8, maxLeft));
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(resolvePopoverTop(menu, anchor, vp))}px`;
}

export class CommandPopover {
  constructor(store, onPick) {
    this.store = store;
    this.onPick = onPick;
    this.host = null;
    this.field = null;
    this.state = null;
    this.items = [];
    this.index = 0;
  }

  isOpen() {
    return Boolean(this.state && this.items.length > 0);
  }

  close() {
    if (this.state) {
      playTactileCue(this.store, 'close');
    }
    this.state = null;
    this.items = [];
    if (this.host) {
      this.host.innerHTML = '';
    }
  }

  ensureHost() {
    if (!this.host || !this.host.isConnected) {
      this.host = document.getElementById('notes-popover-root');
      if (!this.host) {
        this.host = document.createElement('div');
        this.host.id = 'notes-popover-root';
        document.body.appendChild(this.host);
      }
    }
    return this.host;
  }

  currentItems(field, trig) {
    if (trig.trigger === '@') {
      return filterMentionItems(trig.query, {
        events: this.store.state.calendarEvents || [],
        notes: this.store.state.notes || [],
        activeNoteId: this.store.activeNote()?.note_id
      }).map((it) => ({ ...it, kind: 'mention' }));
    }
    return filterSlashCommands(trig.query).map((it) => ({
      ...it,
      kind: 'slash'
    }));
  }

  sync(field) {
    const host = this.ensureHost();
    if (!field || this.store.ui.modal || this.store.ui.drawer) {
      this.close();
      return;
    }
    const trig = detectTrigger({
      text: field.value,
      caret: field.selectionStart
    });
    if (!trig) {
      this.close();
      return;
    }
    const prevKey = this.state
      ? `${this.state.trigger}:${this.state.start}`
      : '';
    const items = this.currentItems(field, trig);
    this.field = field;
    this.state = trig;
    this.items = items;
    if (`${trig.trigger}:${trig.start}` !== prevKey) {
      this.index = 0;
      if (!prevKey && items.length > 0) {
        playTactileCue(this.store, 'open');
      }
    }
    this.index = Math.min(this.index, Math.max(0, items.length - 1));
    this.renderMenu(host, field);
  }

  renderMenu(host, field) {
    if (this.items.length === 0) {
      const hint = this.state?.trigger === '@'
        ? '没有匹配的日程或 Paper，可输入 @work-agent 协作'
        : '没有匹配的块类型，按空格或 Esc 继续写作';
      host.innerHTML =
        '<div class="cmd-popover is-empty" role="listbox">' +
        `<div class="pop-empty">${hint}</div></div>`;
      positionPopover(host, caretViewportRect(field));
      return;
    }
    const groups = this.state.trigger === '@' ? MENTION_GROUPS : SLASH_GROUPS;
    const title = this.state.trigger === '@' ? '提及或关联' : '插入内容块';
    host.innerHTML =
      `<div class="cmd-popover" role="listbox" aria-label="${title}">` +
      `<div class="pop-head"><span>${title}</span><kbd>↑↓ 选择 · Enter 插入</kbd></div>` +
      `<div class="pop-scroll">${groupItems(this.items, groups)}</div></div>`;
    this.highlight();
    positionPopover(host, caretViewportRect(field));
  }

  highlight() {
    const host = this.host;
    if (!host) {
      return;
    }
    const opts = host.querySelectorAll('.pop-item');
    opts.forEach((el, idx) => {
      const on = idx === this.index;
      el.classList.toggle('is-active', on);
      el.setAttribute('aria-selected', String(on));
      if (on) {
        el.scrollIntoView?.({ block: 'nearest' });
      }
    });
  }

  pick(idx = this.index) {
    const item = this.items[idx];
    const field = this.field;
    const trig = this.state;
    if (!item || !field || !trig) {
      return;
    }
    playTactileCue(this.store, 'commit');
    this.close();
    this.onPick({ item, field, trig });
  }

  handleKeydown(ev, field) {
    if (!this.state || this.items.length === 0) {
      return false;
    }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      const step = ev.key === 'ArrowDown' ? 1 : -1;
      const len = this.items.length;
      this.index = (this.index + step + len) % len;
      this.highlight();
      return true;
    }
    if (ev.key === 'Enter' || ev.key === 'Tab') {
      ev.preventDefault();
      this.pick();
      return true;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      this.close();
      return true;
    }
    return Boolean(field && ev.key === ' ');
  }

  bind() {
    const host = this.ensureHost();
    const holdFocus = (ev) => {
      if (ev.target.closest('.cmd-popover')) {
        ev.preventDefault();
      }
    };
    host.addEventListener('pointerdown', holdFocus);
    host.addEventListener('mousedown', holdFocus);
    host.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-pop-index]');
      if (btn) {
        this.pick(Number(btn.dataset.popIndex));
      }
    });
    const reposition = () => {
      if (this.state && this.field?.isConnected) {
        positionPopover(host, caretViewportRect(this.field));
      }
    };
    globalThis.addEventListener('resize', reposition);
    const vv = globalThis.visualViewport;
    vv?.addEventListener('resize', reposition);
    vv?.addEventListener('scroll', reposition);
  }
}
