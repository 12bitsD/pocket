const SVG_ATTR =
  'class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"' +
  ' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"' +
  ' aria-hidden="true"';

export const ICONS = Object.freeze({
  record: `<svg ${SVG_ATTR}><circle cx="12" cy="12" r="8"/><path d="M12 7.5v4.5l3 2"/></svg>`,
  docs: `<svg ${SVG_ATTR}><path d="M5 4.5h9.5L19 9v10.5H5z"/><path d="M14 4.5V9h5M8.5 13h7M8.5 16.5h4.5"/></svg>`,
  search: `<svg ${SVG_ATTR}><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>`,
  plus: `<svg ${SVG_ATTR}><path d="M12 5v14M5 12h14"/></svg>`,
  theme: `<svg ${SVG_ATTR}><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.5 12h-2M21.5 12h-2M6 6l-1.4-1.4M19.4 19.4L18 18M18 6l1.4-1.4M4.6 19.4L6 18"/></svg>`,
  history: `<svg ${SVG_ATTR}><path d="M4 12a8 8 0 1 0 2.5-5.8L4 8.5"/><path d="M4 4v4.5h4.5M12 8v4l2.8 1.8"/></svg>`,
  comment: `<svg ${SVG_ATTR}><path d="M5 6.5h14v10H9.5L5 20z"/></svg>`,
  pdf: `<svg ${SVG_ATTR}><path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14 3.5V8h5M9 14h6M12 11v6"/></svg>`,
  cloud: `<svg ${SVG_ATTR}><path d="M7 18h10.5a3.5 3.5 0 0 0 .5-6.95A5.5 5.5 0 0 0 7.2 9.4 4 4 0 0 0 7 18z"/></svg>`,
  mic: `<svg ${SVG_ATTR}><rect x="9" y="3.5" width="6" height="10" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>`,
  expand: `<svg ${SVG_ATTR}><path d="M14.5 4.5h5v5M9.5 19.5h-5v-5M19.5 4.5l-6 6M4.5 19.5l6-6"/></svg>`,
  code: `<svg ${SVG_ATTR}><path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5.5l-3 13"/></svg>`,
  board: `<svg ${SVG_ATTR}><rect x="3.5" y="4.5" width="7" height="5.5" rx="1.5"/><rect x="13.5" y="14" width="7" height="5.5" rx="1.5"/><path d="M10.5 7.2h4a2 2 0 0 1 2 2V14"/></svg>`,
  close: `<svg ${SVG_ATTR}><path d="M6 6l12 12M18 6L6 18"/></svg>`,
  check: `<svg ${SVG_ATTR}><path d="M5 12.5l4.2 4.2L19 7"/></svg>`,
  trash: `<svg ${SVG_ATTR}><path d="M4.5 7h15M9.5 7V4.5h5V7M7.5 7l.8 12.5h7.4L16.5 7"/></svg>`,
  link: `<svg ${SVG_ATTR}><path d="M10 14l4-4M8.5 16.5l-2 2a3.2 3.2 0 0 1-4.5-4.5l2-2M15.5 7.5l2-2a3.2 3.2 0 0 1 4.5 4.5l-2 2"/></svg>`,
  text: `<svg ${SVG_ATTR}><path d="M5 6.5h14M5 11h14M5 15.5h9"/></svg>`,
  h1: `<svg ${SVG_ATTR}><path d="M4.5 6v12M12.5 6v12M4.5 12h8M17 10l2.5-1.5V18"/></svg>`,
  h2: `<svg ${SVG_ATTR}><path d="M4 6v12M11.5 6v12M4 12h7.5M15.5 10a2.3 2.3 0 0 1 4.4.8c0 2.2-4.4 3.6-4.4 7.2h4.6"/></svg>`,
  h3: `<svg ${SVG_ATTR}><path d="M4 6v12M11 6v12M4 12h7M15.5 9.2a2.2 2.2 0 0 1 4.2.8c0 1.3-1 2-2.2 2 1.3 0 2.4.8 2.4 2.2a2.3 2.3 0 0 1-4.4.8"/></svg>`,
  list: `<svg ${SVG_ATTR}><path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/></svg>`,
  ordered: `<svg ${SVG_ATTR}><path d="M10 6.5h10M10 12h10M10 17.5h10M4 5.5l1.5-.8V10M4 15.5h2.5L4 19.5h2.5"/></svg>`,
  quote: `<svg ${SVG_ATTR}><path d="M9.5 7.5c-2.5 1-4 3-4 6.5 0 1.7 1 2.8 2.4 2.8 1.3 0 2.2-.9 2.2-2.2 0-1.2-.8-2.1-2-2.1-.3 0-.6 0-.8.1.3-1.6 1.2-2.8 2.7-3.7M18.5 7.5c-2.5 1-4 3-4 6.5 0 1.7 1 2.8 2.4 2.8 1.3 0 2.2-.9 2.2-2.2 0-1.2-.8-2.1-2-2.1-.3 0-.6 0-.8.1.3-1.6 1.2-2.8 2.7-3.7"/></svg>`,
  callout: `<svg ${SVG_ATTR}><path d="M12 3.5l9 16.5H3z"/><path d="M12 9.5v4.5M12 17h.01"/></svg>`,
  table: `<svg ${SVG_ATTR}><rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M3.5 10h17M3.5 14.5h17M9.5 5v14M15 5v14"/></svg>`,
  divider: `<svg ${SVG_ATTR}><path d="M4 12h16"/></svg>`,
  math: `<svg ${SVG_ATTR}><path d="M18 6.5H9.5l4.5 5.5-4.5 5.5H18M5.5 8l2.5 3.5M8 8l-2.5 3.5"/></svg>`,
  diagram: `<svg ${SVG_ATTR}><rect x="3.5" y="4.5" width="6" height="5" rx="1"/><rect x="14.5" y="4.5" width="6" height="5" rx="1"/><rect x="9" y="15" width="6" height="5" rx="1"/><path d="M6.5 9.5v3h11v-3M12 12.5V15"/></svg>`,
  canvas: `<svg ${SVG_ATTR}><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9h17M7 6.8h.01M9.5 6.8h.01"/></svg>`,
  whiteboard: `<svg ${SVG_ATTR}><rect x="3.5" y="4.5" width="17" height="13" rx="1.5"/><path d="M8 20.5l4-3 4 3M8 11l2.5-2.5 2 2 3-3"/></svg>`,
  calendar: `<svg ${SVG_ATTR}><rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8 3.5v4M16 3.5v4M8 13.5h3M8 16.5h5"/></svg>`,
  image: `<svg ${SVG_ATTR}><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M4.5 17.5l4.5-4.5 3 3 3.5-3.5 4 4"/></svg>`,
  grid: `<svg ${SVG_ATTR}><rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/></svg>`,
  back: `<svg ${SVG_ATTR}><path d="M19 12H5M11 6l-6 6 6 6"/></svg>`,
  send: `<svg ${SVG_ATTR}><path d="M4.5 12L20 4.5 14.5 20l-2.8-6.2z"/><path d="M11.7 13.8L20 4.5"/></svg>`
});
