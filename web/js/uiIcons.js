/**
 * Wspólny zestaw lekkich ikon wektorowych SVG (styl Pro-Audio / DAW) dla całej aplikacji.
 * Używa `currentColor`, dzięki czemu automatycznie dopasowuje się do motywów Dark/Light
 * oraz wszystkich stylów UI (Classic, Modern, Rack, Bento).
 */

const SVG_ICON_PATHS = {
  guitar:
    '<path d="M19.5 4.5l-5.8 5.8"/><path d="M17.2 2.8l4 4-1.8 1.8-4-4z"/><path d="M13.5 10.5c-1.8-1.1-4.3-.7-5.7.9-1.1 1.2-1 2.9-2.2 4.1-1.6 1.6-2.1 4.2-.4 5.9 1.7 1.7 4.3 1.2 5.9-.4 1.2-1.2 2.9-1.1 4.1-2.2 1.6-1.4 2-3.9.9-5.7"/><circle cx="9.6" cy="14.4" r="1.4"/>',
  bass:
    '<path d="M20 4l-6.2 6.2"/><path d="M18 2.5l3.5 3.5-1.5 1.5-3.5-3.5z"/><path d="M13.8 10.2c-2-.9-4.5-.2-5.8 1.5-1 1.4-.9 3-2.2 4.2-1.5 1.4-1.8 3.9-.2 5.5 1.6 1.6 4.1 1.3 5.5-.2 1.2-1.3 2.8-1.2 4.2-2.2 1.7-1.3 2.4-3.8 1.5-5.8"/><path d="M8.5 13.5l2 2"/>',
  keys:
    '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7.5 5v9M12 5v9M16.5 5v9"/><path d="M7.5 14v5M12 14v5M16.5 14v5"/><path d="M6.5 5v7h2V5M11 5v7h2V5M15.5 5v7h2V5" fill="currentColor" stroke="none"/>',
  drums:
    '<ellipse cx="12" cy="8" rx="8" ry="3.2"/><path d="M4 8v7c0 1.8 3.6 3.2 8 3.2s8-1.4 8-3.2V8"/><path d="M7 11.2v5.8M12 11.5v6.5M17 11.2v5.8"/><path d="M5 4l5 3M19 4l-5 3"/>',
  music:
    '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  score:
    '<path d="M4 7h16M4 11h16M4 15h16M4 19h10"/><circle cx="15" cy="17.5" r="2"/><path d="M17 17.5V9.5l3-1"/>',
  ear:
    '<path d="M6.5 9.5a5.5 5.5 0 0 1 11 0c0 3.2-2.2 4.3-3.1 5.6-.7 1-.7 2.4-1.9 3.2a2.7 2.7 0 0 1-4.1-1.5"/><path d="M10 10a2.2 2.2 0 0 1 4.2.8c0 1.3-1 1.9-1.6 2.6"/>',
  mic:
    '<rect x="9" y="3" width="6" height="10" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3M8 21h8"/>',
  'mic-off':
    '<path d="M9 9v1a3 3 0 0 0 5.1 2.1M15 9V6a3 3 0 0 0-5.4-1.8"/><path d="M5 11a7 7 0 0 0 11.5 5.3M19 11a7 7 0 0 1-.4 2.3"/><path d="M12 18v3M8 21h8M3 3l18 18"/>',
  volume:
    '<polygon points="11 5 6 9 3 9 3 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 6a8.5 8.5 0 0 1 0 12"/>',
  'volume-mute':
    '<polygon points="11 5 6 9 3 9 3 15 6 15 11 19 11 5"/><path d="M21 9l-6 6M15 9l6 6"/>',
  headphones:
    '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13.5" width="4" height="6" rx="1.5"/><rect x="17" y="13.5" width="4" height="6" rx="1.5"/>',
  metronome:
    '<path d="M6.5 20L10.5 4h3l4 16z"/><path d="M8 16h8"/><path d="M12 16l5-9"/><circle cx="16.2" cy="8.4" r="1.2" fill="currentColor" stroke="none"/>',
  clock:
    '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  repeat:
    '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  'flag-start':
    '<path d="M5 21V4"/><path d="M5 4h11l-2.5 4L16 12H5"/>',
  'flag-end':
    '<path d="M5 21V4"/><path d="M5 4h11l-2.5 4L16 12H5"/><path d="M9 4v8M12.5 4v8M5 8h9.5"/>',
  bolt:
    '<polygon points="13 2 4 14 11 14 10 22 20 10 13 10 13 2"/>',
  target:
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  edit:
    '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  search:
    '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4.2-4.2"/>',
  sliders:
    '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3"/><path d="M2 14h4M10 8h4M18 16h4"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.01 1.42 1.08H21a2 2 0 1 1 0 4h-.09c-.65.07-1.16.48-1.51 1.08z"/>',
  save:
    '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
  folder:
    '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  upload:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  download:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  copy:
    '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  trash:
    '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  'file-plus':
    '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/>',
  sparkle:
    '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 3v3M20.5 4.5h-3M5 17v3M6.5 18.5h-3"/>',
  eye:
    '<path d="M2 12s3.8-6 10-6 10 6 10 6-3.8 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.8"/>',
  'eye-off':
    '<path d="M17.9 17.9A10.4 10.4 0 0 1 12 18c-6.2 0-10-6-10-6a18.5 18.5 0 0 1 5.1-5.1M9.9 4.2A10 10 0 0 1 12 4c6.2 0 10 6 10 6a18.5 18.5 0 0 1-2.5 3.1"/><path d="M3 3l18 18"/>',
  layers:
    '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/>',
  undo:
    '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
  redo:
    '<polyline points="15 14 20 9 15 4"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/>',
  play:
    '<polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/>',
  pause:
    '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/>',
  stop:
    '<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" stroke="none"/>',
  plus:
    '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  minus:
    '<line x1="5" y1="12" x2="19" y2="12"/>',
  close:
    '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  check:
    '<polyline points="20 6 9 17 4 12"/>',
  lock:
    '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  refresh:
    '<polyline points="23 4 23 10 17 10"/><path d="M20.5 15a9 9 0 1 1-2.6-9.6L23 10"/>',
  dice:
    '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor" stroke="none"/>',
  flame:
    '<path d="M12 22c4.4 0 7-3 7-7 0-3.3-2-5.8-4-7.5-.3 2-1.4 3.2-2.7 3.7C12.8 8 11.7 5.2 9.5 3 9 6.5 6.5 8.5 5.5 12c-.7 2.5-.2 10 6.5 10z"/>',
  wave:
    '<path d="M2 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0"/>',
  compass:
    '<circle cx="12" cy="12" r="9"/><polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5"/>',
  book:
    '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  dumbbell:
    '<path d="M6.5 6.5l11 11M21 21l-1-1M3 3l1 1M18 22l4-4M2 6l4-4M3 10l7-7M14 21l7-7"/>',
  wrench:
    '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9l-3.8 3.8z"/>',
  bookmark:
    '<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/>',
  grid:
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
  'chevron-down':
    '<polyline points="6 9 12 15 18 9"/>',
  'chevron-up':
    '<polyline points="18 15 12 9 6 15"/>',
  'chevron-right':
    '<polyline points="9 18 15 12 9 6"/>',
  bulb:
    '<path d="M9 18h6M10 21h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.7.5 1 1.2 1 2.3h6c0-1.1.3-1.8 1-2.3A7 7 0 0 0 12 2z"/>',
  ban:
    '<circle cx="12" cy="12" r="9"/><line x1="5.6" y1="5.6" x2="18.4" y2="18.4"/>',
  pin:
    '<path d="M12 17v5"/><path d="M8 3h8l-1 6 3 3v2H6v-2l3-3z"/>',
  'arrows-v':
    '<polyline points="8 7 12 3 16 7"/><polyline points="8 17 12 21 16 17"/><line x1="12" y1="3" x2="12" y2="21"/>',
  users:
    '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  'circle-dot':
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
  star:
    '<polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.7 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/>',
  info:
    '<circle cx="12" cy="12" r="9"/><line x1="12" y1="16" x2="12" y2="12"/><circle cx="12" cy="8" r="0.8" fill="currentColor" stroke="none"/>',
  scissors:
    '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.1" y2="15.9"/><line x1="14.5" y1="14.5" x2="20" y2="20"/><line x1="8.1" y1="8.1" x2="12" y2="12"/>',
  eraser:
    '<path d="M7 21h13"/><path d="M18.6 10.4L11.6 3.4a2 2 0 0 0-2.8 0L3.4 8.8a2 2 0 0 0 0 2.8L9.8 18h4.8l4-4a2 2 0 0 0 0-3.6z"/>',
  link:
    '<path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.2"/>',
  shuffle:
    '<polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/>',
  skip:
    '<polygon points="5 4 15 12 5 20 5 4" fill="currentColor" stroke="none"/><line x1="19" y1="5" x2="19" y2="19"/>'
};

export function uiIcon(name, opts = {}) {
  const path = SVG_ICON_PATHS[name] || SVG_ICON_PATHS.music;
  const size = opts.size ? `width:${opts.size}px;height:${opts.size}px;` : '';
  const color = opts.color ? `color:${opts.color};` : '';
  const extraClass = opts.className ? ` ${opts.className}` : '';
  const styleAttr = (size || color || opts.style) ? ` style="${size}${color}${opts.style || ''}"` : '';
  return `<svg class="ui-icon${extraClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${styleAttr}>${path}</svg>`;
}

export function instrumentIcon(instrumentType, opts = {}) {
  if (instrumentType === 'drums') return uiIcon('drums', opts);
  if (instrumentType === 'keys') return uiIcon('keys', opts);
  if (instrumentType === 'bass') return uiIcon('bass', opts);
  return uiIcon('guitar', opts);
}

if (typeof window !== 'undefined') {
  window.uiIcon = uiIcon;
  window.instrumentIcon = instrumentIcon;
}
