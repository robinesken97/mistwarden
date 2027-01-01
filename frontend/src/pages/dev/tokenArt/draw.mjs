// Draws the sample token pictures of this folder (self-made, no one else's art): node src/pages/dev/tokenArt/draw.mjs, from frontend/.
// figure: a whole figure on a dark ground, square, as most tokens are; round: a small crop with its own rim and clear corners
// (256 px); CHROME names another browser than Playwright's own. owl: very light; shade: very dark; dragon: twice as wide as high.
// captain, beast: the same two on nothing. hooded: round's head, painted to its edges. goblin: a round token that is its whole square.
// guard: tall, a spear far over the head. wolf: from the side. spider: from above. chest: a thing. samples.ts makes more of them.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(`${process.cwd()}/package.json`)('playwright');

// A brushed edge, a soft grain and light from one side, over flat shapes.
const DEFS = `
<filter id="brush" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".018 .03" numOctaves="3" seed="4"/><feDisplacementMap in="SourceGraphic" scale="13"/></filter>
<filter id="fine" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="2" seed="9"/><feDisplacementMap in="SourceGraphic" scale="5"/></filter>
<filter id="paint" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".012 .05" numOctaves="4" seed="7" result="n"/><feColorMatrix in="n" values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  1.6 0 0 0 -.55"/></filter>
<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="2"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  .5 0 0 0 -.12"/></filter>
${[2, 5, 10, 22, 40].map((n) => `<filter id="b${n}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${n}"/></filter>`).join('')}`;
const finish = (w, h) => `<rect width="${w}" height="${h}" filter="url(#paint)" opacity=".3" style="mix-blend-mode:soft-light"/><rect width="${w}" height="${h}" filter="url(#grain)" opacity=".22" style="mix-blend-mode:overlay"/>`;
const svg = (w, h, body, over = finish(w, h)) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs>${DEFS}</defs>${body}${over}</svg>`;

const FIGURE = `
<defs>
<radialGradient id="fbg" cx=".36" cy=".38" r=".8"><stop stop-color="#6a5442"/><stop offset=".38" stop-color="#38302f"/><stop offset=".75" stop-color="#191a20"/><stop offset="1" stop-color="#0c0d11"/></radialGradient>
<linearGradient id="cloak" x1="0" x2="1"><stop stop-color="#b3473a"/><stop offset=".4" stop-color="#7a2429"/><stop offset="1" stop-color="#2a0e16"/></linearGradient>
<linearGradient id="steel" x1="0" x2="1"><stop stop-color="#e6e2d2"/><stop offset=".4" stop-color="#8d9296"/><stop offset="1" stop-color="#2c323a"/></linearGradient>
<linearGradient id="hide" x1="0" x2="1"><stop stop-color="#b98a55"/><stop offset=".45" stop-color="#6e4a2c"/><stop offset="1" stop-color="#25180f"/></linearGradient>
<linearGradient id="cloth" x1="0" x2="1"><stop stop-color="#7c8478"/><stop offset=".5" stop-color="#3f4a47"/><stop offset="1" stop-color="#171c1f"/></linearGradient>
<linearGradient id="face" x1="0" x2="1"><stop stop-color="#f2bd8e"/><stop offset=".5" stop-color="#b87550"/><stop offset="1" stop-color="#4b2a20"/></linearGradient>
</defs>
<rect width="512" height="512" fill="url(#fbg)"/>
<g filter="url(#b22)"><path d="M0 60Q120 10 210 120T120 330 0 300Z" fill="#a9784a" opacity=".4"/><ellipse cx="262" cy="478" rx="190" ry="26" fill="#8a6a4a" opacity=".55"/></g>
<ellipse cx="288" cy="482" rx="120" ry="14" fill="#050507" opacity=".8" filter="url(#b5)"/>
<g filter="url(#brush)">
<path d="M214 118Q176 168 166 262Q150 372 132 462Q190 478 236 454L340 458Q388 470 414 446Q378 340 362 246Q352 158 316 118Z" fill="url(#cloak)"/>
<path d="M352 210Q372 330 410 446L372 460Q344 340 334 220Z" fill="#14070c" opacity=".7"/><path d="M178 214Q160 330 144 452L158 458Q178 340 190 220Z" fill="#e2735a" opacity=".55"/>
</g>
<g filter="url(#fine)">
<path d="M222 300Q212 380 216 452L202 482H256L258 440 266 330Z" fill="url(#cloth)"/><path d="M268 320L282 440 284 484H342L324 454Q326 380 314 300Z" fill="url(#cloth)"/>
<path d="M214 392Q236 402 260 394L258 452 262 486H196Q196 474 212 464Z" fill="url(#hide)"/><path d="M276 394Q300 402 324 392L328 462Q346 474 346 488H282Z" fill="url(#hide)"/>
<path d="M214 408Q236 416 260 408M213 430Q236 438 259 430M278 408Q302 416 325 408M280 430Q304 438 327 430" stroke="#1a100a" stroke-width="4" fill="none" opacity=".7"/>
<path d="M206 150Q266 132 326 150Q334 214 318 268L330 342Q268 364 204 342L214 268Q196 214 206 150Z" fill="url(#hide)"/>
<path d="M212 152Q266 138 320 152Q326 204 308 250Q268 268 224 250Q206 204 212 152Z" fill="url(#steel)"/>
<path d="M222 184Q268 200 314 184M224 212Q268 228 312 212M230 236Q268 250 306 236" stroke="#23272c" stroke-width="4" fill="none" opacity=".75"/><path d="M262 148Q258 200 264 258" stroke="#fbf6e2" stroke-width="3" opacity=".5" fill="none"/>
<path d="M208 264Q268 284 326 264L328 284Q268 304 206 284Z" fill="#3a2516"/><rect x="254" y="270" width="26" height="24" rx="4" fill="#d6a850"/><rect x="260" y="276" width="14" height="12" fill="#5d3e1a"/>
<path d="M240 292L230 346M268 296V352M298 292L308 346" stroke="#1d120a" stroke-width="5" opacity=".6"/>
<path d="M210 150Q176 156 176 204Q176 246 196 268L160 300 176 322 226 290Q234 262 224 232Z" fill="url(#cloth)"/><path d="M172 200Q180 148 226 146Q242 170 228 202Q196 190 172 200Z" fill="url(#steel)"/><path d="M196 264L162 296 174 320 222 290Z" fill="url(#hide)"/>
<path d="M322 150Q358 158 358 206Q360 252 348 296L322 296Q330 250 318 216Z" fill="url(#cloth)"/><path d="M360 204Q356 150 312 146Q298 168 308 200Q336 190 360 204Z" fill="url(#steel)"/><path d="M322 262L352 262 348 312 320 310Z" fill="url(#hide)"/>
<circle cx="164" cy="312" r="15" fill="url(#face)"/><circle cx="335" cy="320" r="14" fill="url(#face)"/>
<path d="M152 322L178 302 190 318 164 336Z" fill="#c79a4c"/>
<path d="M150 306Q88 246 66 130Q62 96 74 70Q84 112 102 152Q130 222 176 286Z" fill="url(#steel)"/><path d="M76 84Q84 170 160 290" stroke="#fffbe8" stroke-width="4" fill="none" opacity=".85"/>
<path d="M320 318Q350 300 378 322 L384 376Q366 420 348 430Q324 410 312 372Z" fill="#4a2f1c"/><path d="M322 324Q350 308 374 326L378 374Q362 410 348 420Q330 404 318 370Z" fill="url(#steel)" opacity=".75"/><circle cx="348" cy="364" r="13" fill="#d6a850"/>
<g transform="translate(268 150) scale(.74) translate(-268 -146)"><path d="M232 134H304L300 176Q268 190 236 176Z" fill="#6f3d2a"/>
<path d="M268 44Q226 44 224 92Q226 136 268 150Q310 136 312 92Q310 44 268 44Z" fill="url(#face)"/>
<path d="M226 112Q232 156 268 166Q304 156 310 112Q296 130 268 126Q240 130 226 112Z" fill="#3a1f16"/><path d="M228 114Q236 146 262 158" stroke="#9c5a37" stroke-width="5" fill="none" opacity=".8"/>
<path d="M222 98Q208 46 262 32Q322 30 316 98Q308 72 290 68Q262 78 236 68Q226 78 222 98Z" fill="#2c1a14"/><path d="M226 84Q222 48 262 38" stroke="#a8683c" stroke-width="5" fill="none" opacity=".8"/>
<path d="M238 90Q248 84 258 91M278 91Q288 84 298 90" stroke="#20110b" stroke-width="5" fill="none"/><path d="M241 98H256M280 98H295" stroke="#efe2c8" stroke-width="4"/><circle cx="249" cy="98" r="3.300" fill="#140c08"/><circle cx="287" cy="98" r="3.300" fill="#140c08"/><path d="M266 96L261 116 272 117" stroke="#7a4028" stroke-width="3.500" fill="none"/><path d="M252 134Q268 130 284 134" stroke="#d98e6a" stroke-width="3.500" fill="none"/></g>
<path d="M214 142Q268 190 322 142L336 160Q268 214 200 160Z" fill="url(#cloak)"/><path d="M212 150Q244 186 270 184" stroke="#e98a6c" stroke-width="5" fill="none" opacity=".7"/>
</g>
<g filter="url(#b22)"><path d="M300 40Q352 120 340 240T330 500H430Q420 250 360 90Z" fill="#06070b" opacity=".62"/><path d="M90 400H430V512H90Z" fill="#06070b" opacity=".5"/><path d="M420 0H512V512H380Q470 300 420 0Z" fill="#07080b" opacity=".8"/></g>
<g filter="url(#b10)" style="mix-blend-mode:soft-light"><path d="M200 70Q250 40 262 90T250 250 214 330Q180 240 200 70Z" fill="#ffe9c0" opacity=".9"/></g>`;

const BUST = `
<defs>
<radialGradient id="cbg" cx=".82" cy=".62" r=".95"><stop offset="0" stop-color="#d98a3c"/><stop offset=".3" stop-color="#8a4a2a"/><stop offset=".62" stop-color="#2f2a35"/><stop offset="1" stop-color="#14161f"/></radialGradient>
<linearGradient id="hood" x1="0" x2="1" y1=".2" y2=".6"><stop offset="0" stop-color="#1c2a2b"/><stop offset=".55" stop-color="#2f4a46"/><stop offset="1" stop-color="#6f7f5e"/></linearGradient>
<linearGradient id="skin" x1="0" x2="1" y1=".3" y2=".5"><stop offset="0" stop-color="#4a2c24"/><stop offset=".45" stop-color="#9a6247"/><stop offset="1" stop-color="#e0a070"/></linearGradient>
<linearGradient id="scarf" x1="0" x2="1"><stop offset="0" stop-color="#3b1119"/><stop offset=".55" stop-color="#8b2530"/><stop offset="1" stop-color="#d2543f"/></linearGradient>
<linearGradient id="coat" x1="0" x2="1"><stop offset="0" stop-color="#12191c"/><stop offset=".6" stop-color="#26332f"/><stop offset="1" stop-color="#5d5136"/></linearGradient>
</defs>
<rect width="512" height="512" fill="url(#cbg)"/>
<g filter="url(#b22)" opacity=".55"><circle cx="452" cy="330" r="70" fill="#ffc06a"/></g>
<g filter="url(#brush)">
<path d="M-10 512Q10 404 128 372L256 350 384 372Q502 404 522 512Z" fill="url(#coat)"/>
<path d="M256 40C150 44 96 140 104 250C108 330 128 384 176 410L256 440 336 410C384 384 404 330 408 250C416 140 362 44 256 40Z" fill="url(#hood)"/>
<path d="M256 40C300 42 340 62 366 104C392 150 410 200 406 262C402 330 384 378 340 408C372 360 384 300 380 240C376 160 330 84 256 40Z" fill="#a89a66" opacity=".75"/>
<path d="M256 92C186 96 150 168 154 250C158 322 186 372 256 404C326 372 354 322 358 250C362 168 326 96 256 92Z" fill="#0e1115"/>
</g>
<g filter="url(#fine)">
<path d="M256 128C206 130 176 184 178 246C180 312 212 362 256 374C300 362 334 312 336 246C338 184 306 130 256 128Z" fill="url(#skin)"/>
<path d="M176 236C180 168 210 124 258 122C306 124 332 166 338 232C324 186 296 166 256 168C216 166 190 190 176 236Z" fill="#0c0d10" opacity=".82"/>
<path d="M190 226Q216 206 246 224L246 232Q216 220 190 236ZM268 224Q296 204 324 222L324 232Q296 218 268 232Z" fill="#20130f"/>
<path d="M200 250Q218 236 240 250Q220 262 200 250Z" fill="#d9c7a8"/><path d="M274 250Q294 234 314 248Q296 262 274 250Z" fill="#f3e3c2"/>
<circle cx="221" cy="249" r="8" fill="#3d6b5d"/><circle cx="295" cy="248" r="8.5" fill="#5f9c7e"/><circle cx="221" cy="249" r="4" fill="#0a0a0a"/><circle cx="295" cy="248" r="4.3" fill="#0a0a0a"/>
<path d="M198 251Q218 234 242 251M272 251Q294 231 316 249" stroke="#160c09" stroke-width="4" fill="none"/>
<path d="M262 236Q272 262 276 286L246 290Q258 262 258 236Z" fill="#e2a67a" opacity=".75"/>
</g>
<g filter="url(#brush)">
<path d="M166 284Q212 272 258 286Q306 270 348 282Q352 344 318 388Q288 424 256 428Q222 424 194 388Q162 344 166 284Z" fill="url(#scarf)"/>
<path d="M176 304Q220 330 262 314Q310 326 344 300M182 338Q226 368 264 350Q302 362 334 336M204 380Q238 402 262 388Q290 396 314 374" stroke="#2c0c13" stroke-width="7" fill="none" opacity=".65"/>
<path d="M268 300Q312 306 342 290M272 336Q304 346 332 322" stroke="#f0825c" stroke-width="5" fill="none" opacity=".65"/>
<path d="M150 402Q204 444 258 436Q312 444 366 400Q388 424 380 452Q320 492 256 484Q190 492 132 452Q128 424 150 402Z" fill="url(#scarf)"/>
</g>`;
const ROUND = `<defs><clipPath id="r"><circle cx="256" cy="256" r="228"/></clipPath><linearGradient id="rim" x2="1" y2="1"><stop stop-color="#e9cf95"/><stop offset=".5" stop-color="#8a6433"/><stop offset="1" stop-color="#3f2a14"/></linearGradient></defs>
<g clip-path="url(#r)">${BUST}${finish(512, 512)}</g><circle cx="256" cy="256" r="236" fill="none" stroke="url(#rim)" stroke-width="30"/><circle cx="256" cy="256" r="221" fill="none" stroke="#1c120a" stroke-width="3"/><circle cx="256" cy="256" r="250" fill="none" stroke="#1c120a" stroke-width="3"/>`;

const turn = (n, of) => Array.from({ length: n }, (_, i) => of((i / n) * 2 * Math.PI, i)).join('');
const OWL = `
<defs>
<linearGradient id="obg" x2="0" y2="1"><stop stop-color="#dfe9f2"/><stop offset=".6" stop-color="#f3f6f8"/><stop offset="1" stop-color="#ffffff"/></linearGradient>
<radialGradient id="head" cx=".42" cy=".3" r=".8"><stop stop-color="#ffffff"/><stop offset=".6" stop-color="#f0f1f2"/><stop offset="1" stop-color="#c3ccd6"/></radialGradient>
<radialGradient id="eye"><stop stop-color="#ffe27a"/><stop offset=".65" stop-color="#f0b429"/><stop offset="1" stop-color="#a86a10"/></radialGradient>
</defs>
<rect width="512" height="512" fill="url(#obg)"/>
<g filter="url(#b10)" opacity=".8"><path d="M0 330Q80 250 150 330T320 310 512 340V512H0Z" fill="#cfdbe6"/><path d="M40 360L80 210 120 360ZM400 360L446 180 490 360Z" fill="#c2d0dc"/></g>
<g filter="url(#brush)"><path d="M70 512Q86 360 170 330H342Q426 360 442 512Z" fill="url(#head)"/><path d="M256 70C140 70 92 150 96 236C100 340 180 388 256 388C332 388 412 340 416 236C420 150 372 70 256 70Z" fill="url(#head)"/></g>
<g filter="url(#fine)"><g fill="#8d98a5" opacity=".75">${Array.from({ length: 44 }, (_, i) => `<path d="M${i < 16 ? 176 + ((i * 53) % 160) : 120 + ((i * 71) % 272)} ${i < 16 ? 86 + ((i * 29) % 46) : 404 + ((i * 23) % 96)}q6 7 0 15q-6-8 0-15Z"/>`).join('')}</g>
${[184, 328].map((x) => `<ellipse cx="${x}" cy="226" rx="82" ry="88" fill="#fafbfc" stroke="#b9c4cf" stroke-width="5"/><g stroke="#cdd6de" stroke-width="3">${turn(36, (a) => `<path d="M${(x + Math.cos(a) * 48).toFixed(1)} ${(226 + Math.sin(a) * 50).toFixed(1)}L${(x + Math.cos(a) * 72).toFixed(1)} ${(226 + Math.sin(a) * 78).toFixed(1)}"/>`)}</g>`).join('')}</g>
${[184, 328].map((x) => `<circle cx="${x}" cy="226" r="41" fill="#2b2622"/><circle cx="${x}" cy="226" r="36" fill="url(#eye)"/><circle cx="${x}" cy="226" r="19" fill="#0c0b0b"/><circle cx="${x + 10}" cy="214" r="7" fill="#fff"/>`).join('')}
<g filter="url(#fine)"><path d="M120 164Q170 136 236 196M392 164Q342 136 276 196" stroke="#8b96a3" stroke-width="11" fill="none" stroke-linecap="round"/><path d="M256 232Q280 262 256 306Q232 262 256 232Z" fill="#39352f"/></g>`;

const SHADE = `
<defs><radialGradient id="sbg" cx=".5" cy=".4" r=".7"><stop stop-color="#1b1f2c"/><stop offset="1" stop-color="#050507"/></radialGradient></defs>
<rect width="512" height="512" fill="url(#sbg)"/>
<g filter="url(#brush)"><path d="M40 512Q70 330 150 300Q140 110 256 70Q372 110 362 300Q442 330 472 512Z" fill="#08090d"/><path d="M256 70Q372 110 362 300Q420 320 450 410Q420 340 350 318Q352 130 256 70Z" fill="#2c3346" opacity=".8"/><path d="M256 122Q186 150 190 250Q196 330 256 352Q316 330 322 250Q326 150 256 122Z" fill="#010102"/></g>
<g filter="url(#b10)" fill="#7fb6d8"><circle cx="226" cy="236" r="13"/><circle cx="286" cy="236" r="13"/></g><path d="M214 232Q226 228 238 240Q224 246 214 232ZM298 232Q286 228 274 240Q288 246 298 232Z" fill="#dff3ff"/>`;

const DRAGON = `
<defs>
<linearGradient id="dbg" x2="0" y2="1"><stop stop-color="#26304f"/><stop offset=".45" stop-color="#8d4f5f"/><stop offset=".72" stop-color="#f09a54"/><stop offset="1" stop-color="#ffd58a"/></linearGradient>
<linearGradient id="scale" x1="0" x2="1" y2=".3"><stop stop-color="#f08a4a"/><stop offset=".35" stop-color="#7a2f35"/><stop offset="1" stop-color="#1d1524"/></linearGradient>
</defs>
<rect width="1024" height="512" fill="url(#dbg)"/>
<circle cx="250" cy="330" r="150" fill="#ffc777" opacity=".4" filter="url(#b40)"/><circle cx="250" cy="330" r="62" fill="#fff0c0" filter="url(#b5)"/>
<g filter="url(#brush)"><path d="M0 400L120 300 210 372 330 270 470 390 600 310 760 410 1024 330V540H-20Z" fill="#6b4159" opacity=".75"/><path d="M0 460L150 388 300 450 430 392 620 470 1024 420V540H-20Z" fill="#33243c"/></g>
<g filter="url(#fine)">
<path d="M1024 512V120Q960 60 880 70L940 24 826 62 868 4 764 66 Q700 78 650 128L560 176Q488 196 452 232Q440 256 462 262L500 262 490 282 520 270 540 290 556 272 596 284Q640 290 668 300L612 312 596 300 580 320 556 306 540 326 516 312Q490 318 498 338Q520 362 580 360L700 364Q770 400 790 512Z" fill="url(#scale)"/>
<path d="M650 128Q700 130 728 156L668 190Q640 180 622 152Z" fill="#f5a05c" opacity=".55"/><path d="M652 176Q680 158 706 172Q686 196 652 176Z" fill="#ffe27a"/><path d="M682 162Q676 174 682 186" stroke="#1a0d10" stroke-width="6" fill="none"/>
<g stroke="#0f0a14" stroke-width="6" fill="none" opacity=".5"><path d="M760 110Q790 150 770 200M820 110Q856 170 826 240M884 120Q920 190 890 280M776 250Q810 300 790 350M850 300Q890 360 866 440"/></g>
<path d="M764 66Q720 84 690 112M560 180Q520 196 480 222M700 366Q756 392 780 460" stroke="#f7b070" stroke-width="5" fill="none" opacity=".45"/>
</g>`;

const without = (body, ...parts) => parts.reduce((rest, part) => rest.replace(part, ''), body);
const CAPTAIN = without(FIGURE, '<rect width="512" height="512" fill="url(#fbg)"/>', /<g filter="url\(#b22\)"><path d="M0 60Q.*?<\/g>/, /<ellipse cx="288" cy="482".*?\/>/, /<g filter="url\(#b22\)"><path d="M300 40Q.*?<\/g>/, /<g filter="url\(#b10\)" style.*?<\/g>/);
const BEAST = without(DRAGON, '<rect width="1024" height="512" fill="url(#dbg)"/>', /<circle cx="250" cy="330".*?\n/, /<g filter="url\(#brush\)"><path d="M0 400L.*?\n/);

const SKINS = `<defs>
<linearGradient id="green" x1=".1" x2="1" y2=".8"><stop stop-color="#c6d67a"/><stop offset=".5" stop-color="#6f8d3f"/><stop offset="1" stop-color="#26361f"/></linearGradient>
<linearGradient id="rim2" x2="1" y2="1"><stop stop-color="#e3e6ea"/><stop offset=".5" stop-color="#7c848e"/><stop offset="1" stop-color="#262b32"/></linearGradient>
<radialGradient id="gbg" cx=".4" cy=".3" r=".8"><stop stop-color="#7a6a8c"/><stop offset="1" stop-color="#1e1a2a"/></radialGradient>
<linearGradient id="fur" x1=".2" x2=".5" y2="1"><stop stop-color="#c9ced6"/><stop offset=".5" stop-color="#737c8a"/><stop offset="1" stop-color="#2b3038"/></linearGradient>
<linearGradient id="wood" x2=".3" y2="1"><stop stop-color="#c98d4e"/><stop offset=".6" stop-color="#80512a"/><stop offset="1" stop-color="#3a2212"/></linearGradient>
<linearGradient id="brass" x2=".2" y2="1"><stop stop-color="#ffe3a0"/><stop offset=".6" stop-color="#b98436"/><stop offset="1" stop-color="#5e3d15"/></linearGradient>
<radialGradient id="shell" cx=".4" cy=".35" r=".8"><stop stop-color="#a5617f"/><stop offset=".6" stop-color="#4b2440"/><stop offset="1" stop-color="#180c1a"/></radialGradient>
<linearGradient id="blue" x1="0" x2="1"><stop stop-color="#7fa6d6"/><stop offset=".5" stop-color="#36598c"/><stop offset="1" stop-color="#16263f"/></linearGradient>
<linearGradient id="plate" x1="0" x2="1"><stop stop-color="#f0efe6"/><stop offset=".45" stop-color="#99a1a8"/><stop offset="1" stop-color="#353c46"/></linearGradient></defs>`;
const GOBLIN = `${SKINS}<defs><clipPath id="g"><circle cx="256" cy="256" r="240"/></clipPath></defs><g clip-path="url(#g)"><rect width="512" height="512" fill="url(#gbg)"/>
<g filter="url(#brush)"><path d="M90 512Q110 400 200 380H312Q402 400 422 512Z" fill="#5a3a26"/><path d="M170 210L30 130Q50 240 168 280ZM342 210L482 130Q462 240 344 280Z" fill="url(#green)"/><path d="M256 96C176 96 146 160 152 236C158 330 200 400 256 400C312 400 354 330 360 236C366 160 336 96 256 96Z" fill="url(#green)"/></g>
<g filter="url(#fine)"><path d="M176 214Q214 200 242 236L236 246Q206 224 176 226ZM336 214Q298 200 270 236L276 246Q306 224 336 226Z" fill="#26311a"/><path d="M186 244Q212 226 236 250Q212 266 186 244ZM326 244Q300 226 276 250Q300 266 326 244Z" fill="#ffd94a"/><circle cx="214" cy="246" r="7" fill="#1a1206"/><circle cx="298" cy="246" r="7" fill="#1a1206"/>
<path d="M248 244L232 304Q256 326 280 304L264 244Z" fill="#8da24d"/><path d="M196 334Q256 366 316 334Q300 378 256 380Q212 378 196 334Z" fill="#2a120f"/><path d="M212 342L220 364 230 348ZM300 342L292 364 282 348Z" fill="#f4ecd0"/></g></g>
<circle cx="256" cy="256" r="238" fill="none" stroke="url(#rim2)" stroke-width="34"/><circle cx="256" cy="256" r="221" fill="none" stroke="#14171b" stroke-width="3"/>`;
const WOLF = `${SKINS}<g filter="url(#brush)"><path d="M120 200L84 150 96 96 128 118Q150 92 180 104L196 66 220 118Q262 150 330 150Q440 136 520 168Q570 176 622 130Q640 190 580 224Q556 236 540 232L556 300 540 388H504L510 320 470 262Q400 290 318 272L300 388H262L264 290 232 272 226 388H190L186 262Q150 226 142 210L60 222 34 196Z" fill="url(#fur)"/><path d="M300 388H330L344 270 318 268ZM470 262L462 330 470 388H504L510 320Z" fill="#2b3038"/></g>
<g filter="url(#fine)"><path d="M100 150Q112 140 126 152Q112 160 100 150Z" fill="#ffcf4a"/><circle cx="40" cy="196" r="9" fill="#14161a"/><path d="M58 212L128 200" stroke="#14161a" stroke-width="5"/><path d="M70 212L76 224 84 210Z" fill="#fff"/></g>`;
const SPIDER = `${SKINS}<g filter="url(#fine)"><g fill="none" stroke="#2a1526" stroke-width="17" stroke-linejoin="round">${[1, -1].map((d) => [[150, 60], [200, 130], [320, 400], [380, 470]].map(([knee, foot], i) => `<path d="M${256 + d * 30} ${226 + i * 16}L${256 + d * (120 + (i % 3) * 14)} ${knee}L${256 + d * 222} ${foot}"/>`).join('')).join('')}</g></g>
<g filter="url(#brush)"><ellipse cx="256" cy="340" rx="92" ry="112" fill="url(#shell)"/><ellipse cx="256" cy="210" rx="58" ry="54" fill="url(#shell)"/><path d="M256 270L286 340 256 410 226 340Z" fill="#e2b04a"/></g><g fill="#ff6a5c">${[[232, 180], [250, 172], [264, 172], [280, 180]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6"/>`).join('')}</g>`;
const CHEST = `${SKINS}<g filter="url(#fine)"><path d="M40 170Q40 50 130 40H390Q480 50 480 170Z" fill="url(#wood)"/><path d="M40 176H480V372H40Z" fill="url(#wood)"/><path d="M40 166H480V190H40ZM92 44H132V372H92ZM388 44H428V372H388Z" fill="url(#brass)"/><rect x="226" y="150" width="68" height="84" rx="10" fill="url(#brass)"/><circle cx="260" cy="186" r="11" fill="#22140a"/><path d="M254 190H266L270 216H250Z" fill="#22140a"/></g>`;
const GUARD = `${SKINS}<g filter="url(#fine)"><path d="M338 20L356 90 346 118H330L320 90Z" fill="url(#plate)"/><path d="M332 110H345L352 1010H338Z" fill="url(#wood)"/>
<path d="M128 470L110 980H190L206 620 230 980H306L286 470Z" fill="url(#blue)"/><path d="M104 940H194V1004H84ZM226 940H308L326 1004H226Z" fill="#2a1c12"/><path d="M112 330Q206 290 300 330L304 560Q206 600 108 560Z" fill="url(#plate)"/><path d="M206 310V578" stroke="#3b434c" stroke-width="5"/><path d="M108 540Q206 576 304 540V572Q206 608 108 572Z" fill="#4a2f1c"/>
<path d="M112 332Q66 350 64 440L70 590 108 590 122 450ZM300 332Q344 350 350 420L352 520 316 524 292 440Z" fill="url(#plate)"/><circle cx="88" cy="606" r="22" fill="#d09a72"/><circle cx="338" cy="536" r="22" fill="#d09a72"/></g>
<g filter="url(#fine)"><path d="M206 170C160 170 146 212 152 256C158 304 180 326 206 326C232 326 254 304 260 256C266 212 252 170 206 170Z" fill="#d9a57c"/><path d="M142 236Q140 150 206 146Q272 150 270 236L250 228Q206 210 162 228Z" fill="url(#plate)"/><path d="M200 146H212V250H200Z" fill="#6c757e"/><path d="M166 250H190M222 250H246" stroke="#22170f" stroke-width="7"/><path d="M184 298Q206 308 228 298" stroke="#7a4028" stroke-width="5" fill="none"/></g>`;

/** Paints the drawing over with strokes that follow its edges, broad ones first and the fine ones only where there is detail. Runs in the page. */
function brush(ctx) {
  const { width: w, height: h } = ctx.canvas;
  const { data } = ctx.getImageData(0, 0, w, h);
  const at = (x, y) => 4 * (Math.min(h - 1, Math.max(0, y | 0)) * w + Math.min(w - 1, Math.max(0, x | 0)));
  const light = (x, y) => { const i = at(x, y); return data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11; };
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const k = (h / 512) * 0.75;
  ctx.globalCompositeOperation = 'source-atop';
  ctx.lineCap = 'round';
  for (const [thick, long, count, edge] of [[13, 34, 4200, 0], [7, 22, 15000, 5], [3.4, 13, 42000, 9], [1.8, 7, 90000, 14]]) {
    for (let n = 0; n < count * (w / h); n++) {
      const [x, y, r] = [random() * w, random() * h, Math.max(1.5, thick * 0.7 * k)];
      const [gx, gy] = [light(x + r, y) - light(x - r, y), light(x, y + r) - light(x, y - r)];
      if (Math.hypot(gx, gy) < edge) continue;
      const angle = Math.hypot(gx, gy) > 4 ? Math.atan2(gy, gx) + Math.PI / 2 : -0.5 + random() * 0.5;
      const i = at(x, y);
      if (data[i + 3] < 250) continue;
      const shift = (random() - 0.5) * (edge ? 16 : 9);
      const [dx, dy] = [(Math.cos(angle) * long * k) / 2, (Math.sin(angle) * long * k) / 2];
      ctx.strokeStyle = `rgba(${data[i] + shift},${data[i + 1] + shift},${data[i + 2] + shift * 0.8},.72)`;
      ctx.lineWidth = thick * k * (0.6 + random() * 0.6);
      ctx.beginPath();
      ctx.moveTo(x - dx, y - dy);
      ctx.quadraticCurveTo(x + (random() - 0.5) * 4 * k, y + (random() - 0.5) * 4 * k, x + dx, y + dy);
      ctx.stroke();
    }
  }
}

const PICTURES = {
  figure: [512, 512, svg(512, 512, FIGURE), 1],
  round: [512, 512, svg(512, 512, ROUND, ''), 0.5],
  owl: [512, 512, svg(512, 512, OWL), 1],
  shade: [512, 512, svg(512, 512, SHADE), 1],
  dragon: [1024, 512, svg(1024, 512, DRAGON), 1],
  captain: [512, 512, svg(512, 512, CAPTAIN, ''), 1],
  beast: [1024, 512, svg(1024, 512, BEAST, ''), 1],
  hooded: [512, 512, svg(512, 512, BUST), 1],
  goblin: [512, 512, svg(512, 512, GOBLIN, ''), 0.625],
  guard: [420, 1024, svg(420, 1024, GUARD, ''), 0.7],
  wolf: [660, 420, svg(660, 420, WOLF, ''), 0.8],
  spider: [512, 512, svg(512, 512, SPIDER, ''), 0.625],
  chest: [520, 400, svg(520, 400, CHEST, ''), 0.625],
};
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const page = await browser.newPage();
await page.addScriptTag({ content: brush.toString() });
for (const [name, [w, h, source, scale]] of Object.entries(PICTURES)) {
  const data = await page.evaluate(async ({ w, h, source, scale }) => {
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: w * scale, height: h * scale });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    brush(ctx);
    return canvas.toDataURL('image/webp', 0.86);
  }, { w, h, source, scale });
  writeFileSync(new URL(`${name}.webp`, import.meta.url), Buffer.from(data.split(',')[1], 'base64'));
}
await browser.close();
