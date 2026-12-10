const SVG_ATTR =
  'class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"' +
  ' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"' +
  ' aria-hidden="true"';

const LOGO_SVG =
  '<svg class="ui-icon brand-logo" viewBox="0 0 24 24" fill="none"' +
  ' stroke="currentColor" stroke-width="1.8" stroke-linecap="round"' +
  ' stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M6.5 3.5h11a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3z"/>' +
  '<path d="M7.6 10.2h4M7.6 13.8h5.4" stroke-width="1.6"/>' +
  '<path d="M14.2 2.6h3.1v6.9l-1.55-1.3-1.55 1.3z" fill="var(--vermilion)" stroke="none"/>' +
  '<circle cx="15.2" cy="15.8" r="1.35" fill="var(--vermilion)" stroke="none"/></svg>';

export const ICONS = Object.freeze({
  logo: LOGO_SVG,
  record: `<svg ${SVG_ATTR}><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>`,
  docs: `<svg ${SVG_ATTR}><path d="M7 4.5h8.5L19 8v11.5H7z"/><path d="M15 4.5V8h4M4.5 7.5v12h9"/></svg>`,
  search: `<svg ${SVG_ATTR}><circle cx="11" cy="11" r="6.5"/><path d="M15.8 15.8L20 20"/></svg>`,
  plus: `<svg ${SVG_ATTR}><path d="M12 5v14M5 12h14"/></svg>`,
  theme: `<svg ${SVG_ATTR}><circle cx="12" cy="12" r="4"/><path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M18.5 5.5l-1.4 1.4M6.9 17.1l-1.4 1.4"/></svg>`,
  history: `<svg ${SVG_ATTR}><path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4v4.5h4.5M12 8v4l2.8 1.8"/></svg>`,
  undo: `<svg ${SVG_ATTR}><path d="M4.5 9.5h10a5 5 0 0 1 0 10H9"/><path d="M8.5 5.5l-4 4 4 4"/></svg>`,
  comment: `<svg ${SVG_ATTR}><path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H9.5L5 20.5z"/></svg>`,
  pdf: `<svg ${SVG_ATTR}><path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14.5 3.5V8H19M9 14.5h6M9 17h4"/></svg>`,
  download: `<svg ${SVG_ATTR}><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M4.5 19.5h15"/></svg>`,
  upload: `<svg ${SVG_ATTR}><path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M4.5 19.5h15"/></svg>`,
  external: `<svg ${SVG_ATTR}><path d="M14 4.5h5.5V10M19.5 4.5L11 13"/><path d="M18 13.5v5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6h5"/></svg>`,
  cloud: `<svg ${SVG_ATTR}><path d="M7 18h10.5a3.5 3.5 0 0 0 .6-6.95A5.5 5.5 0 0 0 7.3 9.5 4.2 4.2 0 0 0 7 18z"/></svg>`,
  mic: `<svg ${SVG_ATTR}><rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"/></svg>`,
  expand: `<svg ${SVG_ATTR}><path d="M14.5 4.5h5v5M9.5 19.5h-5v-5M19.5 4.5L14 10M4.5 19.5L10 14"/></svg>`,
  zoomIn: `<svg ${SVG_ATTR}><circle cx="11" cy="11" r="6.5"/><path d="M15.8 15.8L20 20M11 8.5v5M8.5 11h5"/></svg>`,
  zoomOut: `<svg ${SVG_ATTR}><circle cx="11" cy="11" r="6.5"/><path d="M15.8 15.8L20 20M8.5 11h5"/></svg>`,
  code: `<svg ${SVG_ATTR}><path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5.5l-3 13"/></svg>`,
  board: `<svg ${SVG_ATTR}><rect x="3.5" y="4.5" width="7" height="5.5" rx="1.5"/><rect x="13.5" y="14" width="7" height="5.5" rx="1.5"/><path d="M10.5 7.2h4a2 2 0 0 1 2 2V14"/></svg>`,
  close: `<svg ${SVG_ATTR}><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>`,
  check: `<svg ${SVG_ATTR}><path d="M5.5 12.5l4.2 4.2L18.5 7.5"/></svg>`,
  trash: `<svg ${SVG_ATTR}><path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l.8 13h9.4l.8-13"/></svg>`,
  edit: `<svg ${SVG_ATTR}><path d="M14.5 5.5l4 4L8 20H4v-4z"/><path d="M12.5 7.5l4 4"/></svg>`,
  copy: `<svg ${SVG_ATTR}><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5v-3a1.5 1.5 0 0 0-1.5-1.5H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5h3"/></svg>`,
  link: `<svg ${SVG_ATTR}><path d="M10 14l4-4M8.5 16.5l-2 2a3.2 3.2 0 0 1-4.5-4.5l2-2M15.5 7.5l2-2a3.2 3.2 0 0 1 4.5 4.5l-2 2"/></svg>`,
  tag: `<svg ${SVG_ATTR}><path d="M4 4.5h7l9 9-7 7-9-9z"/><circle cx="8.5" cy="8.5" r="1.3"/></svg>`,
  filter: `<svg ${SVG_ATTR}><path d="M4 6h16M7 12h10M10 18h4"/></svg>`,
  more: `<svg ${SVG_ATTR}><circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/></svg>`,
  chevronDown: `<svg ${SVG_ATTR}><path d="M7 10l5 5 5-5"/></svg>`,
  chevronRight: `<svg ${SVG_ATTR}><path d="M9.5 6.5L15 12l-5.5 5.5"/></svg>`,
  chevronLeft: `<svg ${SVG_ATTR}><path d="M14.5 6.5L9 12l5.5 5.5"/></svg>`,
  text: `<svg ${SVG_ATTR}><path d="M5 6.5h14M5 11h14M5 15.5h9"/></svg>`,
  h1: `<svg ${SVG_ATTR}><path d="M4.5 6v12M12 6v12M4.5 12H12M16.5 10l2.5-1.5V18"/></svg>`,
  h2: `<svg ${SVG_ATTR}><path d="M4 6v12M11 6v12M4 12h7M15.5 10a2.3 2.3 0 0 1 4.4.8c0 2.2-4.4 3.6-4.4 7.2h4.6"/></svg>`,
  h3: `<svg ${SVG_ATTR}><path d="M4 6v12M11 6v12M4 12h7M15.5 9.2a2.2 2.2 0 0 1 4.2.8c0 1.3-1 2-2.2 2 1.3 0 2.4.8 2.4 2.2a2.3 2.3 0 0 1-4.4.8"/></svg>`,
  list: `<svg ${SVG_ATTR}><path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="5" cy="6.5" r="1" fill="currentColor"/><circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="5" cy="17.5" r="1" fill="currentColor"/></svg>`,
  ordered: `<svg ${SVG_ATTR}><path d="M10 6.5h10M10 12h10M10 17.5h10M4 5.5l1.5-.8V10M4 15.5h2.5L4 19.5h2.5"/></svg>`,
  quote: `<svg ${SVG_ATTR}><path d="M6 6.5v11M10 8.5h9M10 12.5h9M10 16.5h6"/></svg>`,
  callout: `<svg ${SVG_ATTR}><path d="M12 4l8.5 15h-17z"/><path d="M12 9.5v4.5M12 16.8h.01"/></svg>`,
  table: `<svg ${SVG_ATTR}><rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 10h17M3.5 14.5h17M9.5 5v14M15 5v14"/></svg>`,
  divider: `<svg ${SVG_ATTR}><path d="M4 12h16"/></svg>`,
  math: `<svg ${SVG_ATTR}><path d="M18 6.5H9.5l4.5 5.5-4.5 5.5H18M5.5 8.5l2.5 3M8 8.5l-2.5 3"/></svg>`,
  diagram: `<svg ${SVG_ATTR}><rect x="3.5" y="4.5" width="6" height="5" rx="1.2"/><rect x="14.5" y="4.5" width="6" height="5" rx="1.2"/><rect x="9" y="15" width="6" height="5" rx="1.2"/><path d="M6.5 9.5v3h11v-3M12 12.5V15"/></svg>`,
  canvas: `<svg ${SVG_ATTR}><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9h17M7 6.8h.01M9.5 6.8h.01"/></svg>`,
  calendar: `<svg ${SVG_ATTR}><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.8h17M8 3.2v3M16 3.2v3"/><circle cx="12" cy="14.9" r="1.4" fill="currentColor" stroke="none"/></svg>`,
  image: `<svg ${SVG_ATTR}><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M4.5 17.5l4.5-4.5 3 3 3.5-3.5 4 4"/></svg>`,
  grid: `<svg ${SVG_ATTR}><rect x="4" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2"/></svg>`,
  back: `<svg ${SVG_ATTR}><path d="M19 12H5M11 6l-6 6 6 6"/></svg>`,
  send: `<svg ${SVG_ATTR}><path d="M4.5 12L20 4.5 14.5 20l-2.8-6.2z"/><path d="M11.7 13.8L20 4.5"/></svg>`,
  agent: `<svg ${SVG_ATTR}><path d="M12 3.5l1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/></svg>`
});
