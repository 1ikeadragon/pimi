import {
  BUTTON_CLASS_NAME,
  PRESS_CLASS_NAME,
  SELECTED_CLASS_NAME,
  SOLID_BUTTON_CLASS_NAME,
} from "@/styles/motion";
import type { Skin } from "@/styles/skin";

// The parts of a skin that are cheaper as one root-level rule than as a change in every
// component: the chat and heading fonts, icon line ends, pixel-crisp text, stepped or instant
// transitions, the block caret, the scanline overlay, and the button and selected-row treatments. `data-skin` on <html> selects them.
const STYLE_ID = "pimi-skin";
const ROOTS = ":is(#root, #overlay-root)";
const NOT_MONO = ":not([data-pmono]):not([data-pmono] *)";
// Lucide glyphs all share this view box; charts and diagrams do not.
const ICON = 'svg[viewBox="0 0 24 24"]';

// A 2px stair cut out of each corner: the 8-bit frame.
const STEPPED =
  "polygon(0 2px,2px 2px,2px 0,calc(100% - 2px) 0,calc(100% - 2px) 2px,100% 2px,100% calc(100% - 2px),calc(100% - 2px) calc(100% - 2px),calc(100% - 2px) 100%,2px 100%,2px calc(100% - 2px),0 calc(100% - 2px))";

const RULES = `
${ROOTS} [data-pcontent] *${NOT_MONO}{font-family:var(--pimi-content-font);}
${ROOTS} [data-pcontent] :is(h1,h2,h3,h4,[role="heading"])${NOT_MONO},
${ROOTS} [data-pcontent] :is(h1,h2,h3,h4,[role="heading"]) *${NOT_MONO},
${ROOTS} [data-pheading]${NOT_MONO},
${ROOTS} [data-pheading] *${NOT_MONO}{font-family:var(--pimi-heading-font);}

:root:is([data-skin="pixel"],[data-skin="terminal"]) ${ROOTS} ${ICON},
:root:is([data-skin="pixel"],[data-skin="terminal"]) ${ROOTS} ${ICON} *{stroke-linecap:square;stroke-linejoin:miter;}

:root[data-skin="pixel"] ${ROOTS} *${NOT_MONO}{-webkit-font-smoothing:none;font-synthesis:none;}
:root[data-skin="pixel"] ${ROOTS} [data-pcontent] *{-webkit-font-smoothing:auto;}
:root[data-skin="pixel"] ${ROOTS} *{transition-timing-function:steps(3,end) !important;}
:root[data-skin="pixel"] ${ROOTS} [data-pcontent] :is(h1,h2,h3,h4,[role="heading"]){text-transform:uppercase;letter-spacing:1px;}

:root[data-skin="terminal"] ${ROOTS} *{transition-duration:0s !important;}
:root:is([data-skin="pixel"],[data-skin="terminal"]) :is(input,textarea,[contenteditable]){caret-shape:block;}

:root[data-skin="terminal"] body::after{content:"";position:fixed;inset:0;z-index:2147483646;pointer-events:none;
  background:repeating-linear-gradient(0deg,rgba(0,0,0,.08) 0 1px,transparent 1px 3px);}
@media (prefers-contrast: more){:root[data-skin="terminal"] body::after{display:none;}}

:root[data-skin="pixel"] .${BUTTON_CLASS_NAME}{clip-path:${STEPPED};}
:root[data-skin="pixel"] .${BUTTON_CLASS_NAME}.${SOLID_BUTTON_CLASS_NAME}{box-shadow:inset -2px -2px 0 rgba(0,0,0,.3),inset 2px 2px 0 rgba(255,255,255,.22);}
:root[data-skin="pixel"] .${PRESS_CLASS_NAME}:focus-visible{outline-offset:-4px;}

:root[data-skin="terminal"] .${BUTTON_CLASS_NAME}:not(.${SOLID_BUTTON_CLASS_NAME}):has(> [dir="auto"]){border-color:transparent !important;}
:root[data-skin="terminal"] .${BUTTON_CLASS_NAME}:has(> [dir="auto"])::before{content:"[";color:var(--colors-foreground-muted);}
:root[data-skin="terminal"] .${BUTTON_CLASS_NAME}:has(> [dir="auto"])::after{content:"]";color:var(--colors-foreground-muted);}
:root[data-skin="terminal"] .${BUTTON_CLASS_NAME}.${SOLID_BUTTON_CLASS_NAME}::before,
:root[data-skin="terminal"] .${BUTTON_CLASS_NAME}.${SOLID_BUTTON_CLASS_NAME}::after{color:inherit;}

:root[data-skin="pixel"] .${SELECTED_CLASS_NAME}{background-color:var(--colors-foreground) !important;}
:root[data-skin="pixel"] .${SELECTED_CLASS_NAME} *{color:var(--colors-surface0) !important;}
:root[data-skin="pixel"] .${SELECTED_CLASS_NAME} :is(${ICON},${ICON} [stroke]:not([stroke="none"])){stroke:var(--colors-surface0) !important;}
:root[data-skin="pixel"] .${SELECTED_CLASS_NAME} stop{stop-color:var(--colors-foreground) !important;}
:root[data-skin="terminal"] .${SELECTED_CLASS_NAME} stop{stop-color:var(--colors-accent) !important;}
:root[data-skin="paper"] .${SELECTED_CLASS_NAME} stop{stop-color:var(--colors-surface-sidebar) !important;}
:root[data-skin="terminal"] .${SELECTED_CLASS_NAME}{background-color:var(--colors-accent) !important;}
:root[data-skin="terminal"] .${SELECTED_CLASS_NAME} *{color:var(--colors-accent-foreground) !important;}
:root[data-skin="terminal"] .${SELECTED_CLASS_NAME} :is(${ICON},${ICON} [stroke]:not([stroke="none"])){stroke:var(--colors-accent-foreground) !important;}
:root[data-skin="paper"] .${SELECTED_CLASS_NAME}{background-color:transparent !important;box-shadow:inset 0 -1px 0 var(--colors-foreground);}
`;

function cssValue(value: string): string {
  return value
    .replace(/[<>{}();]/g, "")
    .replace(/[\r\n]/g, " ")
    .trim();
}

export function applyRootSkin(
  skin: Skin,
  fonts: { ui: string; content: string; heading: string },
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.skin = skin.id;
  root.style.setProperty("--pimi-content-font", cssValue(fonts.content));
  root.style.setProperty("--pimi-heading-font", cssValue(fonts.heading));
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = RULES;
  document.head.appendChild(style);
}
