/**
 * Chodząca maskotka pluszowej błękitnej gitary elektrycznej (Asystent AI Buddy).
 * Styl inspirowany pluszowym Stratocasterem: pastelowo-błękitny korpus,
 * kremowy pickguard z uśmiechniętą buzią i dwoma szarymi pokrętłami,
 * szary mostek, karmelowy gryf z przeszyciami progów, kremowo-masłowa główka
 * z 4 czarnymi kluczami po lewej stronie oraz krótkie karmelowe nóżki.
 * Zawiera różne animacje chodzenia i postoju oraz Easter Egg:
 * gitara wyciąga wiśniowo-czerwoną mini-gitarę i gra na niej solówkę!
 */

const HIDDEN_STORAGE_KEY = 'gitara_ai_mascot_hidden_v1';

export const WALK_STYLES = [
  'walk-waddle',
  'walk-hop',
  'walk-strut',
  'walk-moonwalk',
  'walk-tiptoe'
];

export const IDLE_EMOTES = [
  'emote-wave',
  'emote-sit',
  'emote-spin',
  'emote-headbang',
  'emote-stretch',
  'emote-guitar-solo'
];

export const DODGE_MOVES = [
  'dodge-matrix',
  'dodge-pancake',
  'dodge-ninja',
  'dodge-sidestep',
  'dodge-backflip'
];

export const DODGE_BUBBLES = [
  '🕶️ Matrix Limbo! Pudło!',
  '🥞 Naleśnik! Za wysoko!',
  '💨 Puff! Teleport ninja!',
  '⚡ O mało co!',
  '🤸 Salto! Nie złapiesz!'
];

const DODGE_MOVE_BUBBLES = {
  'dodge-matrix': '🕶️ Matrix Limbo! Pudło!',
  'dodge-pancake': '🥞 Naleśnik! Za wysoko!',
  'dodge-ninja': '💨 Puff! Teleport ninja!',
  'dodge-sidestep': '⚡ O mało co!',
  'dodge-backflip': '🤸 Salto! Nie złapiesz!'
};

const DODGE_DURATIONS_MS = {
  'dodge-matrix': 1600,
  'dodge-pancake': 1450,
  'dodge-ninja': 1350,
  'dodge-sidestep': 1250,
  'dodge-backflip': 1400
};

export function shouldDodgeClick(rng = Math.random) {
  return (Number(rng()) || 0) < 0.5;
}

export function pickNextDodgeMove(prevMove = '', rng = Math.random) {
  const pool = DODGE_MOVES.length > 1
    ? DODGE_MOVES.filter(m => m !== prevMove)
    : DODGE_MOVES;
  const r = Math.max(0, Math.min(0.999999, Number(rng()) || 0));
  return pool[Math.floor(r * pool.length)] || DODGE_MOVES[0];
}

export function computeDodgeTargetLeft(currentLeftPx, minL, maxL, rng = Math.random) {
  const cur = Number(currentLeftPx) || 0;
  const lo = Number(minL) || 0;
  const hi = Number(maxL) || lo;
  if (hi <= lo + 4) return cur;
  const mid = (lo + hi) * 0.5;
  const r = Math.max(0, Math.min(0.999999, Number(rng()) || 0));
  const frac = 0.55 + r * 0.4;
  let target;
  if (cur <= mid) {
    target = cur + (hi - cur) * frac;
  } else {
    target = cur - (cur - lo) * frac;
  }
  return Math.max(lo, Math.min(hi, Math.round(target)));
}

export const META_SHRED_BUBBLES = [
  '🎸 Gitara gra na gitarze!',
  '♫ Incepcja gitarowa!',
  '⚡ Solo 200 BPM!',
  '🎸 Meta-riff!',
  '♫ Shredding pluszakiem!'
];

const EMOTE_BUBBLES = {
  'emote-wave': '👋 Hej!',
  'emote-sit': '♪ Odpoczywam...',
  'emote-spin': '✦ Piruet!',
  'emote-headbang': '🤘 Headbang!',
  'emote-stretch': '✦ Rozgrzewka!'
};

export function pickNextWalkStyle(prevStyle = '', rng = Math.random) {
  const pool = WALK_STYLES.length > 1
    ? WALK_STYLES.filter(s => s !== prevStyle)
    : WALK_STYLES;
  const r = Math.max(0, Math.min(0.999999, Number(rng()) || 0));
  return pool[Math.floor(r * pool.length)] || WALK_STYLES[0];
}

export function pickNextIdleEmote(prevEmote = '', stepsSinceMetaShred = 0, rng = Math.random) {
  const r = Math.max(0, Math.min(0.999999, Number(rng()) || 0));
  if (stepsSinceMetaShred >= 3 || r < 0.24) {
    return 'emote-guitar-solo';
  }
  const nonSolo = IDLE_EMOTES.filter(e => e !== 'emote-guitar-solo');
  const pool = nonSolo.length > 1
    ? nonSolo.filter(e => e !== prevEmote)
    : nonSolo;
  const r2 = Math.max(0, Math.min(0.999999, Number(rng()) || 0));
  return pool[Math.floor(r2 * pool.length)] || 'emote-wave';
}

export function buildMascotSvg(stateClass = 'idle') {
  const showNotes = stateClass === 'is-busy' || stateClass === 'is-meta-shred';
  return `
  <svg class="ai-buddy-svg" viewBox="0 0 116 146" width="84" height="106" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <radialGradient id="abPlushBlue" cx="34%" cy="30%" r="74%">
        <stop offset="0%" stop-color="#d4ecfd"/>
        <stop offset="38%" stop-color="#a8d4f7"/>
        <stop offset="76%" stop-color="#82bbe9"/>
        <stop offset="100%" stop-color="#6ba4d7"/>
      </radialGradient>
      <linearGradient id="abPickguardGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fbfaf5"/>
        <stop offset="100%" stop-color="#ebe7dc"/>
      </linearGradient>
      <linearGradient id="abBridgeGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#908e88"/>
        <stop offset="100%" stop-color="#706e69"/>
      </linearGradient>
      <linearGradient id="abNeckGrad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#ad5e26"/>
        <stop offset="52%" stop-color="#964c1c"/>
        <stop offset="100%" stop-color="#823e14"/>
      </linearGradient>
      <linearGradient id="abHeadGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#faebc0"/>
        <stop offset="100%" stop-color="#e8cf87"/>
      </linearGradient>
      <linearGradient id="abLegGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#c2723a"/>
        <stop offset="55%" stop-color="#9a4f20"/>
        <stop offset="100%" stop-color="#7a3b14"/>
      </linearGradient>
      <linearGradient id="abMiniRed" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#ef4444"/>
        <stop offset="100%" stop-color="#b91c1c"/>
      </linearGradient>
    </defs>

    <!-- Cień na podłożu -->
    <ellipse class="ab-shadow" cx="58" cy="138" rx="28" ry="5" fill="rgba(0,0,0,0.28)"/>

    <!-- Nóżki (karmelowo-brązowy plusz) -->
    <g class="ab-legs">
      <g class="ab-leg-left">
        <path d="M51,119 C49,124 47,127 44,130" stroke="#7a3b14" stroke-width="8.5" stroke-linecap="round" fill="none"/>
        <path d="M51,119 C49,124 47,127 44,130" stroke="url(#abLegGrad)" stroke-width="6.5" stroke-linecap="round" fill="none"/>
        <ellipse cx="42.5" cy="131.5" rx="6.2" ry="4.6" transform="rotate(-14 42.5 131.5)" fill="url(#abLegGrad)" stroke="#7a3b14" stroke-width="1"/>
        <ellipse cx="41.5" cy="130" rx="2.6" ry="1.3" transform="rotate(-14 41.5 130)" fill="#d68b54" opacity="0.55"/>
      </g>
      <g class="ab-leg-right">
        <path d="M65,119 C67,124 69,127 72,130" stroke="#7a3b14" stroke-width="8.5" stroke-linecap="round" fill="none"/>
        <path d="M65,119 C67,124 69,127 72,130" stroke="url(#abLegGrad)" stroke-width="6.5" stroke-linecap="round" fill="none"/>
        <ellipse cx="73.5" cy="131.5" rx="6.2" ry="4.6" transform="rotate(14 73.5 131.5)" fill="url(#abLegGrad)" stroke="#7a3b14" stroke-width="1"/>
        <ellipse cx="72.5" cy="130" rx="2.6" ry="1.3" transform="rotate(14 72.5 130)" fill="#d68b54" opacity="0.55"/>
      </g>
    </g>

    <!-- Główna bryła pluszowej gitary -->
    <g class="ab-torso">
      <!-- Boczne rączki-łapki (ukryte w spoczynku, widoczne przy machaniu/emocie) -->
      <g class="ab-arm-left">
        <path d="M27,93 C20,89 16,84 15,79" stroke="#7a3b14" stroke-width="7.5" stroke-linecap="round" fill="none"/>
        <path d="M27,93 C20,89 16,84 15,79" stroke="url(#abLegGrad)" stroke-width="5.6" stroke-linecap="round" fill="none"/>
        <circle cx="14.2" cy="77.8" r="4.1" fill="url(#abLegGrad)" stroke="#7a3b14" stroke-width="0.9"/>
      </g>
      <g class="ab-arm-right">
        <path d="M89,93 C96,89 100,84 101,79" stroke="#7a3b14" stroke-width="7.5" stroke-linecap="round" fill="none"/>
        <path d="M89,93 C96,89 100,84 101,79" stroke="url(#abLegGrad)" stroke-width="5.6" stroke-linecap="round" fill="none"/>
        <circle cx="101.8" cy="77.8" r="4.1" fill="url(#abLegGrad)" stroke="#7a3b14" stroke-width="0.9"/>
      </g>

      <!-- Korpus Stratocaster (pastelowo-błękitny plusz) -->
      <path class="ab-body"
        d="M50,70 C47,60 39,55 32,58 C23,62 21,74 25,84 C27,89 27,93 24,99 C18,110 21,123 33,128 C44,132 72,132 83,127 C95,121 97,108 91,98 C88,93 87,89 89,84 C93,76 89,65 81,64 C74,63 69,66 66,70 Z"
        fill="url(#abPlushBlue)" stroke="#6097c9" stroke-width="1.4" stroke-linejoin="round"/>
      <!-- Miękki pluszowy blik na lewym rogu -->
      <path d="M35,63 C30,65 27,71 28,77" stroke="#eaf6ff" stroke-width="3.4" stroke-linecap="round" opacity="0.62" fill="none"/>
      <path d="M30,103 C26,110 27,118 33,122" stroke="#eaf6ff" stroke-width="2.6" stroke-linecap="round" opacity="0.35" fill="none"/>
      <!-- Miękki pluszowy cień u dołu -->
      <path d="M34,125 C46,130 70,130 82,124" stroke="#4f88bb" stroke-width="2.4" stroke-linecap="round" opacity="0.28" fill="none"/>

      <!-- Kremowo-biały pickguard -->
      <path class="ab-pickguard"
        d="M49,71 L67,71 C69,75 74,77 79,77 C83,77 85,82 84,88 C83,95 85,101 81,106 C76,111 69,109 64,107 C58,105 51,107 47,103 C43,99 44,90 46,83 C47,78 48,74 49,71 Z"
        fill="url(#abPickguardGrad)" stroke="#d4cfc3" stroke-width="1.1" stroke-linejoin="round"/>
      <!-- Dwa szare potencjometry -->
      <circle cx="74" cy="95" r="2.3" fill="#7c7a74" stroke="#5f5d58" stroke-width="0.6"/>
      <circle cx="80" cy="99" r="2.2" fill="#7c7a74" stroke="#5f5d58" stroke-width="0.6"/>

      <!-- Szary pluszowy mostek -->
      <path class="ab-bridge"
        d="M49,112 L67,112 L65,123 L51,123 Z"
        fill="url(#abBridgeGrad)" stroke="#595752" stroke-width="1" stroke-linejoin="round"/>

      <!-- Podgrupa gryf + główka (niezależna animacja headbang) -->
      <g class="ab-head-neck">
        <!-- Główka Fender-style (kremowo-masłowa) -->
        <path class="ab-headstock"
          d="M50,33 C46,32 45,27 46,21 C47,15 49,8 56,7 C63,6 68,9 67,14 C66,18 69,20 71,24 C73,28 69,32 65,33 Z"
          fill="url(#abHeadGrad)" stroke="#c4a962" stroke-width="1.15" stroke-linejoin="round"/>
        <!-- Miękki blik na główce -->
        <path d="M51,13 C52,10 56,9 60,9.5" stroke="#fff9e3" stroke-width="2" stroke-linecap="round" opacity="0.7" fill="none"/>

        <!-- 4 czarne pluszowe klucze po lewej stronie -->
        <g fill="#1d1b19">
          <rect x="44.2" y="12.2" width="4.5" height="1.5" rx="0.6" transform="rotate(-12 46.5 13)"/>
          <circle cx="43.5" cy="13" r="2.1"/>
          <rect x="43.8" y="17.2" width="4.5" height="1.5" rx="0.6" transform="rotate(-12 46 18)"/>
          <circle cx="43.0" cy="18" r="2.1"/>
          <rect x="43.4" y="22.2" width="4.5" height="1.5" rx="0.6" transform="rotate(-12 45.6 23)"/>
          <circle cx="42.6" cy="23" r="2.1"/>
          <rect x="43.2" y="27.2" width="4.5" height="1.5" rx="0.6" transform="rotate(-12 45.4 28)"/>
          <circle cx="42.4" cy="28" r="2.1"/>
        </g>

        <!-- 4 szare kołki na przodzie główki -->
        <g fill="#9b9790" stroke="#75716b" stroke-width="0.55">
          <circle cx="52.6" cy="13.2" r="1.65"/>
          <circle cx="52.2" cy="18.2" r="1.65"/>
          <circle cx="51.9" cy="23.2" r="1.65"/>
          <circle cx="51.6" cy="28.2" r="1.65"/>
        </g>

        <!-- Karmelowo-brązowy gryf z przeszyciami progów -->
        <path class="ab-neck"
          d="M50.5,32 L64.5,32 L66.2,72.5 L49.8,72.5 Z"
          fill="url(#abNeckGrad)" stroke="#69300e" stroke-width="1.15" stroke-linejoin="round"/>
        <!-- 7 przeszyć progów -->
        <g stroke="#e1b588" stroke-width="1.05" stroke-dasharray="3.2 1.4" opacity="0.88">
          <line x1="51.1" y1="38" x2="64.0" y2="38"/>
          <line x1="50.9" y1="43.5" x2="64.4" y2="43.5"/>
          <line x1="50.7" y1="49" x2="64.7" y2="49"/>
          <line x1="50.5" y1="54.5" x2="65.1" y2="54.5"/>
          <line x1="50.3" y1="60" x2="65.5" y2="60"/>
          <line x1="50.1" y1="65.5" x2="65.8" y2="65.5"/>
          <line x1="50.0" y1="70.5" x2="66.0" y2="70.5"/>
        </g>

        <!-- 4 struny (górna sekcja przez gryf i główkę) -->
        <g class="ab-strings" stroke="#38332f" stroke-width="0.75" fill="none" opacity="0.78">
          <line x1="52.6" y1="14.5" x2="52.8" y2="72.5"/>
          <line x1="52.2" y1="19.5" x2="56.2" y2="72.5"/>
          <line x1="51.9" y1="24.5" x2="59.6" y2="72.5"/>
          <line x1="51.6" y1="29.5" x2="63.0" y2="72.5"/>
        </g>
      </g>

      <!-- Dolna sekcja 4 strun przygaszona nad buzią -->
      <g class="ab-strings-body" stroke="#38332f" stroke-width="0.7" fill="none" opacity="0.32">
        <line x1="52.8" y1="72.5" x2="53.6" y2="122.5"/>
        <line x1="56.2" y1="72.5" x2="56.6" y2="122.5"/>
        <line x1="59.6" y1="72.5" x2="59.6" y2="122.5"/>
        <line x1="63.0" y1="72.5" x2="62.6" y2="122.5"/>
      </g>

      <!-- Buzia na pickguardzie -->
      <g class="ab-face">
        <!-- Rumieńce -->
        <ellipse class="ab-blush" cx="48.2" cy="91.8" rx="3.1" ry="1.8" fill="#f59eb3"/>
        <ellipse class="ab-blush" cx="67.8" cy="91.8" rx="3.1" ry="1.8" fill="#f59eb3"/>

        <!-- Normalne oczy-koraliki -->
        <g class="ab-eyes-normal">
          <g class="ab-eye">
            <circle cx="51" cy="88" r="2.15" fill="#1c1917"/>
            <circle cx="51.7" cy="87.2" r="0.6" fill="#ffffff" opacity="0.85"/>
          </g>
          <g class="ab-eye">
            <circle cx="65" cy="88" r="2.15" fill="#1c1917"/>
            <circle cx="65.7" cy="87.2" r="0.6" fill="#ffffff" opacity="0.85"/>
          </g>
        </g>

        <!-- Radosne oczy ^ ^ -->
        <g class="ab-eyes-happy" stroke="#1c1917" stroke-width="1.9" stroke-linecap="round" fill="none">
          <path d="M48.4,89.2 Q51,85.6 53.6,89.2"/>
          <path d="M62.4,89.2 Q65,85.6 67.6,89.2"/>
        </g>

        <!-- Cwaniackie / cool przymrużone oczy -->
        <g class="ab-eyes-cool">
          <rect x="47.4" y="85.8" width="7.2" height="3.9" rx="1.6" fill="#1c1917"/>
          <rect x="61.4" y="85.8" width="7.2" height="3.9" rx="1.6" fill="#1c1917"/>
          <line x1="54.6" y1="87.5" x2="61.4" y2="87.5" stroke="#1c1917" stroke-width="1.5"/>
          <line x1="48.5" y1="86.9" x2="50.7" y2="86.9" stroke="#ffffff" stroke-width="0.9" stroke-linecap="round" opacity="0.65"/>
          <line x1="62.5" y1="86.9" x2="64.7" y2="86.9" stroke="#ffffff" stroke-width="0.9" stroke-linecap="round" opacity="0.65"/>
        </g>

        <!-- Delikatny łukowy uśmiech -->
        <path class="ab-mouth-smile" d="M53.5,93.2 Q58,97.6 62.5,93.2" stroke="#1c1917" stroke-width="1.7" stroke-linecap="round" fill="none"/>

        <!-- Otwarty rockowy uśmiech :D -->
        <g class="ab-mouth-rock">
          <path d="M52.8,92.6 Q58,93.8 63.2,92.6 Q62.8,98.6 58,98.8 Q53.2,98.6 52.8,92.6 Z" fill="#1c1917"/>
          <path d="M55,96.8 Q58,95.4 61,96.8 Q59.8,98.4 58,98.5 Q56.2,98.4 55,96.8 Z" fill="#f472b6"/>
        </g>
      </g>

      <!-- Easter Egg: Wiśniowo-czerwona mini-gitara do solówek -->
      <g class="ab-mini-guitar">
        <g transform="translate(58 103) rotate(-26)">
          <!-- Pasek mini-gitary -->
          <path d="M-19,-3 C-10,-16 14,-18 26,-11" stroke="#3b2f2a" stroke-width="2" fill="none" opacity="0.85"/>
          <!-- Mini-gryf -->
          <rect x="4" y="-3.1" width="27" height="5.2" rx="1.2" fill="#4a2511" stroke="#2c160a" stroke-width="0.6"/>
          <g stroke="#e5c199" stroke-width="0.6" opacity="0.8">
            <line x1="9" y1="-3" x2="9" y2="2"/>
            <line x1="14" y1="-3" x2="14" y2="2"/>
            <line x1="19" y1="-3" x2="19" y2="2"/>
            <line x1="24" y1="-3" x2="24" y2="2"/>
            <line x1="28.5" y1="-3" x2="28.5" y2="2"/>
          </g>
          <!-- Mini-główka z 3 mikro-kluczami -->
          <path d="M30,-3.5 C34,-5 38,-4 39,-1 C40,2 36,4 31,2.6 Z" fill="#f3dca0" stroke="#a6863f" stroke-width="0.6"/>
          <g fill="#1c1917">
            <circle cx="33" cy="-5.2" r="1"/>
            <circle cx="35.5" cy="-5.4" r="1"/>
            <circle cx="38" cy="-4.6" r="1"/>
          </g>
          <!-- Mini-korpus -->
          <path d="M6,-6 C3,-11 -5,-12 -9,-9 C-13,-12 -20,-10 -22,-3 C-24,4 -19,11 -12,11 C-7,11 -4,8 0,9 C5,10 8,6 7,1 C8,-2 7,-4 6,-6 Z"
            fill="url(#abMiniRed)" stroke="#7f1d1d" stroke-width="0.85" stroke-linejoin="round"/>
          <!-- Mini-pickguard -->
          <path d="M2,-5 C-2,-8 -7,-7 -8,-2 C-9,2 -6,5 -1,5 C3,5 5,2 4,-2 Z"
            fill="#faf8f2" stroke="#d4cfc3" stroke-width="0.5"/>
          <!-- Mini-mostek -->
          <rect x="-16" y="-3.2" width="3.8" height="6.4" rx="0.6" fill="#6b7280" stroke="#374151" stroke-width="0.5"/>
          <!-- 3 jasne mini-struny -->
          <g stroke="#f8fafc" stroke-width="0.48" opacity="0.9">
            <line x1="-14.5" y1="-2" x2="31" y2="-1.9"/>
            <line x1="-14.5" y1="0" x2="31" y2="0"/>
            <line x1="-14.5" y1="2" x2="31" y2="1.6"/>
          </g>
          <!-- Lewa łapka zasuwająca po mini-gryfie -->
          <g class="ab-shred-hand-l">
            <ellipse cx="18" cy="2.6" rx="4.4" ry="3.2" fill="url(#abLegGrad)" stroke="#69300e" stroke-width="0.7"/>
          </g>
          <!-- Prawa łapka ze złotą kostką -->
          <g class="ab-shred-hand-r">
            <path d="M-7,1 L-4.5,-2.5 L-1.8,0.8 Z" fill="#facc15" stroke="#ca8a04" stroke-width="0.5"/>
            <ellipse cx="-8.5" cy="1.6" rx="4.3" ry="3.2" fill="url(#abLegGrad)" stroke="#69300e" stroke-width="0.7"/>
          </g>
        </g>
      </g>
    </g>

    <!-- Unoszące się nutki i iskierka -->
    <g class="ab-notes" opacity="${showNotes ? '1' : '0'}">
      <text class="ab-note-1" x="88" y="34" font-size="14" font-weight="800" fill="#f39237">♪</text>
      <text class="ab-note-2" x="12" y="42" font-size="13" font-weight="800" fill="#4ade80">♫</text>
      <text class="ab-note-3" x="82" y="18" font-size="12" font-weight="800" fill="#facc15">⚡</text>
    </g>

    <!-- Efekty specjalne do uników (domyślnie ukryte) -->
    <g class="ab-dodge-fx" pointer-events="none">
      <!-- Matrix Bullet-Time: zielone fale i kursor przelatujący nad wygiętym pluszakiem -->
      <g class="ab-fx-matrix">
        <line x1="-18" y1="52" x2="20" y2="52" stroke="#4ade80" stroke-width="2.4" stroke-linecap="round" opacity="0.65"/>
        <ellipse cx="14" cy="52" rx="3.2" ry="9" fill="none" stroke="#86efac" stroke-width="1.3" opacity="0.8"/>
        <ellipse cx="4" cy="52" rx="4.2" ry="12.5" fill="none" stroke="#4ade80" stroke-width="1.1" opacity="0.52"/>
        <ellipse cx="-8" cy="52" rx="5.2" ry="15.5" fill="none" stroke="#22c55e" stroke-width="0.9" opacity="0.3"/>
        <path d="M22,47.5 L34,52 L22,56.5 L24.8,52 Z" fill="#bbf7d0" stroke="#16a34a" stroke-width="0.9" stroke-linejoin="round"/>
      </g>

      <!-- Chmurka dymu ninja (puff!) -->
      <g class="ab-fx-poof">
        <circle cx="44" cy="96" r="14" fill="#e2e8f0" stroke="#cbd5e1" stroke-width="1.2"/>
        <circle cx="62" cy="86" r="17" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="1.2"/>
        <circle cx="74" cy="100" r="13" fill="#e2e8f0" stroke="#cbd5e1" stroke-width="1.2"/>
        <circle cx="56" cy="108" r="15" fill="#cbd5e1" opacity="0.88"/>
        <text x="27" y="79" font-size="13" font-weight="800" fill="#facc15">✦</text>
        <text x="82" y="83" font-size="11" font-weight="800" fill="#38bdf8">✦</text>
      </g>

      <!-- Linie prędkości / wiatru (ślizg i naleśnik) -->
      <g class="ab-fx-whoosh" stroke-linecap="round" fill="none">
        <line x1="6" y1="68" x2="40" y2="68" stroke="#bae6fd" stroke-width="2.6" opacity="0.85"/>
        <line x1="-2" y1="84" x2="32" y2="84" stroke="#facc15" stroke-width="2.1" opacity="0.78"/>
        <line x1="12" y1="100" x2="44" y2="100" stroke="#bae6fd" stroke-width="2.2" opacity="0.7"/>
      </g>

      <!-- Złote gwiazdki przy salcie i lądowaniu -->
      <g class="ab-fx-stars">
        <text class="ab-fx-star-1" x="18" y="48" font-size="14" font-weight="800" fill="#facc15">✦</text>
        <text class="ab-fx-star-2" x="86" y="44" font-size="13" font-weight="800" fill="#fb923c">✦</text>
      </g>
    </g>
  </svg>`;
}

function injectStylesOnce() {
  if (typeof document === 'undefined' || document.getElementById('aiMascotBuddyStyles')) return;
  const st = document.createElement('style');
  st.id = 'aiMascotBuddyStyles';
  st.textContent = `
  .ai-buddy-rail {
    position: relative;
    margin-top: auto;
    width: 100%;
    height: 122px;
    flex-shrink: 0;
    padding-bottom: 22px;
    box-sizing: border-box;
    overflow: visible;
  }
  .ai-buddy-rail.is-minimized {
    height: auto;
    padding-bottom: 26px;
    display: flex;
    justify-content: flex-end;
    align-items: flex-end;
  }
  .ai-buddy-wrap {
    position: absolute;
    bottom: 22px;
    left: 10px;
    z-index: 5;
    display: flex;
    flex-direction: column;
    align-items: center;
    cursor: pointer;
    transition: left 1.8s ease-in-out, transform 0.2s ease, opacity 0.2s ease;
    user-select: none;
    -webkit-user-select: none;
    touch-action: manipulation;
  }
  .ai-buddy-wrap:hover {
    transform: translateY(-3px) scale(1.04);
  }
  .ai-buddy-bubble {
    background: var(--bg-card, #211c18);
    color: var(--text, #f5f2eb);
    border: 1px solid var(--accent, #f39237);
    box-shadow: 0 6px 20px rgba(0,0,0,0.45);
    border-radius: 10px;
    padding: 3px 7px;
    font-size: 10.5px;
    font-weight: 700;
    white-space: nowrap;
    margin-bottom: -4px;
    opacity: 0;
    transform: translateY(4px);
    transition: opacity 0.18s ease, transform 0.18s ease;
    pointer-events: none;
  }
  .ai-buddy-wrap.edge-left .ai-buddy-bubble {
    align-self: flex-start;
  }
  .ai-buddy-wrap.edge-right .ai-buddy-bubble {
    align-self: flex-end;
  }
  .ai-buddy-wrap:hover .ai-buddy-bubble,
  .ai-buddy-wrap.is-busy .ai-buddy-bubble,
  .ai-buddy-wrap.is-meta-shred .ai-buddy-bubble,
  .ai-buddy-wrap.is-dodging .ai-buddy-bubble,
  .ai-buddy-wrap.has-emote-bubble .ai-buddy-bubble {
    opacity: 1;
    transform: translateY(0);
  }
  .ai-buddy-wrap.is-dodging {
    transition: left 0.85s cubic-bezier(0.22, 1.12, 0.36, 1), transform 0.16s ease, opacity 0.2s ease;
  }
  .ai-buddy-wrap.dodge-ninja {
    transition: left 0.01s linear, transform 0.16s ease, opacity 0.2s ease;
  }
  .ai-buddy-hide-btn {
    position: absolute;
    top: 22px;
    right: -4px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 1px solid var(--border, #332b24);
    background: var(--bg-panel, #181411);
    color: var(--text-muted, #9ca3af);
    font-size: 12px;
    line-height: 14px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    cursor: pointer;
    opacity: 0;
    transition: opacity 0.15s ease, color 0.15s ease, border-color 0.15s ease;
  }
  .ai-buddy-wrap:hover .ai-buddy-hide-btn {
    opacity: 0.92;
  }
  .ai-buddy-hide-btn:hover {
    color: #fff;
    border-color: var(--accent, #f39237);
  }
  .ai-buddy-mini-pill {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 10px;
    border-radius: 999px;
    border: 1px solid var(--accent, #f39237);
    background: var(--bg-card, #211c18);
    color: var(--accent, #f39237);
    font-size: 11px;
    font-weight: 800;
    cursor: pointer;
    box-shadow: 0 4px 16px rgba(0,0,0,0.45);
  }
  .ai-buddy-svg {
    display: block;
    overflow: visible;
  }

  /* Domyślna widoczność warstw twarzy, rączek i mini-gitary */
  .ab-torso {
    transform-origin: 58px 119px;
    animation: abIdleBob 2.7s ease-in-out infinite;
  }
  .ab-head-neck {
    transform-origin: 58px 72px;
  }
  .ab-shadow {
    transform-origin: 58px 138px;
    transition: transform 0.2s ease, opacity 0.2s ease;
  }
  .ab-leg-left {
    transform-origin: 50px 119px;
  }
  .ab-leg-right {
    transform-origin: 66px 119px;
  }
  .ab-arm-left {
    transform-origin: 27px 93px;
    opacity: 0;
    transition: opacity 0.2s ease;
  }
  .ab-arm-right {
    transform-origin: 89px 93px;
    opacity: 0;
    transition: opacity 0.2s ease;
  }
  .ab-eye {
    transform-box: fill-box;
    transform-origin: center;
    animation: abBlink 5.2s infinite;
  }
  .ab-eyes-happy,
  .ab-eyes-cool,
  .ab-mouth-rock {
    opacity: 0;
    transition: opacity 0.16s ease;
  }
  .ab-eyes-normal,
  .ab-mouth-smile {
    opacity: 1;
    transition: opacity 0.16s ease;
  }
  .ab-blush {
    opacity: 0.35;
    transition: opacity 0.18s ease;
  }
  .ab-mini-guitar {
    opacity: 0;
    transform-box: fill-box;
    transform-origin: center;
    transform: scale(0.72) translateY(8px);
    transition: opacity 0.22s ease, transform 0.26s cubic-bezier(0.22, 1.35, 0.36, 1);
    pointer-events: none;
  }
  .ab-notes {
    transition: opacity 0.2s ease;
    pointer-events: none;
  }

  /* ── Style chodzenia ─────────────────────────────────────────────── */
  .ai-buddy-wrap.walk-waddle .ab-torso {
    animation: abWalkWaddle 0.44s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.walk-waddle .ab-leg-left {
    animation: abLegSwingA 0.44s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.walk-waddle .ab-leg-right {
    animation: abLegSwingB 0.44s ease-in-out infinite alternate;
  }

  .ai-buddy-wrap.walk-hop .ab-torso {
    animation: abWalkHop 0.56s ease-in-out infinite;
  }
  .ai-buddy-wrap.walk-hop .ab-shadow {
    animation: abShadowHop 0.56s ease-in-out infinite;
  }
  .ai-buddy-wrap.walk-hop .ab-leg-left,
  .ai-buddy-wrap.walk-hop .ab-leg-right {
    animation: abLegTuck 0.56s ease-in-out infinite;
  }
  .ai-buddy-wrap.walk-hop .ab-arm-left,
  .ai-buddy-wrap.walk-hop .ab-arm-right {
    opacity: 1;
  }
  .ai-buddy-wrap.walk-hop .ab-eyes-normal { opacity: 0; }
  .ai-buddy-wrap.walk-hop .ab-eyes-happy { opacity: 1; }
  .ai-buddy-wrap.walk-hop .ab-blush { opacity: 0.72; }

  .ai-buddy-wrap.walk-strut .ab-torso {
    animation: abWalkStrut 0.42s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.walk-strut .ab-head-neck {
    animation: abHeadNod 0.42s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.walk-strut .ab-leg-left {
    animation: abLegSwingA 0.42s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.walk-strut .ab-leg-right {
    animation: abLegSwingB 0.42s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.walk-strut .ab-arm-left,
  .ai-buddy-wrap.walk-strut .ab-arm-right {
    opacity: 1;
  }
  .ai-buddy-wrap.walk-strut .ab-arm-left { animation: abArmRockL 0.42s ease-in-out infinite alternate; }
  .ai-buddy-wrap.walk-strut .ab-arm-right { animation: abArmRockR 0.42s ease-in-out infinite alternate; }
  .ai-buddy-wrap.walk-strut .ab-eyes-normal { opacity: 0; }
  .ai-buddy-wrap.walk-strut .ab-eyes-cool { opacity: 1; }

  .ai-buddy-wrap.walk-moonwalk.dir-right .ab-torso {
    animation: abMoonwalkRight 0.46s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.walk-moonwalk.dir-left .ab-torso {
    animation: abMoonwalkLeft 0.46s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.walk-moonwalk .ab-leg-left {
    animation: abMoonSlideA 0.34s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.walk-moonwalk .ab-leg-right {
    animation: abMoonSlideB 0.34s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.walk-moonwalk .ab-eyes-normal { opacity: 0; }
  .ai-buddy-wrap.walk-moonwalk .ab-eyes-cool { opacity: 1; }

  .ai-buddy-wrap.walk-tiptoe .ab-torso {
    animation: abTiptoe 0.28s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.walk-tiptoe .ab-leg-left {
    animation: abLegTiptoeA 0.28s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.walk-tiptoe .ab-leg-right {
    animation: abLegTiptoeB 0.28s ease-in-out infinite alternate;
  }

  /* ── Animacje postojowe ──────────────────────────────────────────── */
  .ai-buddy-wrap.emote-wave .ab-arm-right {
    opacity: 1;
    animation: abWaveHand 0.36s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.emote-wave .ab-blush { opacity: 0.65; }

  .ai-buddy-wrap.emote-sit .ab-torso {
    animation: abSitBounce 1.8s ease-in-out infinite;
  }
  .ai-buddy-wrap.emote-sit .ab-shadow {
    transform: scaleX(1.12);
    opacity: 0.9;
  }
  .ai-buddy-wrap.emote-sit .ab-leg-left {
    animation: abLegDangleA 0.9s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.emote-sit .ab-leg-right {
    animation: abLegDangleB 0.9s ease-in-out infinite alternate;
  }

  .ai-buddy-wrap.emote-spin .ab-torso {
    animation: abSpinJump 1.4s cubic-bezier(0.22, 0.85, 0.35, 1) infinite;
  }
  .ai-buddy-wrap.emote-spin .ab-arm-left,
  .ai-buddy-wrap.emote-spin .ab-arm-right {
    opacity: 1;
  }
  .ai-buddy-wrap.emote-spin .ab-eyes-normal { opacity: 0; }
  .ai-buddy-wrap.emote-spin .ab-eyes-happy { opacity: 1; }
  .ai-buddy-wrap.emote-spin .ab-blush { opacity: 0.8; }

  .ai-buddy-wrap.emote-headbang .ab-head-neck {
    animation: abHeadbang 0.34s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.emote-headbang .ab-torso {
    animation: abHeadbangBody 0.34s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.emote-headbang .ab-arm-left,
  .ai-buddy-wrap.emote-headbang .ab-arm-right {
    opacity: 1;
  }
  .ai-buddy-wrap.emote-headbang .ab-mouth-smile { opacity: 0; }
  .ai-buddy-wrap.emote-headbang .ab-mouth-rock { opacity: 1; }
  .ai-buddy-wrap.emote-headbang .ab-notes { opacity: 1; }
  .ai-buddy-wrap.emote-headbang .ab-note-1 { animation: abFloatNote 1.05s ease-in-out infinite; }
  .ai-buddy-wrap.emote-headbang .ab-note-2 { animation: abFloatNote 1.05s ease-in-out 0.35s infinite; }

  .ai-buddy-wrap.emote-stretch .ab-torso {
    animation: abStretch 1.1s ease-in-out infinite;
  }
  .ai-buddy-wrap.emote-stretch .ab-arm-left,
  .ai-buddy-wrap.emote-stretch .ab-arm-right {
    opacity: 1;
  }
  .ai-buddy-wrap.emote-stretch .ab-eyes-normal { opacity: 0; }
  .ai-buddy-wrap.emote-stretch .ab-eyes-happy { opacity: 1; }

  /* ── Easter Egg: Gitara gra na gitarze! + tryb AI myśli ─────────── */
  .ai-buddy-wrap.is-meta-shred .ab-mini-guitar,
  .ai-buddy-wrap.is-busy .ab-mini-guitar {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
  .ai-buddy-wrap.is-meta-shred .ab-torso,
  .ai-buddy-wrap.is-busy .ab-torso {
    animation: abShredGroove 0.36s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.is-meta-shred .ab-head-neck,
  .ai-buddy-wrap.is-busy .ab-head-neck {
    animation: abHeadNod 0.36s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.is-meta-shred .ab-shred-hand-l,
  .ai-buddy-wrap.is-busy .ab-shred-hand-l {
    animation: abFretSlide 0.56s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.is-meta-shred .ab-shred-hand-r,
  .ai-buddy-wrap.is-busy .ab-shred-hand-r {
    animation: abPickStrum 0.14s ease-in-out infinite alternate;
  }
  .ai-buddy-wrap.is-meta-shred .ab-eyes-normal,
  .ai-buddy-wrap.is-busy .ab-eyes-normal { opacity: 0; }
  .ai-buddy-wrap.is-meta-shred .ab-eyes-happy,
  .ai-buddy-wrap.is-busy .ab-eyes-happy { opacity: 1; }
  .ai-buddy-wrap.is-meta-shred .ab-mouth-smile,
  .ai-buddy-wrap.is-busy .ab-mouth-smile { opacity: 0; }
  .ai-buddy-wrap.is-meta-shred .ab-mouth-rock,
  .ai-buddy-wrap.is-busy .ab-mouth-rock { opacity: 1; }
  .ai-buddy-wrap.is-meta-shred .ab-blush,
  .ai-buddy-wrap.is-busy .ab-blush { opacity: 0.85; }
  .ai-buddy-wrap.is-meta-shred .ab-notes,
  .ai-buddy-wrap.is-busy .ab-notes { opacity: 1; }
  .ai-buddy-wrap.is-meta-shred .ab-note-1,
  .ai-buddy-wrap.is-busy .ab-note-1 {
    animation: abFloatNote 0.95s ease-in-out infinite;
  }
  .ai-buddy-wrap.is-meta-shred .ab-note-2,
  .ai-buddy-wrap.is-busy .ab-note-2 {
    animation: abFloatNote 0.95s ease-in-out 0.32s infinite;
  }
  .ai-buddy-wrap.is-meta-shred .ab-note-3,
  .ai-buddy-wrap.is-busy .ab-note-3 {
    animation: abFloatNote 0.95s ease-in-out 0.62s infinite;
  }

  /* ── Uniki z efektami FX (wolniejsze i wyraźnie różne, 50% szans) ── */
  .ab-fx-matrix,
  .ab-fx-poof,
  .ab-fx-whoosh,
  .ab-fx-stars {
    opacity: 0;
    pointer-events: none;
  }

  /* 1. Matrix Bullet-Time Limbo */
  .ai-buddy-wrap.dodge-matrix .ab-torso {
    transform-origin: 58px 124px;
  }
  .ai-buddy-wrap.dodge-matrix.dir-right .ab-torso {
    animation: abDodgeMatrixLimboRight 1.5s cubic-bezier(0.22, 0.85, 0.32, 1) forwards;
  }
  .ai-buddy-wrap.dodge-matrix.dir-left .ab-torso {
    animation: abDodgeMatrixLimboLeft 1.5s cubic-bezier(0.22, 0.85, 0.32, 1) forwards;
  }
  .ai-buddy-wrap.dodge-matrix .ab-fx-matrix {
    animation: abFxMatrixPassRight 1.5s linear forwards;
  }
  .ai-buddy-wrap.dodge-matrix.dir-left .ab-fx-matrix {
    animation: abFxMatrixPassLeft 1.5s linear forwards;
  }
  .ai-buddy-wrap.dodge-matrix .ab-eyes-normal { opacity: 0; }
  .ai-buddy-wrap.dodge-matrix .ab-eyes-cool { opacity: 1; }
  .ai-buddy-wrap.dodge-matrix .ab-arm-left,
  .ai-buddy-wrap.dodge-matrix .ab-arm-right { opacity: 1; }

  /* 2. Naleśnik (Limbo Squish do ziemi!) */
  .ai-buddy-wrap.dodge-pancake .ab-torso {
    transform-origin: 58px 132px;
    animation: abDodgePancake 1.38s cubic-bezier(0.2, 0.85, 0.32, 1) forwards;
  }
  .ai-buddy-wrap.dodge-pancake .ab-legs {
    transform-origin: 58px 132px;
    animation: abDodgePancakeLegs 1.38s ease-in-out forwards;
  }
  .ai-buddy-wrap.dodge-pancake .ab-shadow {
    animation: abDodgePancakeShadow 1.38s ease-in-out forwards;
  }
  .ai-buddy-wrap.dodge-pancake.dir-right .ab-fx-whoosh {
    animation: abFxWhooshRight 1.38s ease-out forwards;
  }
  .ai-buddy-wrap.dodge-pancake.dir-left .ab-fx-whoosh {
    animation: abFxWhooshLeft 1.38s ease-out forwards;
  }
  .ai-buddy-wrap.dodge-pancake .ab-eyes-normal { opacity: 0; }
  .ai-buddy-wrap.dodge-pancake .ab-eyes-happy { opacity: 1; }
  .ai-buddy-wrap.dodge-pancake .ab-mouth-smile { opacity: 0; }
  .ai-buddy-wrap.dodge-pancake .ab-mouth-rock { opacity: 1; }

  /* 3. Teleport Ninja z chmurką dymu */
  .ai-buddy-wrap.dodge-ninja .ab-torso,
  .ai-buddy-wrap.dodge-ninja .ab-legs {
    transform-origin: 58px 98px;
    animation: abDodgeNinjaBody 1.28s ease-in-out forwards;
  }
  .ai-buddy-wrap.dodge-ninja .ab-fx-poof {
    transform-origin: 58px 96px;
    animation: abFxPoof 1.28s ease-out forwards;
  }
  .ai-buddy-wrap.dodge-ninja .ab-eyes-normal { opacity: 0; }
  .ai-buddy-wrap.dodge-ninja .ab-eyes-cool { opacity: 1; }

  /* 4. Ślizg w bok (Struś Pędziwiatr, bez obrotu) */
  .ai-buddy-wrap.dodge-sidestep .ab-torso {
    transform-origin: 58px 119px;
  }
  .ai-buddy-wrap.dodge-sidestep.dir-right .ab-torso {
    animation: abDodgeSidestepRight 1.15s cubic-bezier(0.22, 0.88, 0.32, 1) forwards;
  }
  .ai-buddy-wrap.dodge-sidestep.dir-left .ab-torso {
    animation: abDodgeSidestepLeft 1.15s cubic-bezier(0.22, 0.88, 0.32, 1) forwards;
  }
  .ai-buddy-wrap.dodge-sidestep .ab-arm-left,
  .ai-buddy-wrap.dodge-sidestep .ab-arm-right { opacity: 1; }
  .ai-buddy-wrap.dodge-sidestep.dir-right .ab-fx-whoosh {
    animation: abFxWhooshRight 1.15s ease-out forwards;
  }
  .ai-buddy-wrap.dodge-sidestep.dir-left .ab-fx-whoosh {
    animation: abFxWhooshLeft 1.15s ease-out forwards;
  }
  .ai-buddy-wrap.dodge-sidestep .ab-eyes-normal { opacity: 0; }
  .ai-buddy-wrap.dodge-sidestep .ab-eyes-happy { opacity: 1; }
  .ai-buddy-wrap.dodge-sidestep .ab-mouth-smile { opacity: 0; }
  .ai-buddy-wrap.dodge-sidestep .ab-mouth-rock { opacity: 1; }

  /* 5. Majestatyczne wolniejsze salto w tył */
  .ai-buddy-wrap.dodge-backflip .ab-torso {
    transform-origin: 58px 94px;
  }
  .ai-buddy-wrap.dodge-backflip.dir-right .ab-torso {
    animation: abDodgeBackflipRight 1.32s cubic-bezier(0.22, 0.88, 0.32, 1) forwards;
  }
  .ai-buddy-wrap.dodge-backflip.dir-left .ab-torso {
    animation: abDodgeBackflipLeft 1.32s cubic-bezier(0.22, 0.88, 0.32, 1) forwards;
  }
  .ai-buddy-wrap.dodge-backflip .ab-shadow {
    animation: abDodgeShadow 1.32s ease-in-out forwards;
  }
  .ai-buddy-wrap.dodge-backflip .ab-arm-left,
  .ai-buddy-wrap.dodge-backflip .ab-arm-right { opacity: 1; }
  .ai-buddy-wrap.dodge-backflip .ab-leg-left,
  .ai-buddy-wrap.dodge-backflip .ab-leg-right {
    animation: abDodgeLegsTuck 1.32s ease-in-out forwards;
  }
  .ai-buddy-wrap.dodge-backflip .ab-fx-stars {
    animation: abFxStars 1.32s ease-out forwards;
  }
  .ai-buddy-wrap.dodge-backflip .ab-eyes-normal { opacity: 0; }
  .ai-buddy-wrap.dodge-backflip .ab-eyes-happy { opacity: 1; }
  .ai-buddy-wrap.dodge-backflip .ab-mouth-smile { opacity: 0; }
  .ai-buddy-wrap.dodge-backflip .ab-mouth-rock { opacity: 1; }
  .ai-buddy-wrap.is-dodging .ab-blush { opacity: 0.85; }

  /* ── Keyframes ───────────────────────────────────────────────────── */
  @keyframes abIdleBob {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-2.5px); }
  }
  @keyframes abBlink {
    0%, 92%, 100% { transform: scaleY(1); }
    95% { transform: scaleY(0.12); }
  }
  @keyframes abFloatNote {
    0% { transform: translateY(4px) scale(0.85); opacity: 0.15; }
    50% { transform: translateY(-7px) scale(1.08); opacity: 1; }
    100% { transform: translateY(-16px) scale(0.92); opacity: 0.08; }
  }
  @keyframes abWalkWaddle {
    0% { transform: translateY(0) rotate(-6deg); }
    100% { transform: translateY(-3px) rotate(6deg); }
  }
  @keyframes abWalkHop {
    0%, 100% { transform: translateY(0) scale(1.05, 0.95); }
    45% { transform: translateY(-12px) scale(0.96, 1.06); }
    72% { transform: translateY(-4px) scale(1.01, 0.99); }
  }
  @keyframes abShadowHop {
    0%, 100% { transform: scaleX(1.08); opacity: 0.9; }
    45% { transform: scaleX(0.68); opacity: 0.45; }
  }
  @keyframes abLegTuck {
    0%, 100% { transform: rotate(0deg); }
    45% { transform: translateY(-3px) rotate(12deg); }
  }
  @keyframes abWalkStrut {
    0% { transform: translateY(0) rotate(-4deg) scaleX(1.01); }
    100% { transform: translateY(-4px) rotate(5deg) scaleX(0.99); }
  }
  @keyframes abArmRockL {
    0% { transform: rotate(-18deg); }
    100% { transform: rotate(16deg); }
  }
  @keyframes abArmRockR {
    0% { transform: rotate(18deg); }
    100% { transform: rotate(-16deg); }
  }
  @keyframes abMoonwalkRight {
    0% { transform: scaleX(-1) translateY(0) rotate(5deg); }
    100% { transform: scaleX(-1) translateY(-1.5px) rotate(-2deg); }
  }
  @keyframes abMoonwalkLeft {
    0% { transform: translateY(0) rotate(-5deg); }
    100% { transform: translateY(-1.5px) rotate(2deg); }
  }
  @keyframes abMoonSlideA {
    0% { transform: translateX(-3px) rotate(10deg); }
    100% { transform: translateX(3px) rotate(-14deg); }
  }
  @keyframes abMoonSlideB {
    0% { transform: translateX(3px) rotate(-14deg); }
    100% { transform: translateX(-3px) rotate(10deg); }
  }
  @keyframes abTiptoe {
    0% { transform: translateY(-2px) rotate(2.5deg); }
    100% { transform: translateY(-5px) rotate(-1.5deg); }
  }
  @keyframes abLegTiptoeA {
    0% { transform: rotate(-10deg) translateY(-1px); }
    100% { transform: rotate(10deg) translateY(1px); }
  }
  @keyframes abLegTiptoeB {
    0% { transform: rotate(10deg) translateY(1px); }
    100% { transform: rotate(-10deg) translateY(-1px); }
  }
  @keyframes abLegSwingA {
    0% { transform: rotate(-22deg); }
    100% { transform: rotate(18deg); }
  }
  @keyframes abLegSwingB {
    0% { transform: rotate(18deg); }
    100% { transform: rotate(-22deg); }
  }
  @keyframes abWaveHand {
    0% { transform: rotate(-24deg); }
    100% { transform: rotate(14deg); }
  }
  @keyframes abSitBounce {
    0%, 100% { transform: translateY(5px); }
    50% { transform: translateY(3.5px); }
  }
  @keyframes abLegDangleA {
    0% { transform: translateY(2px) rotate(16deg); }
    100% { transform: translateY(2px) rotate(28deg); }
  }
  @keyframes abLegDangleB {
    0% { transform: translateY(2px) rotate(-28deg); }
    100% { transform: translateY(2px) rotate(-16deg); }
  }
  @keyframes abSpinJump {
    0% { transform: translateY(0) scaleX(1); }
    25% { transform: translateY(-9px) scaleX(0.18); }
    50% { transform: translateY(-12px) scaleX(-1); }
    75% { transform: translateY(-7px) scaleX(-0.18); }
    100% { transform: translateY(0) scaleX(1); }
  }
  @keyframes abHeadNod {
    0% { transform: rotate(-4deg); }
    100% { transform: rotate(4deg); }
  }
  @keyframes abHeadbang {
    0% { transform: rotate(-9deg) translateY(0); }
    100% { transform: rotate(10deg) translateY(2.5px); }
  }
  @keyframes abHeadbangBody {
    0% { transform: translateY(0) rotate(-3deg); }
    100% { transform: translateY(3px) rotate(3deg); }
  }
  @keyframes abStretch {
    0%, 100% { transform: translateY(0) scale(1, 1); }
    35% { transform: translateY(2px) scale(1.08, 0.91); }
    70% { transform: translateY(-8px) scale(0.94, 1.09); }
  }
  @keyframes abShredGroove {
    0% { transform: translateY(0) rotate(-5deg); }
    100% { transform: translateY(-5px) rotate(5deg); }
  }
  @keyframes abFretSlide {
    0% { transform: translateX(-6px); }
    100% { transform: translateX(7px); }
  }
  @keyframes abPickStrum {
    0% { transform: translateY(-3.2px) rotate(-10deg); }
    100% { transform: translateY(3.4px) rotate(10deg); }
  }
  @keyframes abDodgeShadow {
    0%, 100% { transform: scaleX(1.05); opacity: 0.9; }
    35%, 55% { transform: scaleX(0.45); opacity: 0.25; }
    85% { transform: scaleX(1.18); opacity: 0.85; }
  }
  @keyframes abDodgeLegsTuck {
    0%, 100% { transform: translateY(0) rotate(0deg); }
    30%, 60% { transform: translateY(-9px) rotate(16deg); }
  }
  @keyframes abDodgeMatrixLimboRight {
    0% { transform: rotate(0deg) translateY(0); }
    24% { transform: rotate(62deg) translateY(7px); }
    40% { transform: rotate(66deg) translateY(9px); }
    56% { transform: rotate(63deg) translateY(8px); }
    72% { transform: rotate(65deg) translateY(9px); }
    100% { transform: rotate(0deg) translateY(0); }
  }
  @keyframes abDodgeMatrixLimboLeft {
    0% { transform: rotate(0deg) translateY(0); }
    24% { transform: rotate(-62deg) translateY(7px); }
    40% { transform: rotate(-66deg) translateY(9px); }
    56% { transform: rotate(-63deg) translateY(8px); }
    72% { transform: rotate(-65deg) translateY(9px); }
    100% { transform: rotate(0deg) translateY(0); }
  }
  @keyframes abFxMatrixPassRight {
    0% { opacity: 0; transform: translateX(-36px); }
    18% { opacity: 1; transform: translateX(-6px); }
    72% { opacity: 1; transform: translateX(92px); }
    100% { opacity: 0; transform: translateX(126px); }
  }
  @keyframes abFxMatrixPassLeft {
    0% { opacity: 0; transform: translateX(152px) scaleX(-1); }
    18% { opacity: 1; transform: translateX(122px) scaleX(-1); }
    72% { opacity: 1; transform: translateX(24px) scaleX(-1); }
    100% { opacity: 0; transform: translateX(-10px) scaleX(-1); }
  }
  @keyframes abDodgePancake {
    0% { transform: translateY(0) scale(1, 1); }
    20% { transform: translateY(22px) scale(1.42, 0.25); }
    62% { transform: translateY(22px) scale(1.44, 0.23); }
    80% { transform: translateY(-12px) scale(0.9, 1.14); }
    100% { transform: translateY(0) scale(1, 1); }
  }
  @keyframes abDodgePancakeLegs {
    0%, 100% { transform: scale(1, 1); }
    20%, 62% { transform: scale(1.32, 0.55); }
  }
  @keyframes abDodgePancakeShadow {
    0%, 100% { transform: scaleX(1); opacity: 0.9; }
    20%, 62% { transform: scaleX(1.45); opacity: 1; }
    80% { transform: scaleX(0.72); opacity: 0.45; }
  }
  @keyframes abDodgeNinjaBody {
    0% { opacity: 1; transform: scale(1); }
    20% { opacity: 0; transform: scale(0.35); }
    48% { opacity: 0; transform: scale(0.35); }
    70% { opacity: 1; transform: scale(1.14); }
    100% { opacity: 1; transform: scale(1); }
  }
  @keyframes abFxPoof {
    0% { opacity: 0; transform: scale(0.25); }
    22% { opacity: 0.98; transform: scale(1.18); }
    52% { opacity: 0.85; transform: scale(1.35); }
    78% { opacity: 0.35; transform: scale(1.52); }
    100% { opacity: 0; transform: scale(1.65); }
  }
  @keyframes abDodgeSidestepRight {
    0% { transform: translateY(0) rotate(0deg) skewX(0deg); }
    22% { transform: translateY(-5px) rotate(-14deg) skewX(10deg); }
    70% { transform: translateY(-3px) rotate(-11deg) skewX(8deg); }
    86% { transform: translateY(0) rotate(6deg) skewX(-4deg); }
    100% { transform: translateY(0) rotate(0deg) skewX(0deg); }
  }
  @keyframes abDodgeSidestepLeft {
    0% { transform: translateY(0) rotate(0deg) skewX(0deg); }
    22% { transform: translateY(-5px) rotate(14deg) skewX(-10deg); }
    70% { transform: translateY(-3px) rotate(11deg) skewX(-8deg); }
    86% { transform: translateY(0) rotate(-6deg) skewX(4deg); }
    100% { transform: translateY(0) rotate(0deg) skewX(0deg); }
  }
  @keyframes abFxWhooshRight {
    0% { opacity: 0; transform: translateX(-22px); }
    25% { opacity: 0.95; transform: translateX(0); }
    70% { opacity: 0.85; transform: translateX(18px); }
    100% { opacity: 0; transform: translateX(34px); }
  }
  @keyframes abFxWhooshLeft {
    0% { opacity: 0; transform: translateX(138px) scaleX(-1); }
    25% { opacity: 0.95; transform: translateX(116px) scaleX(-1); }
    70% { opacity: 0.85; transform: translateX(98px) scaleX(-1); }
    100% { opacity: 0; transform: translateX(82px) scaleX(-1); }
  }
  @keyframes abFxStars {
    0% { opacity: 0; transform: scale(0.4) translateY(8px); }
    30% { opacity: 1; transform: scale(1.15) translateY(-6px); }
    75% { opacity: 0.9; transform: scale(1) translateY(-14px); }
    100% { opacity: 0; transform: scale(0.8) translateY(-20px); }
  }
  @keyframes abDodgeBackflipRight {
    0% { transform: translateY(0) rotate(0deg) scale(1, 1); }
    18% { transform: translateY(5px) rotate(-12deg) scale(1.12, 0.86); }
    52% { transform: translateY(-36px) rotate(195deg) scale(0.95, 1.06); }
    82% { transform: translateY(-2px) rotate(360deg) scale(1.08, 0.91); }
    100% { transform: translateY(0) rotate(360deg) scale(1, 1); }
  }
  @keyframes abDodgeBackflipLeft {
    0% { transform: translateY(0) rotate(0deg) scale(1, 1); }
    18% { transform: translateY(5px) rotate(12deg) scale(1.12, 0.86); }
    52% { transform: translateY(-36px) rotate(-195deg) scale(0.95, 1.06); }
    82% { transform: translateY(-2px) rotate(-360deg) scale(1.08, 0.91); }
    100% { transform: translateY(0) rotate(-360deg) scale(1, 1); }
  }
  `;
  document.head.appendChild(st);
}

let activeBuddyCleanup = null;

export function unmountAiMascotBuddy() {
  if (typeof activeBuddyCleanup === 'function') {
    activeBuddyCleanup();
    activeBuddyCleanup = null;
  }
}

export function mountAiMascotBuddy({
  hostEl = null,
  onToggleDrawer = null,
  isDrawerOpen = () => false,
  isAiBusy = () => false,
  isVisible = () => true
} = {}) {
  unmountAiMascotBuddy();
  if (typeof document === 'undefined') return null;
  injectStylesOnce();

  const root = hostEl || document.body;
  let hidden = false;
  try { hidden = localStorage.getItem(HIDDEN_STORAGE_KEY) === '1'; } catch (_) {}

  const wrap = document.createElement('div');
  wrap.id = 'aiMascotBuddy';
  wrap.className = 'ai-buddy-wrap';
  wrap.setAttribute('role', 'button');
  wrap.setAttribute('tabindex', '0');
  wrap.setAttribute('aria-label', 'Otwórz Asystenta AI');
  wrap.title = 'Kliknij: Asystent AI · Prawy klik / Shift+klik: 🎸 Easter Egg';

  const bubble = document.createElement('div');
  bubble.className = 'ai-buddy-bubble';
  bubble.textContent = '✦ Asystent AI';

  const svgHost = document.createElement('div');
  svgHost.innerHTML = buildMascotSvg('idle');

  const hideBtn = document.createElement('button');
  hideBtn.type = 'button';
  hideBtn.className = 'ai-buddy-hide-btn';
  hideBtn.title = 'Schowaj maskotkę do ikony';
  hideBtn.textContent = '–';

  wrap.appendChild(bubble);
  wrap.appendChild(svgHost);
  wrap.appendChild(hideBtn);

  const miniPill = document.createElement('button');
  miniPill.type = 'button';
  miniPill.className = 'ai-buddy-mini-pill';
  miniPill.title = 'Pokaż maskotkę i otwórz Asystenta AI';
  miniPill.textContent = '✦ AI';

  let currentLeftPx = 10;
  let walkDir = 1;
  let initializedPos = false;
  let lastWalkStyle = '';
  let lastIdleEmote = '';
  let lastDodgeMove = '';
  let activeEmote = '';
  let stepsSinceMetaShred = 0;
  let metaShredCount = 0;
  let dodgeStreak = 0;
  let emoteBubbleText = '';
  let patrolTimer = null;
  let walkStopTimer = null;
  let emoteTimer = null;
  let dodgeTimer = null;
  let dodgeMidTimer = null;
  let destroyed = false;

  const clearMotionClasses = () => {
    wrap.classList.remove('is-walking', 'dir-left', 'dir-right', 'is-meta-shred', 'is-dodging', 'has-emote-bubble');
    WALK_STYLES.forEach(c => wrap.classList.remove(c));
    IDLE_EMOTES.forEach(c => wrap.classList.remove(c));
    DODGE_MOVES.forEach(c => wrap.classList.remove(c));
    activeEmote = '';
    emoteBubbleText = '';
  };

  const getBounds = () => {
    const railW = Math.max(120, Math.round(root.clientWidth || 260));
    const buddyW = Math.round(wrap.offsetWidth || 84);
    const minL = 6;
    const maxL = Math.max(minL, railW - buddyW - 6);
    return { minL, maxL };
  };

  const applyEdgeClasses = (minL, maxL) => {
    wrap.classList.toggle('edge-left', currentLeftPx < minL + 36);
    wrap.classList.toggle('edge-right', currentLeftPx > maxL - 36);
  };

  const updateBubbleText = (busy) => {
    if (busy) {
      bubble.textContent = '🎸 Komponuję...';
    } else if (emoteBubbleText) {
      bubble.textContent = emoteBubbleText;
    } else {
      bubble.textContent = '✦ Asystent AI';
    }
  };

  const applyVisibility = () => {
    const allowed = (typeof isVisible === 'function') ? Boolean(isVisible()) : true;
    if (!allowed || Boolean(isDrawerOpen())) {
      if (walkStopTimer) { clearTimeout(walkStopTimer); walkStopTimer = null; }
      if (emoteTimer) { clearTimeout(emoteTimer); emoteTimer = null; }
      if (dodgeTimer) { clearTimeout(dodgeTimer); dodgeTimer = null; }
      if (dodgeMidTimer) { clearTimeout(dodgeMidTimer); dodgeMidTimer = null; }
      wrap.style.display = 'none';
      miniPill.style.display = 'none';
      clearMotionClasses();
      root.classList.remove('is-minimized');
    } else if (hidden) {
      if (walkStopTimer) { clearTimeout(walkStopTimer); walkStopTimer = null; }
      if (emoteTimer) { clearTimeout(emoteTimer); emoteTimer = null; }
      if (dodgeTimer) { clearTimeout(dodgeTimer); dodgeTimer = null; }
      if (dodgeMidTimer) { clearTimeout(dodgeMidTimer); dodgeMidTimer = null; }
      wrap.style.display = 'none';
      miniPill.style.display = 'inline-flex';
      clearMotionClasses();
      root.classList.add('is-minimized');
    } else {
      wrap.style.display = 'flex';
      miniPill.style.display = 'none';
      root.classList.remove('is-minimized');
    }
  };

  const syncVisualState = () => {
    if (destroyed) return;
    const busy = Boolean(isAiBusy());
    applyVisibility();
    wrap.classList.toggle('is-busy', busy);
    const notesEl = wrap.querySelector('.ab-notes');
    if (notesEl) {
      const showNotes = busy || activeEmote === 'emote-guitar-solo' || activeEmote === 'emote-headbang';
      notesEl.style.opacity = showNotes ? '1' : '0';
    }
    updateBubbleText(busy);
    if (root.isConnected && root.clientWidth > 0) {
      const { minL, maxL } = getBounds();
      if (!initializedPos) {
        currentLeftPx = Math.round((minL + maxL) * 0.5);
        initializedPos = true;
      } else {
        currentLeftPx = Math.max(minL, Math.min(maxL, currentLeftPx));
      }
      wrap.style.left = `${currentLeftPx}px`;
      applyEdgeClasses(minL, maxL);
    }
  };

  const startIdleEmote = (emote, durationMs = 2800, customBubble = '') => {
    if (destroyed || hidden || isDrawerOpen() || isAiBusy()) return;
    clearMotionClasses();
    activeEmote = emote;
    lastIdleEmote = emote;
    wrap.classList.add(emote);
    if (emote === 'emote-guitar-solo') {
      stepsSinceMetaShred = 0;
      wrap.classList.add('is-meta-shred');
      emoteBubbleText = customBubble || META_SHRED_BUBBLES[Math.floor(Math.random() * META_SHRED_BUBBLES.length)];
    } else {
      emoteBubbleText = customBubble || EMOTE_BUBBLES[emote] || '';
    }
    if (emoteBubbleText) wrap.classList.add('has-emote-bubble');
    syncVisualState();
    if (emoteTimer) clearTimeout(emoteTimer);
    emoteTimer = setTimeout(() => {
      if (destroyed) return;
      emoteTimer = null;
      if (activeEmote === emote) {
        clearMotionClasses();
        syncVisualState();
      }
    }, durationMs);
  };

  const triggerMetaGuitarSolo = () => {
    if (destroyed) return;
    metaShredCount += 1;
    const bonusBubble = metaShredCount >= 3 ? '🔥 ENCORE! Gitara²!' : '';
    if (walkStopTimer) { clearTimeout(walkStopTimer); walkStopTimer = null; }
    if (dodgeTimer) { clearTimeout(dodgeTimer); dodgeTimer = null; }
    if (dodgeMidTimer) { clearTimeout(dodgeMidTimer); dodgeMidTimer = null; }
    startIdleEmote('emote-guitar-solo', 3600, bonusBubble);
  };

  const triggerDodge = () => {
    if (destroyed) return;
    if (walkStopTimer) { clearTimeout(walkStopTimer); walkStopTimer = null; }
    if (emoteTimer) { clearTimeout(emoteTimer); emoteTimer = null; }
    if (dodgeTimer) { clearTimeout(dodgeTimer); dodgeTimer = null; }
    if (dodgeMidTimer) { clearTimeout(dodgeMidTimer); dodgeMidTimer = null; }
    clearMotionClasses();

    const { minL, maxL } = getBounds();
    const move = pickNextDodgeMove(lastDodgeMove);
    lastDodgeMove = move;
    dodgeStreak += 1;

    const farTarget = computeDodgeTargetLeft(currentLeftPx, minL, maxL);
    const goRight = farTarget >= currentLeftPx;
    walkDir = goRight ? 1 : -1;

    if (dodgeStreak >= 3) {
      emoteBubbleText = `🔥 Unik x${dodgeStreak}! Ninja-gitara!`;
    } else if (dodgeStreak === 2) {
      emoteBubbleText = '😂 Unik x2! Łap mnie!';
    } else {
      emoteBubbleText = DODGE_MOVE_BUBBLES[move] || DODGE_BUBBLES[Math.floor(Math.random() * DODGE_BUBBLES.length)];
    }

    wrap.classList.add('is-dodging', move, goRight ? 'dir-right' : 'dir-left', 'has-emote-bubble');
    initializedPos = true;

    if (move === 'dodge-ninja') {
      // Teleportacja w połowie chmurki dymu, gdy pluszak jest niewidoczny
      applyEdgeClasses(minL, maxL);
      dodgeMidTimer = setTimeout(() => {
        if (destroyed) return;
        dodgeMidTimer = null;
        currentLeftPx = farTarget;
        wrap.style.left = `${currentLeftPx}px`;
        applyEdgeClasses(minL, maxL);
      }, 340);
    } else if (move === 'dodge-matrix') {
      // Mały krok w tył, aby wygięcie Matrix Limbo było świetnie widoczne w miejscu
      const stepBack = 18 + Math.round(Math.random() * 8);
      currentLeftPx = Math.max(minL, Math.min(maxL, currentLeftPx + (goRight ? stepBack : -stepBack)));
      wrap.style.left = `${currentLeftPx}px`;
      applyEdgeClasses(minL, maxL);
    } else if (move === 'dodge-pancake') {
      const sideHop = 24 + Math.round(Math.random() * 16);
      currentLeftPx = Math.max(minL, Math.min(maxL, currentLeftPx + (goRight ? sideHop : -sideHop)));
      wrap.style.left = `${currentLeftPx}px`;
      applyEdgeClasses(minL, maxL);
    } else {
      currentLeftPx = farTarget;
      wrap.style.left = `${currentLeftPx}px`;
      applyEdgeClasses(minL, maxL);
    }

    updateBubbleText(false);
    const dur = DODGE_DURATIONS_MS[move] || 1400;
    dodgeTimer = setTimeout(() => {
      if (destroyed) return;
      dodgeTimer = null;
      clearMotionClasses();
      syncVisualState();
    }, dur);
  };

  const scheduleNextStep = () => {
    if (destroyed) return;
    if (patrolTimer) clearTimeout(patrolTimer);
    const delayMs = 3400 + Math.round(Math.random() * 2600);
    patrolTimer = setTimeout(() => {
      if (destroyed) return;
      const allowed = (typeof isVisible === 'function') ? Boolean(isVisible()) : true;
      if (root.isConnected && allowed && !hidden && !isDrawerOpen() && !isAiBusy()) {
        const { minL, maxL } = getBounds();
        if (maxL > minL + 4) {
          const step = 36 + Math.round(Math.random() * 60);
          let nextL = currentLeftPx + walkDir * step;
          if (nextL > maxL) { nextL = maxL; walkDir = -1; }
          if (nextL < minL) { nextL = minL; walkDir = 1; }
          currentLeftPx = nextL;
          initializedPos = true;

          if (emoteTimer) { clearTimeout(emoteTimer); emoteTimer = null; }
          clearMotionClasses();
          const walkStyle = pickNextWalkStyle(lastWalkStyle);
          lastWalkStyle = walkStyle;
          stepsSinceMetaShred += 1;

          wrap.classList.add('is-walking', walkStyle, walkDir >= 0 ? 'dir-right' : 'dir-left');
          wrap.style.left = `${currentLeftPx}px`;
          applyEdgeClasses(minL, maxL);

          if (walkStopTimer) clearTimeout(walkStopTimer);
          walkStopTimer = setTimeout(() => {
            if (destroyed) return;
            walkStopTimer = null;
            if (!root.isConnected || hidden || isDrawerOpen() || isAiBusy()) return;
            const nextEmote = pickNextIdleEmote(lastIdleEmote, stepsSinceMetaShred);
            const dur = nextEmote === 'emote-guitar-solo' ? 3200 : 2500;
            startIdleEmote(nextEmote, dur);
          }, 1850);
        }
      }
      scheduleNextStep();
    }, delayMs);
  };

  const onWrapClick = (e) => {
    if (e.target === hideBtn) return;
    if (e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      triggerMetaGuitarSolo();
      return;
    }
    if (!isAiBusy() && !isDrawerOpen() && shouldDodgeClick()) {
      e.preventDefault();
      e.stopPropagation();
      triggerDodge();
      return;
    }
    dodgeStreak = 0;
    if (dodgeTimer) { clearTimeout(dodgeTimer); dodgeTimer = null; }
    if (dodgeMidTimer) { clearTimeout(dodgeMidTimer); dodgeMidTimer = null; }
    clearMotionClasses();
    if (typeof onToggleDrawer === 'function') onToggleDrawer();
    syncVisualState();
  };
  const onWrapContextMenu = (e) => {
    if (e.target === hideBtn) return;
    e.preventDefault();
    e.stopPropagation();
    triggerMetaGuitarSolo();
  };
  const onWrapKeyDown = (e) => {
    if (e.key === 'g' || e.key === 'G') {
      e.preventDefault();
      triggerMetaGuitarSolo();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (typeof onToggleDrawer === 'function') onToggleDrawer();
      syncVisualState();
    }
  };
  const onHideClick = (e) => {
    e.stopPropagation();
    hidden = true;
    try { localStorage.setItem(HIDDEN_STORAGE_KEY, '1'); } catch (_) {}
    applyVisibility();
  };
  const onMiniClick = () => {
    hidden = false;
    try { localStorage.removeItem(HIDDEN_STORAGE_KEY); } catch (_) {}
    applyVisibility();
    if (typeof onToggleDrawer === 'function') onToggleDrawer();
    syncVisualState();
  };

  wrap.addEventListener('click', onWrapClick);
  wrap.addEventListener('contextmenu', onWrapContextMenu);
  wrap.addEventListener('keydown', onWrapKeyDown);
  hideBtn.addEventListener('click', onHideClick);
  miniPill.addEventListener('click', onMiniClick);

  root.appendChild(wrap);
  root.appendChild(miniPill);
  syncVisualState();
  scheduleNextStep();

  const api = {
    refresh: syncVisualState,
    setBusy: () => syncVisualState(),
    triggerEasterEgg: triggerMetaGuitarSolo,
    triggerDodge,
    unmount: () => {
      destroyed = true;
      if (patrolTimer) clearTimeout(patrolTimer);
      if (walkStopTimer) clearTimeout(walkStopTimer);
      if (emoteTimer) clearTimeout(emoteTimer);
      if (dodgeTimer) clearTimeout(dodgeTimer);
      if (dodgeMidTimer) clearTimeout(dodgeMidTimer);
      wrap.removeEventListener('click', onWrapClick);
      wrap.removeEventListener('contextmenu', onWrapContextMenu);
      wrap.removeEventListener('keydown', onWrapKeyDown);
      hideBtn.removeEventListener('click', onHideClick);
      miniPill.removeEventListener('click', onMiniClick);
      wrap.remove();
      miniPill.remove();
    }
  };
  activeBuddyCleanup = api.unmount;
  return api;
}
