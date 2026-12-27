// スマホとPCに同じ夕景が映る。紹介ページと同系色のオリジナル図版。
export const devices = `<svg class="scene" viewBox="0 0 560 342" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
 <defs>
  <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#85baca"/><stop offset=".58" stop-color="#ffbda7"/><stop offset="1" stop-color="#ffd98b"/></linearGradient>
  <linearGradient id="lake" x2="0" y2="1"><stop stop-color="#f2bd97"/><stop offset="1" stop-color="#57959f"/></linearGradient>
  <clipPath id="pic"><rect width="192" height="125" rx="7"/></clipPath>
  <g id="tree"><path d="M0 0l-5 11h2l-6 10h3l-7 12h26l-7-12h3l-6-10h2z" fill="#21535b"/></g>
  <g id="sunset" clip-path="url(#pic)">
   <path fill="url(#sky)" d="M0 0h192v80H0z"/>
   <circle fill="#fff6c7" cx="128" cy="41" r="19"/>
   <path fill="#bb7d7d" d="M0 53l23-16 21 15 32-18 39 27 77-26v59H0z"/>
   <path fill="#657688" d="M70 74l36-20 17 7 41-33 28 13v47z"/>
   <path fill="#345f6d" d="M0 40l25 8 16 12 34-3 50 26H0z"/>
   <path fill="url(#lake)" d="M0 76h192v50H0z"/>
   <path stroke-linecap="round" stroke-width="2.7" stroke="#ffecbc" d="M122 79h13m-25 5h30m-20 6h13m-7 6h14m-28 8h21m-9 7h5"/>
   <path fill="#21535b" d="M0 86l49 6 30 12 32 8 13 13H0zM192 88l-19 5-39 13 58-6z"/>
   <use href="#tree" x="6" y="59"/><use href="#tree" x="24" y="67"/><use href="#tree" x="175" y="64"/>
   <path d="M53 23q6-1 8 4 1-5 7-6m5-7q4 0 6 4 1-4 6-5" stroke="#544841" stroke-width="1.6" stroke-linecap="round"/>
  </g>
 </defs>
 <path fill="#f7e6d5" d="M31 197C20 113 86 72 184 49c63-15 125-34 203-12 100 28 138 83 118 182-15 71-89 92-167 88l-201-8C55 301 42 257 31 197Z"/>
 <ellipse cx="283" cy="299" rx="231" ry="14" fill="#e9d2bd"/>
 <g stroke-linecap="round" stroke-linejoin="round">
 <path d="M131 93c0-13 6-19 20-19h291q18 0 18 19v192H131z" fill="#453830" stroke="#453830" stroke-width="3"/>
 <rect x="141" y="86" width="309" height="190" rx="5" fill="#fffcf7"/>
 <path d="M141 111h309" stroke="#eddcce"/>
 <circle cx="155" cy="98" r="3.5" fill="#e58867"/><circle cx="166" cy="98" r="3.5" fill="#f1c575"/><circle cx="177" cy="98" r="3.5" fill="#91b0a2"/>
 <rect x="214" y="94" width="162" height="9" rx="4.5" fill="#f3ebe4"/>
 <use href="#sunset" x="161" y="132"/>
 <path d="M369 148h61m-61 9h42" stroke="#7a5949" stroke-width="5"/>
 <path d="M368 178h59m-59 9h37m-37 9h55" stroke="#dec9b8" stroke-width="4"/>
 <rect x="367" y="214" width="42" height="13" rx="6.5" fill="#ffd5bb"/>
 <path d="M105 284h381q0 16-22 16H126q-19 0-21-16Z" fill="#d09875" stroke="#453830" stroke-width="3"/>
 <path d="M259 285h65q-1 5-7 5h-50q-7 0-8-5" fill="#453830"/>
 <g transform="translate(45 117) rotate(-8 56 96)">
  <rect width="116" height="198" rx="20" fill="#503c32"/>
  <rect x="6" y="6" width="104" height="186" rx="15" fill="#fffbf5"/>
  <path d="M45 13h26" stroke="#503c32" stroke-width="5"/>
  <path d="M18 34h38" stroke="#87563f" stroke-width="6"/>
  <use href="#sunset" transform="translate(13 47) scale(.47)"/>
  <path d="M18 121h81m-81 11h54" stroke="#dec9b8" stroke-width="5"/>
  <rect x="15" y="150" width="44" height="13" rx="6.5" fill="#ffceae"/>
  <path d="M46 185h24" stroke="#503c32" stroke-width="3"/>
 </g>
 <path stroke="#ae5034" stroke-dasharray="4 7" stroke-width="2.7" d="M81 94C90 27 152 16 195 48"/><path stroke="#ae5034" stroke-width="2.7" d="m182 51 15-2-4-14"/>
 <g transform="translate(423 37) rotate(10 41 41)">
  <rect width="80" height="80" rx="21" fill="#ff805e" stroke="#fffcf7" stroke-width="6"/>
  <path d="M40 63 18 41A13 13 0 0 1 36 22l4 4 4-4A13 13 0 0 1 62 41Z" fill="white"/>
  <path d="m30 39 7 7 16-16" stroke="#e35f40" stroke-width="6"/>
 </g>
 <g stroke="#4d382b" stroke-width="3">
  <path d="M500 252q36-13 30 10-3 13-34 15" fill="#ffc06b"/>
  <path d="M441 239q-1 45 21 58h26q19-12 20-58" fill="#ffd392"/>
  <ellipse cx="474.5" cy="239" rx="33.5" ry="8" fill="#fefbf5"/>
 </g>
 <ellipse cx="474" cy="242" rx="24" ry="4.5" fill="#8d5838"/>
 <path d="M476 215c-20-15 20-21-3-37m18 38c-13-12 15-16 0-30" stroke="#ba835d" stroke-width="3.5"/>
 <path d="M49 80v20m-10-10h20m334-70v17m-8-8h16m116 108v19m-9-9h18" stroke="#ce6b46" stroke-width="4"/>
 </g></svg>`;
