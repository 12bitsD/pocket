const SVG_OPEN = '<svg class="ui-icon" viewBox="0 0 24 24" ' +
  'aria-hidden="true" fill="none" stroke="currentColor" ' +
  'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">';

export const ICON_PATHS = Object.freeze({
  'caret-down': '<path d="M7 10l5 5 5-5"/>',
  'caret-up': '<path d="M7 14l5-5 5 5"/>',
  'chevron-right': '<path d="M9.5 6.5L15 12l-5.5 5.5"/>',
  'chevron-left': '<path d="M14.5 6.5L9 12l5.5 5.5"/>',
  check: '<path d="M5.5 12.5l4.2 4.2L18.5 7.5"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  'arrow-right': '<path d="M4.5 12h15M13.5 6l6 6-6 6"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/>' +
    '<path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M15.8 15.8L20 20"/>',
  undo: '<path d="M4.5 9.5h10a5 5 0 0 1 0 10H9"/><path d="M8.5 5.5l-4 4 4 4"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M4.5 19.5h15"/>',
  trash: '<path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l.8 13h9.4l.8-13"/>',
  edit: '<path d="M14.5 5.5l4 4L8 20H4v-4z"/><path d="M12.5 7.5l4 4"/>',
  bell: '<path d="M6 16.5h12l-1.5-2.5V10a4.5 4.5 0 0 0-9 0v4z"/>' +
    '<path d="M10 19.5a2 2 0 0 0 4 0"/>'
});

export function buildIconSpriteHtml() {
  const symbols = Object.entries(ICON_PATHS).map(([name, body]) => (
    `<symbol id="icon-${name}" viewBox="0 0 24 24">${body}</symbol>`
  )).join('');
  return `<svg class="icon-sprite" aria-hidden="true" width="0" height="0" ` +
    `style="position:absolute;overflow:hidden">${symbols}</svg>`;
}

export function iconUse(name) {
  return `${SVG_OPEN}<use href="#icon-${name}"/></svg>`;
}

export const CARET_DOWN_ICON = iconUse('caret-down');
export const CARET_UP_ICON = iconUse('caret-up');
export const CHEVRON_RIGHT_ICON = iconUse('chevron-right');
export const CHECK_ICON = iconUse('check');
export const CLOSE_ICON = iconUse('close');
export const PLUS_ICON = iconUse('plus');
export const ARROW_RIGHT_ICON = iconUse('arrow-right');
export const LOCK_ICON = iconUse('lock');

export const POCKET_MARK_ICON =
  '<svg class="ui-icon brand-logo" viewBox="0 0 24 24" aria-hidden="true" ' +
  'fill="none" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M6.5 3.5h11a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3z"/>' +
  '<path d="M4.2 9.2h15.6" stroke-width="1.5"/>' +
  '<path d="M14.2 2.6h3.1v6.9l-1.55-1.3-1.55 1.3z" fill="var(--accent, #c44326)" stroke="none"/>' +
  '<circle cx="10.8" cy="14.6" r="1.8" fill="var(--accent, #c44326)" stroke="none"/></svg>';

export function ensureIconSprite(doc) {
  if (!doc?.body || doc.querySelector?.('.icon-sprite')) {
    return;
  }
  doc.body.insertAdjacentHTML?.('afterbegin', buildIconSpriteHtml());
}
