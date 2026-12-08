import { TYPES } from './shared.js';

const paths = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
  brush: '<path d="m9 13 9-9a2.1 2.1 0 0 1 3 3l-9 9M9 13l3 3M8 14c-4 0-3 6-6 6 6 2 10-2 8-5"/>',
  share: '<path d="M12 16V3m-4 4 4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  snow: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 3 3-3M9 20l3-3 3 3M3 10l4-1V5M21 14l-4 1v4M3 14l4 1v4M21 10l-4-1V5"/>',
  light: '<path d="M9 18h6m-5 3h4M8.1 14a6 6 0 1 1 7.8 0c-.8.7-.9 1.5-.9 2H9c0-.5-.1-1.3-.9-2Z"/>',
  music: '<path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="3"/><ellipse cx="18" cy="16" rx="3" ry="3"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  edit: '<path d="m16 3 5 5-12 12-6 1 1-6ZM14 5l5 5"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  rotate: '<path d="M3 10a9 9 0 1 1 1 7M3 4v6h6"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m3 6 9 7 9-7"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  spark: '<path d="m12 2 2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6Z"/>',
  turnLeft: '<path d="M9 7H4V2"/><path d="M4.6 7A9 9 0 1 1 3.5 13"/>',
  turnRight: '<path d="M15 7h5V2"/><path d="M19.4 7A9 9 0 1 0 20.5 13"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.3a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2.2-2.5 3.8M12 17h.01"/>',
};
export function icon(name, cls = '') {
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.spark}</svg>`;
}
const colors = { red: ['#ba484b', '#ed7c76'], gold: ['#dea742', '#ffe191'], pink: ['#d58391', '#ffc6d0'], blue: ['#56828b', '#b5e0df'] };
export function ornamentArt(type, color = 'red') {
  const item = TYPES[type];
  if (!item) return '';
  if (item.image) return `<img src="${item.image}" alt="" width="100" height="100" draggable="false">`;
  const [dark, light] = colors[color] || colors.red;
  let shape = '';
  if (type === 'bauble') shape = `<path d="M44 21v-7h12v7" fill="#ba974e"/><circle cx="50" cy="57" r="32" fill="${dark}"/><path d="M23 42q27 14 54 0v12q-27 14-54 0Z" fill="${light}"/><ellipse cx="37" cy="36" rx="8" ry="4" transform="rotate(-35 37 36)" fill="#fff" opacity=".5"/>`;
  if (type === 'bow') shape = `<path d="m46 48-19 41-1-17-16 2 25-34m20 8 19 41 1-17 16 2-25-34" fill="${dark}"/><path d="M47 47C17 3 4 18 13 44c4 12 21 13 34 3Zm6 0C83 3 96 18 87 44c-4 12-21 13-34 3Z" fill="${light}" stroke="${dark}" stroke-width="4"/><rect x="42" y="35" width="17" height="21" rx="7" fill="${dark}"/>`;
  if (type === 'candy') shape = `<path d="M44 85V33c0-25 35-25 35 0v8" fill="none" stroke="#fffaf0" stroke-width="16" stroke-linecap="round"/><path d="m37 68 14 8m-14-28 14 8m-14-28 14 8m4-22 9 12m12-6-4 14" fill="none" stroke="${dark}" stroke-width="9"/>`;
  if (type === 'bell') shape = `<circle cx="50" cy="15" r="7" fill="none" stroke="#bf8e38" stroke-width="4"/><circle cx="50" cy="80" r="9" fill="#bf8e38"/><path d="M20 70c12-12 8-26 14-39 5-12 27-12 32 0 6 13 2 27 14 39q-30 16-60 0" fill="#efc25e" stroke="#d8a13b" stroke-width="3"/><path d="M39 36q-5 10-4 22" stroke="#fff0af" stroke-width="6" stroke-linecap="round"/><path d="M17 70q33 14 66 0" stroke="#d8a13b" stroke-width="6" stroke-linecap="round"/><path d="m48 25-18-11v20l18-9m4 0 18-11v20L52 25" fill="${dark}"/>`;
  if (type === 'star') shape = '<path d="m50 9 12 26 28 4-21 21 5 30-24-14-25 14 5-30L9 39l29-4Z" fill="#ffd36e" stroke="#e9b84e" stroke-width="3" stroke-linejoin="round"/><path d="m50 18-7 23-22 3 19 7Z" fill="#fff1bc"/>';
  if (type === 'heart') shape = `<path d="M50 85C29 69 9 53 14 32c5-19 28-21 36-4 8-17 31-15 36 4 5 21-15 37-36 53Z" fill="${dark}"/><path d="M25 37c1-9 9-12 14-7" fill="none" stroke="${light}" stroke-width="7" stroke-linecap="round"/>`;
  // Original milk-dessert friends drawn for this tree.
  const eyes = (y, spread = 8, r = 3.4) => `<circle cx="${50 - spread}" cy="${y}" r="${r}" fill="#3a2a20"/><circle cx="${50 + spread}" cy="${y}" r="${r}" fill="#3a2a20"/><circle cx="${49 - spread}" cy="${y - 1.3}" r="1.2" fill="#fff"/><circle cx="${49 + spread}" cy="${y - 1.3}" r="1.2" fill="#fff"/>`;
  const cheeks = (y, spread = 15) => `<ellipse cx="${50 - spread}" cy="${y}" rx="4.5" ry="2.6" fill="#ff98a2" opacity=".65"/><ellipse cx="${50 + spread}" cy="${y}" rx="4.5" ry="2.6" fill="#ff98a2" opacity=".65"/>`;
  if (type === 'penguin') shape = `<ellipse cx="22" cy="66" rx="6" ry="14" transform="rotate(22 22 66)" fill="#c9884c"/><ellipse cx="78" cy="66" rx="6" ry="14" transform="rotate(-22 78 66)" fill="#c9884c"/><ellipse cx="50" cy="64" rx="28" ry="30" fill="#c9884c"/><ellipse cx="50" cy="69" rx="20" ry="22" fill="#fff6e4"/><circle cx="50" cy="40" r="23" fill="#c9884c"/><ellipse cx="50" cy="44" rx="17" ry="14" fill="#fff6e4"/><circle cx="41" cy="20" r="7" fill="#fffaf0"/><circle cx="59" cy="20" r="7" fill="#fffaf0"/><circle cx="50" cy="16" r="8.5" fill="#fffaf0"/><circle cx="50" cy="8.5" r="4" fill="#d8263a"/>${eyes(42, 7.5, 3.2)}<path d="M46 47h8l-4 5Z" fill="#f3a33b"/>${cheeks(49, 13)}<path d="M28 59q22 10 44 0v7q-22 10-44 0Z" fill="${dark}"/><path d="M60 64l5 15-8-3Z" fill="${dark}"/><ellipse cx="40" cy="93" rx="8" ry="3.5" fill="#f3a33b"/><ellipse cx="60" cy="93" rx="8" ry="3.5" fill="#f3a33b"/>`;
  if (type === 'pudding') shape = `<path d="M37 34C31 25 28 22 26 13M31 26l-8-3M30 19l-6 2M63 34c6-9 9-12 11-21M69 26l8-3M70 19l6 2" fill="none" stroke="#8a5428" stroke-width="4" stroke-linecap="round"/><ellipse cx="50" cy="91" rx="36" ry="6" fill="#fffaf0"/><path d="M29 44h42l9 41q0 6-8 6H28q-8 0-8-6Z" fill="#ffd36e"/><path d="M27 40q23-9 46 0v4q-1 6-6 5-2 9-6 1-4 7-8 0-3 8-7 0-4 7-7 0-5 2-6-5Z" fill="#9c4d15"/><path d="M34 52q3 14 1 30" stroke="#fff3c4" stroke-width="4" stroke-linecap="round" opacity=".7"/>${eyes(62, 9, 3.4)}${cheeks(70, 17)}<circle cx="50" cy="73" r="5.5" fill="#ff3b3b"/><circle cx="48.5" cy="71.5" r="1.6" fill="#fff" opacity=".8"/><path d="M45 81q5 3 10 0" fill="none" stroke="#7a4a20" stroke-width="2" stroke-linecap="round"/>`;
  if (type === 'cloud') shape = `<path d="M50 70v12" stroke="#dfb07e" stroke-width="2"/><path d="m50 82 3 6 6 1-4 4 1 6-6-3-6 3 1-6-4-4 6-1Z" fill="#ffd36e"/><ellipse cx="50" cy="66" rx="31" ry="8" fill="#dfb07e"/><circle cx="29" cy="54" r="15" fill="#fff8ec"/><circle cx="71" cy="54" r="15" fill="#fff8ec"/><circle cx="41" cy="40" r="15" fill="#fff8ec"/><circle cx="60" cy="41" r="14" fill="#fff8ec"/><ellipse cx="50" cy="56" rx="27" ry="13" fill="#fff8ec"/><path d="M38 51q4 4 8 0M54 51q4 4 8 0" fill="none" stroke="#3a2a20" stroke-width="2.4" stroke-linecap="round"/>${cheeks(57, 18)}<path d="M47 58q3 3 6 0" fill="none" stroke="#3a2a20" stroke-width="2" stroke-linecap="round"/>`;
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${shape}</svg>`;
}

export function treeArt() {
  const boughs = [
    'M280 340C225 405 165 457 95 501Q76 515 100 528C179 566 382 565 460 528Q483 515 461 500C393 456 334 403 280 340Z',
    'M280 270C236 323 195 372 126 421Q106 437 130 451C202 486 365 485 433 451Q455 437 432 420C367 372 321 319 280 270Z',
    'M280 201C248 245 211 281 161 324Q137 345 166 357C218 380 338 381 394 358Q418 347 397 326C348 281 312 240 280 201Z',
    'M280 135C258 176 224 216 191 249Q173 267 207 279C250 294 314 295 359 278Q385 269 367 248C329 208 300 168 280 135Z',
    'M280 78C271 114 246 146 225 170Q210 188 238 196C263 204 302 205 324 196Q346 189 335 173C310 143 290 107 280 78Z',
  ];
  const garlands = ['M237 177Q280 214 327 188', 'M207 259Q276 308 363 267', 'M166 341Q273 403 395 345', 'M132 439Q276 503 430 438', 'M112 518Q275 575 450 516'];
  const bulbs = [[247,185],[278,197],[310,197],[219,268],[253,283],[290,287],[328,282],[354,273],[179,350],[217,366],[255,375],[295,377],[334,371],[375,358],[148,447],[192,463],[236,473],[280,478],[324,474],[369,462],[414,448],[132,527],[179,540],[230,548],[280,553],[330,549],[383,539],[431,527]];
  return `<svg id="tree-svg" class="tree-art" viewBox="0 0 560 640" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="pine" x1="0" y1="0" x2=".9" y2="1"><stop stop-color="var(--tree-light)"/><stop offset="1" stop-color="var(--tree-dark)"/></linearGradient>
      <linearGradient id="wood" x2="1" y2="0"><stop stop-color="#876347"/><stop offset=".45" stop-color="#bf9870"/><stop offset="1" stop-color="#8e6c4c"/></linearGradient>
      <linearGradient id="pot" x1="0" y1="0" x2=".8" y2="1"><stop stop-color="#d78c73"/><stop offset="1" stop-color="#ae594e"/></linearGradient>
      <radialGradient id="star-glow"><stop stop-color="#ffe5a0" stop-opacity=".8"/><stop offset="1" stop-color="#ffe5a0" stop-opacity="0"/></radialGradient>
      <filter id="soft-shadow" x="-.3" y="-.3" width="1.6" height="1.6"><feDropShadow dx="0" dy="7" stdDeviation="7" flood-color="#143d31" flood-opacity=".18"/></filter>
    </defs>
    <ellipse cx="280" cy="590" rx="228" ry="37" fill="var(--snow-ground)"/>
    <ellipse cx="280" cy="590" rx="151" ry="15" fill="#adc4b4" opacity=".22"/>
    <rect x="261" y="495" width="39" height="93" rx="8" fill="url(#wood)"/>
    <path d="M241 554h78l-9 47q-30 11-60 0Z" fill="url(#pot)"/>
    <path d="M237 550h86v13h-86Z" rx="4" fill="#dd9b83"/>
    ${boughs.map(d => `<path d="${d}" fill="url(#pine)" filter="url(#soft-shadow)"/>`).join('')}
    <g fill="none" stroke="#e2c982" stroke-width="2.4" opacity=".9">${garlands.map(d => `<path d="${d}"/>`).join('')}</g>
    <g class="tree-lights">${bulbs.map(([x,y], i) => `<circle cx="${x}" cy="${y}" r="4" fill="${i % 4 === 0 ? '#f6b2a6' : '#ffe8a6'}" style="--delay:${i % 5}s"/>`).join('')}</g>
    <g class="tree-topper"><circle cx="280" cy="66" r="65" fill="url(#star-glow)"/><path d="m280 23 14 27 29 5-22 21 5 30-26-14-27 14 5-30-21-21 30-5Z" fill="#fbd16c" stroke="#e6b345" stroke-width="2.5" stroke-linejoin="round"/><path d="m280 31-8 26-23 2 21 11Z" fill="#fff0b2"/><circle cx="272" cy="66" r="2.3" fill="#805c28"/><circle cx="288" cy="66" r="2.3" fill="#805c28"/><path d="M276 76q4 4 8 0" stroke="#805c28" stroke-width="2" fill="none" stroke-linecap="round"/></g>
    <g transform="translate(67 535) rotate(-9)"><rect y="9" width="65" height="49" rx="5" fill="#cc6261"/><path d="M28 9h10v49H28" fill="#f7d792"/><rect y="7" width="65" height="10" rx="3" fill="#df8078"/><path d="M33 8C3 6 17-17 33 8c23-25 36 1 0 0" fill="none" stroke="#f7d792" stroke-width="6"/></g>
    <g transform="translate(376 551) rotate(7)"><rect y="9" width="58" height="41" rx="4" fill="#f1c965"/><path d="M23 9h10v41H23" fill="#fff1ba"/><rect y="5" width="58" height="11" rx="3" fill="#f6d77e"/><path d="M28 7C3 3 13-16 28 7c20-23 32 0 0 0" fill="none" stroke="#fff1ba" stroke-width="5"/></g>
    <g fill="#9db5a6" opacity=".65"><ellipse cx="183" cy="610" rx="5" ry="2"/><ellipse cx="195" cy="614" rx="5" ry="2"/><ellipse cx="208" cy="617" rx="5" ry="2"/><ellipse cx="220" cy="619" rx="5" ry="2"/></g>
  </svg>`;
}
