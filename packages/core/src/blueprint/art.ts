/**
 * Blueprint's icons, shape dividers and masks (T-199e, D-634). Written by
 * tools/blueprint-export/settings.mjs from Blueprint (MIT, Copyright (c) 2026
 * John Dougan): change the tool, never this file.
 */

/** Icon name to the drawing inside its 24 by 24 frame. */
export const ICONS: Readonly<Record<string, string>> = {
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  "check-circle": '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16.5 9.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  "arrow-right": '<path d="M5 12h14M13 6l6 6-6 6"/>',
  "arrow-left": '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  "arrow-up": '<path d="M12 19V5M6 11l6-6 6 6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  "arrow-down": '<path d="M12 5v14M6 13l6 6 6-6"/>',
  "chevron-right": '<path d="M9 5l7 7-7 7"/>',
  "chevron-left": '<path d="M15 5l-7 7 7 7"/>',
  "chevron-down": '<path d="M5 9l7 7 7-7"/>',
  "chevron-up": '<path d="M5 15l7-7 7 7"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  heart:
    '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0112 7.3 4.3 4.3 0 0119.5 10c0 5.4-7.5 10-7.5 10z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.5v.5"/>',
  quote: '<path d="M5 18c2.5-1 4-3 4-6V7H5v5h4M15 18c2.5-1 4-3 4-6V7h-4v5h4"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  external: '<path d="M14 5h5v5M19 5l-8 8M18 14v5H5V6h5"/>',
  link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  "align-left": '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
  "align-center": '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
  "align-right": '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
  "align-justify": '<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>',
  phone:
    '<path d="M6.5 3.5h3l1.5 4.5-2 1.3a11 11 0 005.7 5.7l1.3-2 4.5 1.5v3a2 2 0 01-2 2A16.5 16.5 0 014.5 5.5a2 2 0 012-2z"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="1.5"/><path d="M4 7l8 6 8-6"/>',
  "map-pin":
    '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0113 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  calendar:
    '<rect x="4" y="5.5" width="16" height="14.5" rx="1.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20a7.5 7.5 0 0115 0"/>',
  users:
    '<circle cx="9" cy="9" r="3.3"/><path d="M3 19.5a6 6 0 0112 0M15.5 5.8a3.3 3.3 0 010 6.4M17.5 14a6 6 0 013.5 5.5"/>',
  home: '<path d="M4 11l8-6.5 8 6.5M6 9.5V20h12V9.5M10 20v-5.5h4V20"/>',
  building: '<path d="M4 20h16M6 20V9l6-4.5L18 9v11M9.5 20v-5h5v5M9 11h.01M15 11h.01"/>',
  book: '<path d="M5 4.5h10.5a3 3 0 013 3V20H8a3 3 0 01-3-3z"/><path d="M5 17a3 3 0 013-3h10.5"/>',
  camera: '<path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4z"/><circle cx="12" cy="13.3" r="3.3"/>',
  image:
    '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 3.5 3 3-2.5L20 17"/>',
  video: '<rect x="3.5" y="6.5" width="12" height="11" rx="1.5"/><path d="M15.5 10.5l5-3v9l-5-3"/>',
  music:
    '<path d="M9 17.5V5.5l10-2v12"/><circle cx="6.8" cy="17.5" r="2.3"/><circle cx="16.8" cy="15.5" r="2.3"/>',
  globe:
    '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.7 5.4 3.7 8.5s-1.2 5.9-3.7 8.5c-2.5-2.6-3.7-5.4-3.7-8.5S9.5 6.1 12 3.5z"/>',
  gift: '<rect x="4" y="9" width="16" height="11" rx="1"/><path d="M3.5 9h17M12 9v11M12 9c-1.5-3.5-5.5-4-5.5-1.5S10 9 12 9zm0 0c1.5-3.5 5.5-4 5.5-1.5S14 9 12 9z"/>',
  cart: '<path d="M3.5 4.5h2.5l2 10.5h10l2-7.5H7"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="16.5" cy="19" r="1.4"/>',
  tag: '<path d="M4 4h7.5l8.5 8.5-7.5 7.5L4 11.5z"/><circle cx="8.3" cy="8.3" r="1.3"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="1.5"/><path d="M8 10.5V8a4 4 0 018 0v2.5"/>',
  shield: '<path d="M12 3.5l7 3v5c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9v-5z"/>',
  lightbulb:
    '<path d="M9 17.5h6M10 20.5h4M12 3.5a6 6 0 00-3.6 10.8c.6.5 1.1 1.3 1.1 2.2v1h5v-1c0-.9.5-1.7 1.1-2.2A6 6 0 0012 3.5z"/>',
  trophy:
    '<path d="M8 4.5h8v5a4 4 0 01-8 0zM8 6.5H5a3 3 0 003 4M16 6.5h3a3 3 0 01-3 4M12 13.5v3.5M8.5 20h7M10 17h4"/>',
  leaf: '<path d="M5 19c0-8 5-13.5 14.5-14-.5 9.5-6 14.5-14 14.5zM5 19l7-7"/>',
  coffee:
    '<path d="M4.5 9.5h12v5a5 5 0 01-5 5h-2a5 5 0 01-5-5zM16.5 11h1.5a2.5 2.5 0 010 5h-1.5M8 3.5v3M11 3.5v3M14 3.5v3"/>',
  truck:
    '<path d="M3.5 6.5h10v10h-10zM13.5 10h4l3 3.5v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  chat: '<path d="M4 5.5h16v10H9.5L5 19.5v-4H4z"/>',
  "thumbs-up":
    '<path d="M7.5 11v9H4.5v-9zM7.5 11l3.5-7c1.6 0 2.6 1.2 2.3 2.8l-.6 3.2h5.6a2 2 0 012 2.4l-1.3 6A2 2 0 0117 20H7.5"/>',
  box: '<path d="M12 3.5l8 4v9l-8 4-8-4v-9z"/><path d="M4 7.5l8 4 8-4M12 11.5v9"/>',
  layers:
    '<path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
  grid: '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>',
  columns: '<rect x="3.5" y="4.5" width="17" height="15" rx="1"/><path d="M12 4.5v15"/>',
  heading: '<path d="M6 5v14M18 5v14M6 12h12"/>',
  text: '<path d="M5 6h14M5 10h14M5 14h14M5 18h9"/>',
  button: '<rect x="3.5" y="8" width="17" height="8" rx="4"/><path d="M8.5 12h7"/>',
  divider: '<path d="M3.5 12h17M7 7.5h10M7 16.5h10"/>',
  spacer: '<path d="M12 4v16M8 7.5l4-3.5 4 3.5M8 16.5l4 3.5 4-3.5"/>',
  code: '<path d="M8.5 7L3.5 12l5 5M15.5 7l5 5-5 5"/>',
  list: '<path d="M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01"/>',
  counter:
    '<path d="M4 18V9.5l2-1.5v10M10 9.5a2 2 0 014 0c0 2-4 4-4 8.5h4M17 9h3l-2 3a2.5 2.5 0 11-2 4"/>',
  progress: '<rect x="3.5" y="9.5" width="17" height="5" rx="2.5"/><path d="M6 12h7"/>',
  tabs: '<path d="M3.5 19.5V6.5h6v3h11v10z"/><path d="M9.5 6.5l1-2h5l1 2"/>',
  accordion:
    '<rect x="3.5" y="4" width="17" height="5" rx="1"/><rect x="3.5" y="11" width="17" height="9" rx="1"/>',
  compare:
    '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M12 3v18M9 12l-2-2M9 12l-2 2M15 12l2-2M15 12l2 2"/>',
  timeline:
    '<path d="M12 3v18"/><circle cx="12" cy="7" r="2"/><circle cx="12" cy="17" r="2"/><path d="M14 7h6M4 17h6"/>',
  countdown: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 1.5M9.5 3h5"/>',
  posts:
    '<rect x="3.5" y="4" width="7.5" height="7"/><rect x="13" y="4" width="7.5" height="7"/><path d="M3.5 14.5h7.5M3.5 18h5M13 14.5h7.5M13 18h5"/>',
  anchor: '<circle cx="12" cy="5.5" r="2"/><path d="M12 7.5V20M5 13a7 7 0 0014 0M8.5 10.5h7"/>',
  logo: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
  copyright: '<circle cx="12" cy="12" r="8.5"/><path d="M14.5 9.5a3.5 3.5 0 100 5"/>',
  section: '<rect x="3.5" y="5" width="17" height="14" rx="1"/><path d="M3.5 9h17"/>',
  "inner-section":
    '<rect x="3.5" y="4" width="17" height="16" rx="1"/><rect x="6.5" y="9" width="4.5" height="7.5"/><rect x="13" y="9" width="4.5" height="7.5"/>',
  slides:
    '<rect x="3.5" y="4.5" width="17" height="12" rx="1.5"/><path d="M7 9.5l-1.5 1.5L7 12.5M17 9.5l1.5 1.5L17 12.5M9.5 20h.01M12 20h.01M14.5 20h.01"/>',
  carousel:
    '<rect x="6.5" y="5.5" width="11" height="11" rx="1.5"/><path d="M3.5 7.5v7M20.5 7.5v7M9 13.5l2-2 1.5 1.5 1.5-1.5 1.5 1.5M10.5 20h.01M13.5 20h.01"/>',
  logos:
    '<rect x="3.5" y="5" width="7" height="6" rx="1"/><rect x="13.5" y="5" width="7" height="6" rx="1"/><rect x="3.5" y="13.5" width="7" height="6" rx="1"/><rect x="13.5" y="13.5" width="7" height="6" rx="1"/>',
  hotspot:
    '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><circle cx="9" cy="10" r="1.6"/><circle cx="15.5" cy="14.5" r="1.6"/><path d="M9 10h.01M15.5 14.5h.01"/>',
  lottie:
    '<path d="M5 19c4 0 5-3.5 6.5-7.5S14.5 5 19 5"/><circle cx="5" cy="19" r="1.2"/><circle cx="19" cy="5" r="1.2"/>',
  playlist:
    '<rect x="3.5" y="5" width="11" height="8" rx="1.2"/><path d="M8 7.5v3l2.5-1.5zM17.5 6h3M17.5 9.5h3M3.5 16.5h17M3.5 19.5h11"/>',
  audio:
    '<path d="M4.5 15v-3a7.5 7.5 0 0115 0v3"/><rect x="3.5" y="14" width="4" height="6" rx="1.5"/><rect x="16.5" y="14" width="4" height="6" rx="1.5"/>',
  pause:
    '<rect x="6.5" y="5" width="3.5" height="14" rx="1"/><rect x="14" y="5" width="3.5" height="14" rx="1"/>',
  volume:
    '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11"/>',
  "volume-x":
    '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>',
  "skip-back":
    '<path d="M4.5 12a7.5 7.5 0 107.5-7.5H8.5"/><path d="M10.5 2.5l-2 2 2 2"/><text x="12" y="15.3" font-size="7" font-family="sans-serif" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">15</text>',
  "skip-forward":
    '<path d="M19.5 12A7.5 7.5 0 1112 4.5h3.5"/><path d="M13.5 2.5l2 2-2 2"/><text x="12" y="15.3" font-size="7" font-family="sans-serif" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">15</text>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="1.5"/><path d="M15.5 8.5V6a1.5 1.5 0 00-1.5-1.5H6A1.5 1.5 0 004.5 6v8A1.5 1.5 0 006 15.5h2.5"/>',
  facebook:
    '<path d="M14 8.5h2.5V5H14a4 4 0 00-4 4v2.5H7.5V15H10v6h3.5v-6H16l.5-3.5h-3V9.5a1 1 0 011-1z"/>',
  instagram:
    '<rect x="4" y="4" width="16" height="16" rx="4.5"/><circle cx="12" cy="12" r="3.8"/><path d="M16.8 7.2h.01"/>',
  "x-social": '<path d="M5 4.5l14 15M19 4.5l-14 15"/>',
  youtube: '<rect x="3" y="6" width="18" height="12" rx="3.5"/><path d="M10.5 9.3v5.4l4.5-2.7z"/>',
  linkedin:
    '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 10.5v6M8 7.5v.01M11.5 16.5v-6M11.5 13a2.5 2.5 0 015 0v3.5"/>',
  tiktok: '<path d="M13.5 4v10.5a3.5 3.5 0 11-3-3.5M13.5 4c.3 2.5 2 4.2 4.5 4.5"/>',
  pinterest:
    '<circle cx="12" cy="12" r="8.5"/><path d="M11 9.5c.5-2 4.5-2 4.5 1 0 2.5-2.5 3.8-3.8 2.2M11.5 11l-2.3 9.3"/>',
  whatsapp:
    '<path d="M4.5 19.5l1.2-4A8 8 0 1112 20a8 8 0 01-3.6-.9z"/><path d="M9.5 9c.5 2.5 2.5 4.5 5 5l1-1.3"/>',
  threads:
    '<path d="M16 9.5c-.7-2-2.3-3-4.3-3-3 0-5 2.3-5 5.5s2 5.5 5.2 5.5c2.7 0 4.6-1.6 4.6-3.8 0-2.2-1.8-3.4-4.3-3.2-1.6.1-2.6 1-2.6 2.1 0 1.2 1 1.9 2.3 1.9 2.4 0 3.3-2.3 3.3-5.5"/>',
  rss: '<path d="M5 5a14 14 0 0114 14M5 11a8 8 0 018 8"/><circle cx="6" cy="18" r="1.3"/>',
  bluesky:
    '<path d="M12 11C10.5 8 7 4.5 4.5 4.5c-1.5 0-1.5 2-1 4.5.5 2 2 3 4.5 3-2.5.5-4 2-2 4s4 .5 6-3.5c2 4 4 5.5 6 3.5s.5-3.5-2-4c2.5 0 4-1 4.5-3 .5-2.5.5-4.5-1-4.5C17 4.5 13.5 8 12 11z"/>',
  mastodon:
    '<path d="M19.5 12.5c-.2 1.6-2 3-4.4 3.2-2 .2-4 .1-6-.4.2 1.7 1.7 1.8 3.1 1.9 1.4 0 2.7-.4 2.7-.4l.1 1.4s-1 .5-2.8.6c-1 .1-2.4 0-4-.4-4-1.1-3.7-6.2-3.7-10.4 0-3.5 2.3-4.5 2.3-4.5C8 3.8 10 3.6 12 3.6s4 .2 5.2.7c0 0 2.3 1 2.3 4.5 0 0 .2 1.7 0 3.7z"/><path d="M8.5 13V9.3a1.8 1.8 0 013.5-.5 1.8 1.8 0 013.5.5V13M12 8.8v2.7"/>',
  snapchat:
    '<path d="M12 3.5c-3 0-5 2.2-5 5.2V11l-1.8-.4c-.6 0-.8.7-.3 1l2 1c-.6 1.6-1.8 2.8-3.4 3.3.3.8 1.4 1 2.3 1.1l.4 1.3c1-.1 2-.3 3 .2.9.6 1.7 1 2.8 1s1.9-.4 2.8-1c1-.5 2-.3 3-.2l.4-1.3c.9-.1 2-.3 2.3-1.1-1.6-.5-2.8-1.7-3.4-3.3l2-1c.5-.3.3-1-.3-1L17 11V8.7c0-3-2-5.2-5-5.2z"/>',
  discord:
    '<path d="M8.5 6.5c-1.6.3-3 .8-4.3 1.6C2.7 11 2.2 14 2.5 17c1.5 1.2 3 2 4.8 2.5l1.1-1.8M15.5 6.5c1.6.3 3 .8 4.3 1.6 1.5 2.9 2 5.9 1.7 8.9-1.5 1.2-3 2-4.8 2.5l-1.1-1.8M7 16.3c3.3 1.4 6.7 1.4 10 0M7.3 7.6c3.1-1 6.3-1 9.4 0"/><circle cx="9.2" cy="12.5" r="1.3"/><circle cx="14.8" cy="12.5" r="1.3"/>',
  vimeo:
    '<path d="M3.5 8.5l1 1.2c1.5-1 2.3-1.3 2.8.2l2.2 7.6c.8 2 2 2.3 3.5 1 2.5-2.2 7-7.8 7.5-11.5.3-2.5-1.7-3.5-4-2.8-1.5.5-2.8 1.8-3.5 3.8 1.8-.8 3 0 2.2 2-.6 1.3-1.8 3-2.5 3s-1.4-3.5-2-6.5C10 4.5 8 5.5 3.5 8.5z"/>',
  flickr: '<circle cx="7" cy="12" r="3.8"/><circle cx="17" cy="12" r="3.8"/>',
  spotify:
    '<circle cx="12" cy="12" r="8.8"/><path d="M7 9.5c3.5-1 7.5-.7 10.5 1M7.5 12.8c3-.8 6-.5 8.5 1M8 15.8c2.3-.5 4.6-.3 6.5.8"/>',
  yelp: '<path d="M11.5 3.5v9L6.3 6.8a8 8 0 015.2-3.3zM13.5 12.8l6-1.8a8 8 0 01-.6 5zM12.6 15.2l3.6 4.4a8 8 0 01-4.6 1.4zM10.6 14.3l-5.2 2.4a8 8 0 01-.9-4.7z"/>',
  tripadvisor:
    '<circle cx="7" cy="13.5" r="3.5"/><circle cx="17" cy="13.5" r="3.5"/><circle cx="7" cy="13.5" r=".9"/><circle cx="17" cy="13.5" r=".9"/><path d="M2.5 9h3M18.5 9h3M5.5 9c4-2.7 9-2.7 13 0M10.5 16l1.5 2.5 1.5-2.5"/>',
  "price-table":
    '<rect x="4.5" y="3.5" width="15" height="17" rx="1.5"/><path d="M8 8h8M10 12h4M8 16.5h8"/>',
  "price-list":
    '<path d="M4 7h6M4 12h6M4 17h6M12.5 7h.01M14.5 7h.01M17 7h3M12.5 12h.01M14.5 12h.01M17 12h3M12.5 17h.01M14.5 17h.01M17 17h3"/>',
  megaphone:
    '<path d="M4 10v4h3l8.5 4.5v-13L7 10z"/><path d="M7 14l1.5 5h2.5L10 15M18.5 9.5a3 3 0 010 5"/>',
  flip: '<rect x="3.5" y="5" width="9" height="14" rx="1.5"/><path d="M15.5 5h3a2 2 0 012 2v10a2 2 0 01-2 2h-3M16.5 9.5l-2-2 2-2"/>',
  headline: '<path d="M5 5.5h14M12 5.5v9"/><path d="M4 19c2.7-1.8 5.3 1.8 8 0s5.3 1.8 8 0"/>',
  "id-card":
    '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><circle cx="9" cy="11" r="2.3"/><path d="M5.8 16.5a3.4 3.4 0 016.4 0M14.5 10h3.5M14.5 13.5h3.5"/>',
  toggle: '<rect x="3" y="7.5" width="18" height="9" rx="4.5"/><circle cx="16.5" cy="12" r="2.5"/>',
  "image-accordion":
    '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M7.5 5v14M11.5 5v14M17 5v14"/>',
  "arrow-up-circle":
    '<circle cx="12" cy="12" r="8.5"/><path d="M12 16.5v-9M8.5 11L12 7.5l3.5 3.5"/>',
  toc: '<path d="M4 6h2M4 12h2M4 18h2M9 6h11M11.5 12h8.5M11.5 18h8.5"/>',
  breadcrumbs: '<path d="M3.5 8l3.5 4-3.5 4M10 8l3.5 4-3.5 4M16.5 8l3.5 4-3.5 4"/>',
  share:
    '<circle cx="17.5" cy="5.5" r="2.5"/><circle cx="6.5" cy="12" r="2.5"/><circle cx="17.5" cy="18.5" r="2.5"/><path d="M8.7 10.7l6.6-3.9M8.7 13.3l6.6 3.9"/>',
  printer:
    '<path d="M7 9V4h10v5M7 17H4.5V9h15v8H17"/><rect x="7" y="14" width="10" height="6" rx=".5"/>',
  telegram:
    '<path d="M20.5 4.5L3.5 11.2l5.8 2.1M20.5 4.5l-3 15-8.2-6.2M20.5 4.5L9.3 13.3v5.2l3-3.3"/>',
  reddit:
    '<ellipse cx="12" cy="14.5" rx="7.5" ry="5"/><circle cx="18" cy="5" r="1.5"/><path d="M12 9.5l1.3-5 4.2 1M9.2 13.8h.01M14.8 13.8h.01M9.5 16.7c1.5.9 3.5.9 5 0"/>',
  tumblr:
    '<path d="M10 3.5v4H7.5v3.5H10v5.5a3.5 3.5 0 003.5 3.5H17v-3.5h-2.5a1 1 0 01-1-1V11H17V7.5h-3.5v-4z"/>',
  table:
    '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/>',
  chart: '<path d="M4 4v16h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
  "arrows-h": '<path d="M3.5 12h17M7.5 8l-4 4 4 4M16.5 8l4 4-4 4"/>',
  "arrows-v": '<path d="M12 3.5v17M8 7.5l4-4 4 4M8 16.5l4 4 4-4"/>',
  "user-card":
    '<circle cx="12" cy="9" r="3.5"/><path d="M5.5 19.5a6.5 6.5 0 0113 0"/><rect x="3.5" y="3.5" width="17" height="17" rx="2"/>',
  archive:
    '<rect x="3.5" y="4.5" width="17" height="4.5" rx="1"/><path d="M5 9v10.5h14V9M10 13h4"/>',
  sitemap:
    '<rect x="9" y="3.5" width="6" height="4.5" rx="1"/><rect x="3" y="16" width="6" height="4.5" rx="1"/><rect x="15" y="16" width="6" height="4.5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
  "log-in": '<path d="M14 4.5h4.5a1 1 0 011 1v13a1 1 0 01-1 1H14M4.5 12h10M11 8l4 4-4 4"/>',
  panel:
    '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M14 4.5v15M16.5 8.5h1.5M16.5 11.5h1.5"/>',
  folder:
    '<path d="M3.5 7A1.5 1.5 0 015 5.5h4.3l2 2.2H19a1.5 1.5 0 011.5 1.5v8.3A1.5 1.5 0 0119 19H5a1.5 1.5 0 01-1.5-1.5z"/>',
  "folder-image":
    '<path d="M3.5 7A1.5 1.5 0 015 5.5h4.3l2 2.2H19a1.5 1.5 0 011.5 1.5v8.3A1.5 1.5 0 0119 19H5a1.5 1.5 0 01-1.5-1.5z"/><path d="M7 16.5l3-3 2 2 2.5-2.5 2.5 3.5"/><circle cx="9" cy="11" r="1"/>',
  "folder-files":
    '<path d="M3.5 7A1.5 1.5 0 015 5.5h4.3l2 2.2H19a1.5 1.5 0 011.5 1.5v8.3A1.5 1.5 0 0119 19H5a1.5 1.5 0 01-1.5-1.5z"/><path d="M8 12h8M8 15.5h5"/>',
  file: '<path d="M6.5 3.5h7l4.5 4.5v12a.5.5 0 01-.5.5h-11a.5.5 0 01-.5-.5V4a.5.5 0 01.5-.5z"/><path d="M13.5 3.5V8h4.5"/>',
  flipbook:
    '<path d="M12 6.5C10.2 5 7.5 4.5 3.5 4.8v13.5c4-.3 6.7.2 8.5 1.7 1.8-1.5 4.5-2 8.5-1.7V4.8c-4-.3-6.7.2-8.5 1.7zM12 6.5V20"/><path d="M15 9.5c1.2-.5 2.4-.6 3.5-.6"/>',
  "video-gallery":
    '<rect x="3.5" y="4" width="7.5" height="7" rx="1"/><rect x="13" y="4" width="7.5" height="7" rx="1"/><rect x="3.5" y="13" width="7.5" height="7" rx="1"/><rect x="13" y="13" width="7.5" height="7" rx="1"/><path d="M6.5 6.2v2.6l2.2-1.3zM16 6.2v2.6l2.2-1.3z"/>',
  "rotate-360":
    '<ellipse cx="12" cy="12" rx="8.5" ry="3.8"/><path d="M12 3.5v4M9.5 18.2L12 15.8l-2.5-2.4"/>',
  "rotate-left": '<path d="M4.5 12a7.5 7.5 0 107.5-7.5H8.5M8.5 4.5L11 2M8.5 4.5L11 7"/>',
  "rotate-right": '<path d="M19.5 12A7.5 7.5 0 1112 4.5h3.5M15.5 4.5L13 2M15.5 4.5L13 7"/>',
  fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  "zoom-in": '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20 20M8 10.5h5M10.5 8v5"/>',
  "zoom-out": '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20 20M8 10.5h5"/>',
  cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  reviews:
    '<rect x="3.5" y="4.5" width="17" height="12" rx="2"/><path d="M8 20l3-3.5M8.5 9.5l1.2 1.1 1.6-.2-.7 1.4.6 1.5-1.5-.6-1.4.8.2-1.6-1.1-1.2 1.6-.3zM14 9h3.5M14 12h3.5"/>',
  "image-swap":
    '<rect x="3.5" y="3.5" width="11" height="11" rx="1.5"/><path d="M17.5 9.5h1.5a1.5 1.5 0 011.5 1.5v8a1.5 1.5 0 01-1.5 1.5h-8A1.5 1.5 0 019.5 19v-1.5"/><path d="M6.5 11.5l2-2.5 2 2 1.5-1.5"/>',
  reveal: '<path d="M4.5 5h15M4.5 9h15M4.5 13h10"/><path d="M8.5 17.5l3.5 3 3.5-3"/>',
  tooltip:
    '<path d="M4.5 4.5h15a1 1 0 011 1v9a1 1 0 01-1 1h-5L12 19l-2.5-3.5h-5a1 1 0 01-1-1v-9a1 1 0 011-1z"/><path d="M12 8v.01M12 10.5v2.5"/>',
  "progress-ring":
    '<circle cx="12" cy="12" r="8.5" opacity=".35"/><path d="M12 3.5a8.5 8.5 0 018.2 10.7"/><path d="M9.5 12h5"/>',
  stats:
    '<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.5"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="1.5"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="1.5"/><rect x="13" y="13" width="7.5" height="7.5" rx="1.5"/><path d="M6 8.5v-2M8.5 8.5V6M15.5 8.5h3M6 17.5h3M15.5 17.5h3"/>',
  marquee:
    '<path d="M2.5 12h4M9 12h6M17.5 12h4"/><path d="M5 8.5L2.5 12 5 15.5M19 8.5l2.5 3.5-2.5 3.5"/>',
  steps:
    '<circle cx="5" cy="12" r="2.5"/><circle cx="12" cy="12" r="2.5"/><circle cx="19" cy="12" r="2.5"/><path d="M7.5 12h2M14.5 12h2"/>',
  "button-group":
    '<rect x="2.5" y="8" width="9" height="8" rx="2"/><rect x="12.5" y="8" width="9" height="8" rx="2"/>',
  ticker: '<rect x="2.5" y="7" width="19" height="10" rx="1.5"/><path d="M7.5 7v10M10 12h9"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0112 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2 2 0 004 0"/>',
  "svg-file":
    '<path d="M6.5 3.5h7l4.5 4.5v12a.5.5 0 01-.5.5h-11a.5.5 0 01-.5-.5V4a.5.5 0 01.5-.5z"/><path d="M13.5 3.5V8h4.5"/><path d="M8.5 16.5l2-5 2 5M15.5 11.5l-1.5 5"/>',
  "dual-heading":
    '<path d="M4 6h7M7.5 6v12"/><rect x="12.5" y="9" width="8" height="9" rx="1"/><path d="M14.5 15.5V11.5l2 2 2-2v4"/>',
  "reading-time":
    '<path d="M12 6.5C10.2 5 7.5 4.5 3.5 4.8v13.5c4-.3 6.7.2 8.5 1.7 1.8-1.5 4.5-2 8.5-1.7V4.8c-4-.3-6.7.2-8.5 1.7zM12 6.5V20"/><circle cx="17.5" cy="11" r="2.5"/><path d="M17.5 9.8V11l.8.6"/>',
  device: '<rect x="6.5" y="2.5" width="11" height="19" rx="2"/><path d="M10.5 5h3M11.5 18.5h1"/>',
  laptop: '<rect x="4.5" y="5" width="15" height="10" rx="1"/><path d="M2.5 18.5h19l-1.5-3.5H4z"/>',
  sidebar:
    '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M15 4.5v15M17 8h1.5M17 11h1.5M17 14h1.5"/>',
  "file-pdf":
    '<path d="M6.5 3.5h7l4.5 4.5v12a.5.5 0 01-.5.5h-11a.5.5 0 01-.5-.5V4a.5.5 0 01.5-.5z"/><path d="M13.5 3.5V8h4.5M8.5 17v-4h1.3a1.2 1.2 0 010 2.4H8.5M13 13v4h.8a1.8 1.8 0 001.7-2 1.8 1.8 0 00-1.7-2z"/>',
  "file-zip":
    '<path d="M6.5 3.5h7l4.5 4.5v12a.5.5 0 01-.5.5h-11a.5.5 0 01-.5-.5V4a.5.5 0 01.5-.5z"/><path d="M13.5 3.5V8h4.5M10 3.5v2h1.5v2H10v2h1.5v2H10v1.5"/><rect x="9.3" y="13" width="2.8" height="3.5" rx=".6"/>',
  "file-doc":
    '<path d="M6.5 3.5h7l4.5 4.5v12a.5.5 0 01-.5.5h-11a.5.5 0 01-.5-.5V4a.5.5 0 01.5-.5z"/><path d="M13.5 3.5V8h4.5M8.5 12h7M8.5 14.5h7M8.5 17h4.5"/>',
  "file-sheet":
    '<path d="M6.5 3.5h7l4.5 4.5v12a.5.5 0 01-.5.5h-11a.5.5 0 01-.5-.5V4a.5.5 0 01.5-.5z"/><path d="M13.5 3.5V8h4.5"/><rect x="8.5" y="11.5" width="7" height="6" rx=".5"/><path d="M8.5 14.5h7M12 11.5v6"/>',
  filter: '<path d="M3.5 5h17l-6.5 8v6l-4 1.5V13z"/>',
  rows: '<rect x="3.5" y="4" width="17" height="6.5" rx="1.5"/><rect x="3.5" y="13.5" width="17" height="6.5" rx="1.5"/>',
  "text-path":
    '<path d="M3 17c3-7 6-9 9-9s6 2 9 9"/><path d="M8 13.5l1.5-3.5M12 11.5V8M16 13.5l-1.5-3.5"/>',
  "read-more":
    '<path d="M4 5h16M4 9h12"/><path d="M4 13h3M10 13h4M17 13h3" stroke-dasharray="0"/><path d="M4 17.5h9M16 15.5l2.5 2.5-2.5 2.5"/>',
  wordpress:
    '<circle cx="12" cy="12" r="9"/><path d="M5.5 8.5l4 11M9.5 7.5l5 12M14.5 7.5h3.5l-2.6 8.2M7 7.5h4.5"/>',
  "toggle-list":
    '<rect x="3.5" y="3.5" width="17" height="5" rx="1.5"/><rect x="3.5" y="10.5" width="17" height="10" rx="1.5"/><path d="M15.5 5.2l1.2 1.2 1.2-1.2M15.5 13.2l1.2-1.2 1.2 1.2M6.5 15.5h8M6.5 18h5"/>',
  "progress-tracker":
    '<path d="M3 4.5h18"/><path d="M3 4.5h10" stroke-width="3"/><rect x="5" y="8.5" width="14" height="12" rx="1.5"/><path d="M8 12h8M8 15h8M8 18h5"/>',
  paypal:
    '<path d="M7.5 20.5l2.8-17h6c3 0 4.6 1.8 4.1 4.6-.6 3.3-2.9 5-6.3 5h-2.4L10.6 20.5z"/><path d="M5 17.5l2.7-15"/>',
  "social-embed":
    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14.5 8.5h-1.2c-1 0-1.8.8-1.8 1.8v9.7M10 13h4.5"/>',
  portfolio:
    '<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="1"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="1"/><rect x="13" y="13" width="7.5" height="7.5" rx="1"/><path d="M5.5 9l2-2 2 2M15 18.5l2-2 2 2"/>',
  "media-carousel":
    '<rect x="6.5" y="5" width="11" height="10" rx="1.5"/><path d="M3.5 7v6M20.5 7v6M10.5 8.3v3.4l3-1.7z"/><rect x="5" y="17.5" width="3.5" height="2.5" rx=".5"/><rect x="10.25" y="17.5" width="3.5" height="2.5" rx=".5"/><rect x="15.5" y="17.5" width="3.5" height="2.5" rx=".5"/>',
  "image-zoom":
    '<rect x="3" y="3" width="13" height="13" rx="1.5"/><circle cx="15.5" cy="15.5" r="4.5"/><path d="M18.8 18.8L21.5 21.5M14 15.5h3M15.5 14v3"/>',
  "scrolling-image":
    '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M8.5 7h7M8.5 10h7M8.5 13h5"/><path d="M12 15.5v3.5M10.5 17.5l1.5 1.5 1.5-1.5"/>',
  comparison:
    '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9h18M9 4v16M15 4v16"/><path d="M10.6 13.8l1 1 1.8-1.9M16.6 13.8l1 1 1.8-1.9"/>',
  "review-box":
    '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M7 8h6M7 12h10M7 16h7"/><path d="M7 12h6.5" stroke-width="2.6"/><circle cx="17" cy="7.5" r="1.5"/>',
  "how-to":
    '<circle cx="5.5" cy="6" r="2"/><circle cx="5.5" cy="12" r="2"/><circle cx="5.5" cy="18" r="2"/><path d="M10 6h10M10 12h10M10 18h7"/><path d="M5.5 8v2M5.5 14v2"/>',
  recipe:
    '<path d="M6.5 11h11v2.5a5.5 5.5 0 01-11 0z"/><path d="M4.5 11h15M9 7.5c0-1.2 1-1.2 1-2.4M12 7.5c0-1.2 1-1.2 1-2.4M15 7.5c0-1.2 1-1.2 1-2.4"/><path d="M9 19.5h6"/>',
  album:
    '<rect x="6.5" y="6.5" width="14" height="14" rx="1.5"/><path d="M3.5 16.5v-12a1 1 0 011-1h12"/><path d="M6.5 17l4-4 3 3 2-2 5 5"/><circle cx="16" cy="10" r="1.3"/>',
  "hover-card":
    '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M3.5 14l4.5-4.5 4 4 2.5-2.5 6 6"/><path d="M3.5 16.5h17v2a2 2 0 01-2 2h-13a2 2 0 01-2-2z" fill="currentColor" stroke="none" opacity=".25"/>',
};

/** Shape divider name to its layers: how solid each is, and its outline in a 1000 by 100 frame. */
export const SHAPES: Readonly<Record<string, readonly (readonly [number, string])[]>> = {
  waves: [[1, "M0 0H1000V40C916 80 833 0 750 40S583 80 500 40 333 0 250 40 83 80 0 40Z"]],
  "waves-opacity": [
    [0.33, "M0 0H1000V60C875 100 750 30 625 60S375 100 250 60 125 30 0 60Z"],
    [0.66, "M0 0H1000V40C900 75 800 10 700 40S500 75 400 40 200 10 100 40 0 40 0 40Z"],
    [1, "M0 0H1000V20C916 50 833 0 750 20S583 50 500 20 333 0 250 20 83 50 0 20Z"],
  ],
  "wave-brush": [
    [
      1,
      "M0 0H1000V45C980 52 960 38 940 46S900 60 880 50 845 35 820 47 780 62 750 52 705 30 680 44 640 66 610 55 570 33 545 45 505 64 475 52 435 30 410 44 370 64 340 52 300 33 275 46 235 62 205 50 170 35 145 47 105 63 75 52 40 36 20 46 0 50 0 50Z",
    ],
  ],
  curve: [[1, "M0 0H1000C750 135 250 135 0 0Z"]],
  "curve-asymmetric": [[1, "M0 0H1000C860 140 320 90 0 0Z"]],
  arrow: [[1, "M0 0H1000V20H540L500 100 460 20H0Z"]],
  split: [[1, "M0 0H1000V50H560C520 50 510 100 500 100S480 50 440 50H0Z"]],
  book: [[1, "M0 0H1000C760 0 560 20 500 100 440 20 240 0 0 0Z"]],
  clouds: [
    [
      1,
      "M0 0H1000V35A70 45 0 0 1 860 40 55 35 0 0 1 750 30 80 50 0 0 1 590 38 60 40 0 0 1 470 32 75 48 0 0 1 320 40 55 35 0 0 1 210 30 70 45 0 0 1 70 38 40 30 0 0 1 0 35Z",
    ],
  ],
  mountains: [[1, "M0 0H1000V30L900 70 800 20 650 80 500 30 350 90 200 40 100 75 0 35Z"]],
  zigzag: [
    [
      1,
      "M0 0H1000V20L975 60L950 20L925 60L900 20L875 60L850 20L825 60L800 20L775 60L750 20L725 60L700 20L675 60L650 20L625 60L600 20L575 60L550 20L525 60L500 20L475 60L450 20L425 60L400 20L375 60L350 20L325 60L300 20L275 60L250 20L225 60L200 20L175 60L150 20L125 60L100 20L75 60L50 20L25 60L0 20Z",
    ],
  ],
  pyramids: [
    [
      1,
      "M0 0H1000L917 60 833 15 750 85 667 25 583 70 500 10 417 90 333 20 250 65 167 15 83 75 0 0Z",
    ],
  ],
  triangle: [[1, "M0 0H1000L500 100Z"]],
  "triangle-asymmetric": [[1, "M0 0H1000L700 100Z"]],
  tilt: [[1, "M0 0H1000V8L0 100Z"]],
  "opacity-tilt": [
    [0.33, "M0 0H1000V100L0 40Z"],
    [0.66, "M0 0H1000V70L0 20Z"],
    [1, "M0 0H1000V40L0 0Z"],
  ],
  "opacity-fan": [
    [0.33, "M0 0H1000V100L500 30 0 100Z"],
    [0.66, "M0 0H1000V65L500 15 0 65Z"],
    [1, "M0 0H1000V35L500 0 0 35Z"],
  ],
  drops: [
    [
      1,
      "M0 0H1000V10C960 10 950 60 920 60S880 10 840 10 790 45 760 45 720 10 680 10 640 70 600 70 560 10 520 10 480 50 450 50 410 10 370 10 330 65 300 65 260 10 220 10 180 40 150 40 110 10 70 10 40 55 20 55 0 10 0 10Z",
    ],
  ],
  round: [[1, "M0 0H1000H620C620 130 380 130 380 0H0Z"]],
  steps: [[1, "M0 0H1000V20H800V40H600V60H400V80H200V100H0Z"]],
};

/** Mask name to its picture (an SVG file the public site serves). */
export const MASKS: Readonly<Record<string, string>> = {
  circle:
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><circle cx='50' cy='50' r='50'/></svg>",
  flower:
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><circle cx='50' cy='50' r='32'/><circle cx='80' cy='50' r='20'/><circle cx='71.21' cy='71.21' r='20'/><circle cx='50' cy='80' r='20'/><circle cx='28.79' cy='71.21' r='20'/><circle cx='20' cy='50' r='20'/><circle cx='28.79' cy='28.79' r='20'/><circle cx='50' cy='20' r='20'/><circle cx='71.21' cy='28.79' r='20'/></svg>",
  sketch:
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><path d='M9 13C26 2 69 1 89 8s11 38 7 61-9 25-40 27S7 95 4 70-1 23 9 13Z'/></svg>",
  triangle:
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><path d='M50 2 99 96H1Z'/></svg>",
  blob: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><path d='M54 3c22 3 43 19 42 44-1 26-20 49-46 50C24 98 3 80 4 52 5 25 30 0 54 3Z'/></svg>",
  hexagon:
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><path d='M25 4h50l25 46-25 46H25L0 50Z'/></svg>",
  star: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><path d='M50 2l12 34h36L69 58l11 36-30-21-30 21 11-36L2 36h36Z'/></svg>",
};
