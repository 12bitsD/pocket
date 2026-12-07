const SVG_OPEN = '<svg class="ui-icon" viewBox="0 0 24 24" ' +
  'aria-hidden="true" fill="none" stroke="currentColor" ' +
  'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">';

export const ICON_PATHS = Object.freeze({
  'caret-down': '<path d="M7 10l5 5 5-5"/>',
  'caret-up': '<path d="M7 14l5-5 5 5"/>',
  'chevron-right': '<path d="M9.5 6.5L15 12l-5.5 5.5"/>',
  check: '<path d="M5.5 12.5l4.2 4.2L18.5 7.5"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  'arrow-right': '<path d="M4.5 12h15M13.5 6l6 6-6 6"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/>' +
    '<path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>'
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

export function ensureIconSprite(doc) {
  if (!doc?.body || doc.querySelector?.('.icon-sprite')) {
    return;
  }
  doc.body.insertAdjacentHTML?.('afterbegin', buildIconSpriteHtml());
}
