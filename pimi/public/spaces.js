// Pimi. PolyForm-Noncommercial-1.0.0.
import {
  CONNECTABLE,
  PAD,
  SHAPES,
  bounds,
  connectorEnds,
  connectorHandles,
  contentBounds,
  createIconPreviewSvg,
  createSvg,
  distanceToShapeEdge,
  edge,
  elementIntersectsRect,
  elementNode,
  hitElement,
  indexElements,
  quickConnectPorts,
  rasterize,
  renderDrawing,
  resizeHandles,
  shapeAt,
  textBox,
} from "./spaces-drawing.js";
import { renderScannablePaper } from "./spaces-scannable.js";
import { SPACES_ICON_BY_ID, SPACES_ICON_CATEGORIES, SPACES_ICONS } from "./spaces-icons.js";

const imageTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_PDF_BYTES = 24 * 1024 * 1024;
const STATUS_LABELS = { "to-read": "To Read", reading: "Reading", done: "Done" };
const STATUS_ORDER = ["to-read", "reading", "done"];

function isPdfFile(file) {
  return (
    file.type === "application/pdf" ||
    (typeof file.name === "string" && file.name.toLowerCase().endsWith(".pdf"))
  );
}

function pdfInput(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("error", () => reject(new Error("Couldn’t read the PDF file.")), {
      once: true,
    });
    reader.addEventListener(
      "load",
      () => {
        resolve({
          action: "add-pdf",
          filename: file.name || "paper.pdf",
          data: reader.result.split(",", 2)[1],
        });
      },
      { once: true },
    );
    reader.readAsDataURL(file);
  });
}

function pdfUrl(id) {
  return "/api/spaces/pdf?id=" + encodeURIComponent(id);
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return Math.max(1, Math.round(bytes / 1024)) + " KB";
}

function imageInput(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("error", () => reject(new Error("Couldn’t read the pasted image.")), {
      once: true,
    });
    reader.addEventListener(
      "load",
      () => {
        resolve({ action: "add-image", mime: file.type, data: reader.result.split(",", 2)[1] });
      },
      { once: true },
    );
    reader.readAsDataURL(file);
  });
}

function imageUrl(id, version) {
  const base = "/api/spaces/image?id=" + encodeURIComponent(id);
  return version ? base + "&v=" + encodeURIComponent(version) : base;
}

function inlineEmbed(url) {
  if (typeof url !== "string") return null;
  if (/^https:\/\/www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}$/.test(url)) {
    return { kind: "youtube", name: "YouTube", title: "YouTube video player", icon: "video", url };
  }
  if (
    /^https:\/\/platform\.twitter\.com\/embed\/Tweet\.html\?id=[1-9]\d{0,19}&dnt=true$/.test(url)
  ) {
    return { kind: "x", name: "X", title: "X post", icon: "link", url };
  }
  if (
    /^https:\/\/arxiv\.org\/html\/(?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z][a-z-]*(?:\.[A-Z]{2})?\/\d{2}(?:0[1-9]|1[0-2])\d{3})(?:v[1-9]\d*)?$/.test(
      url,
    )
  ) {
    return { kind: "arxiv", name: "arXiv", title: "arXiv paper", icon: "paper", url };
  }
  return null;
}

// A paper is shown as the arXiv HTML itself; its scraped abstract page text would repeat it.
function isPaper(item) {
  return item?.kind === "link" && inlineEmbed(item.embedUrl)?.kind === "arxiv";
}

function isPdf(item) {
  return item?.kind === "pdf";
}

function isReadablePaper(item) {
  return isPdf(item) || isPaper(item);
}

function supportsScannable(item) {
  return isPdf(item) || item?.kind === "link";
}

function linkDisplayTitle(item) {
  if (item.preview?.title) return item.preview.title;
  const embed = inlineEmbed(item.embedUrl);
  if (embed?.name) return embed.name;
  const url = URL.parse(item.url);
  return (url ? githubRepository(url) || url.host : null) || item.url;
}

function itemDisplayTitle(item) {
  if (!item) return "Untitled";
  if (item.meta?.title) return item.meta.title;
  switch (item.kind) {
    case "pdf":
      return item.title || item.filename || "PDF Paper";
    case "link":
      return linkDisplayTitle(item);
    case "note":
      return item.text.split(/\r?\n/, 1)[0].trim().slice(0, 96) || "Note";
    case "drawing":
      return (item.outline || "").split(/\r?\n/, 1)[0].trim().slice(0, 96) || "Diagram";
    default:
      return "Image";
  }
}

function githubRepository(url) {
  if (url.origin !== "https://github.com" || url.username || url.password) return null;
  const match = /^\/([A-Za-z\d][A-Za-z\d-]{0,38})\/([\w.-]{1,100})\/?$/.exec(url.pathname);
  return match ? `${match[1]}/${match[2]}` : null;
}

const tenth = (value) => Math.round(value * 10) / 10;
const DRAW_TOOLS = new Set(["pen", "rect", "ellipse", "diamond", "icon", "arrow", "line", "text"]);
const MAX_ELEMENTS = 2000;
const MAX_POINTS = 5000;
// A stroke started close to a drawing joins it, so nearby marks stay one diagram without
// trapping unrelated diagrams drawn further away (cross-frame arrows merge frames automatically).
const JOIN_DISTANCE = 80;
const SNAP_MARGIN = 14;
const GUIDE_TOLERANCE = 6;
const HISTORY = 200;

// A connector attached to shapes keeps the ends it shows now and lets go of them.
function freeze(connector, byId) {
  const [a, b] = connectorEnds(connector, byId);
  connector.x = tenth(a.x);
  connector.y = tenth(a.y);
  connector.points = [
    [0, 0],
    [tenth(b.x - a.x), tenth(b.y - a.y)],
  ];
  delete connector.start;
  delete connector.end;
  delete connector.startPort;
  delete connector.endPort;
}

// Detaches only one end ("start" or "end") of a connector while keeping the opposite end coupled.
function freezeEnd(connector, which, byId) {
  const [a, b] = connectorEnds(connector, byId);
  connector.x = tenth(a.x);
  connector.y = tenth(a.y);
  connector.points = [
    [0, 0],
    [tenth(b.x - a.x), tenth(b.y - a.y)],
  ];
  delete connector[which];
  delete connector[which === "start" ? "startPort" : "endPort"];
}

// Clones a list of elements with fresh ids and remapped internal connector bindings.
// Pass `allElements` (e.g. `state.elements`) so connectors attached to unselected shapes freeze at
// their exact current visual endpoints rather than stale stored points.
function cloneElements(list, dx = 0, dy = 0, allElements = list) {
  const idMap = new Map();
  const origByNewId = new Map();
  const copies = list.map((entry) => {
    const copy = structuredClone(entry);
    const nextId = crypto.randomUUID();
    idMap.set(entry.id, nextId);
    origByNewId.set(nextId, entry);
    copy.id = nextId;
    copy.x = tenth(copy.x + dx);
    copy.y = tenth(copy.y + dy);
    return copy;
  });
  const byOldId = indexElements(allElements);
  for (const copy of copies) {
    const dropStart = Boolean(copy.start && !idMap.has(copy.start));
    const dropEnd = Boolean(copy.end && !idMap.has(copy.end));
    if (dropStart || dropEnd) {
      const orig = origByNewId.get(copy.id);
      if (orig) {
        const [a, b] = connectorEnds(orig, byOldId);
        copy.x = tenth(a.x + dx);
        copy.y = tenth(a.y + dy);
        copy.points = [
          [0, 0],
          [tenth(b.x - a.x), tenth(b.y - a.y)],
        ];
      }
      if (dropStart) {
        delete copy.start;
        delete copy.startPort;
      }
      if (dropEnd) {
        delete copy.end;
        delete copy.endPort;
      }
    }
    if (copy.start && idMap.has(copy.start)) copy.start = idMap.get(copy.start);
    if (copy.end && idMap.has(copy.end)) copy.end = idMap.get(copy.end);
  }
  return copies;
}

export function createSpacesView({ $, api, button, element, message }) {
  const section = $("spaces");
  const world = $("spaces-items");
  const viewport = $("spaces-viewport");
  const searchInput = $("spaces-search");
  const editor = $("spaces-card-dialog");
  const reactRoot = $("spaces-reader-react-root");
  const cardForm = $("spaces-card-form");
  const confirmation = $("spaces-remove-dialog");
  const preview = $("spaces-card-image");
  const reader = $("spaces-paper-reader");
  const paperUnavailable = $("spaces-paper-unavailable");
  const libraryPanel = $("spaces-library");
  const scannableReader = $("spaces-scannable-reader");
  const scannableLoading = $("spaces-scannable-loading");
  const paperStage = $("spaces-paper-stage");
  const paperOriginalPane = $("spaces-paper-original-pane");
  const scannablePane = $("spaces-scannable-pane");
  const readerModes = $("spaces-reader-modes");
  const readerWorkspace = $("spaces-reader-workspace");
  const notesDrawer = $("spaces-notes-drawer");
  const titleInput = $("spaces-card-title-input");
  const statusSelect = $("spaces-card-status-select");
  const noteTextarea = $("spaces-card-note");
  const tagInput = $("spaces-card-tag-input");
  const tagsContainer = $("spaces-card-tags");
  const autoTagToggle = $("spaces-autotag-toggle");
  const colors = $("spaces-colors");
  const marqueeNode = $("spaces-marquee");
  const zoomResetButton = $("spaces-zoom-reset");
  const contextDivider = $("spaces-context-divider");
  const swapIconBtn = $("spaces-action-swap-icon");
  const connectBtn = $("spaces-action-connect");
  const mergeBtn = $("spaces-action-merge");
  const unlinkBtn = $("spaces-action-unlink");
  const detachBtn = $("spaces-action-detach");
  const duplicateBtn = $("spaces-action-duplicate");
  const iconPicker = $("spaces-icon-picker");
  const iconPickerTitle = $("spaces-icon-picker-title");
  const iconPickerClose = $("spaces-icon-picker-close");
  const iconSearchInput = $("spaces-icon-search");
  const iconCatsEl = $("spaces-icon-cats");
  const iconGridEl = $("spaces-icon-grid");
  const iconPickerHint = $("spaces-icon-picker-hint");
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
  let current;
  let pendingRemovalIds = null;
  let active = false;
  let busy = false;
  let mutating = false;
  let ready = false;
  let searchTimer;
  let searchGeneration = 0;
  let searchPending = false;
  let copyTimer;
  let feedback;
  let syncTimer = 0;
  const sources = new WeakMap();
  const signatures = new WeakMap();
  const unavailablePapers = new Set();
  const items = new Map();
  const paperTextCache = new Map();

  // Library + Paper Reader state
  const VIEW_MODE_KEY = "pimi.spaces.viewMode";
  const READER_MODE_KEY = "pimi.spaces.readerMode";
  const SCAN_PREFS_KEY = "pimi.spaces.scanPrefs";
  let viewMode = localStorage.getItem(VIEW_MODE_KEY) === "library" ? "library" : "canvas";
  let readerMode = localStorage.getItem(READER_MODE_KEY) || "original";
  if (!["original", "split", "scannable"].includes(readerMode)) readerMode = "original";
  let scanPrefs = (() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SCAN_PREFS_KEY));
      const tint = ["theme", "paper", "sage", "slate"].includes(saved?.paperTint)
        ? saved.paperTint
        : "theme";
      return {
        focusMode: Boolean(saved?.focusMode),
        foldClauses: saved?.foldClauses !== false,
        fontScale: Number.isFinite(saved?.fontScale)
          ? Math.min(1.4, Math.max(0.84, saved.fontScale))
          : 1,
        paperTint: tint,
      };
    } catch {
      return { focusMode: false, foldClauses: true, fontScale: 1, paperTint: "theme" };
    }
  })();
  let notesDrawerOpen = false;
  let spacesSettings = { autoTag: true };
  let libFilter = { kind: "all", status: null, tag: null, sort: "recent" };
  let noteSaveTimer = 0;
  let noteDirtyId = null;
  let paperLoadGeneration = 0;
  let reactPaperLoading = false;
  let reactReaderError = "";

  // The canvas. A world point p shows at p * zoom + pan inside the viewport. Card positions are
  // world points of a card's top-left corner; the page holds the latest copy of each.
  const CARD_WIDTH = 260;
  // A resized card's width; the server holds the same bounds.
  const MIN_CARD_WIDTH = 160;
  const MAX_CARD_WIDTH = 1600;
  const GAP = 24;
  const MIN_ZOOM = 0.1;
  const MAX_ZOOM = 3;
  const LIMIT = 1_000_000;
  const VIEW_KEY = "pimi.spaces.view";
  const positions = new Map();
  const savingPositions = new Set();
  let view = readView();
  let tool = "select";
  let spaceHeld = false;
  let topLayer = 1;
  let pointer = null;
  let gesture = null;
  let justDragged = false;
  let viewSaveTimer;
  let viewRaf = 0;
  let viewAnimRaf = 0;
  let lastZoomText = "";
  let listGeneration = 0;
  let lastRevision = null;
  let matches = null;
  let matchCursor = -1;

  // Drawings. Each drawing card is a frame that grows around what is drawn in it; its state is
  // keyed by the card node. Undo covers drawing edits across frames, newest last.
  const frames = new WeakMap();
  const stickies = new WeakMap();
  const undoStack = [];
  const redoStack = [];
  let selectedCard = null;
  const selectedCards = new Set();
  let selectedFrame = null;
  let currentColor = "ink";
  let activeIconId = "aws:lambda";
  let iconCategory = "all";
  let iconQuery = "";
  let iconSwapMode = false;
  let snapHighlightFrame = null;
  const pendingRenders = new Set();
  let renderRaf = 0;

  function readView() {
    try {
      const saved = JSON.parse(localStorage.getItem(VIEW_KEY));
      if ([saved?.x, saved?.y, saved?.z].every(Number.isFinite))
        return { x: saved.x, y: saved.y, z: saved.z, saved: true };
    } catch {
      // Storage can be unavailable; the canvas fits its cards instead.
    }
    return { x: 0, y: 0, z: 1, saved: false };
  }

  function cancelViewAnimation() {
    if (viewAnimRaf) {
      cancelAnimationFrame(viewAnimRaf);
      viewAnimRaf = 0;
    }
  }

  function applyViewImmediate() {
    world.style.transform = `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.z})`;
    // Far out the dots would merge into a wash; skip to every second, fourth, ... dot.
    let dot = 17 * view.z;
    while (dot < 10) dot *= 2;
    viewport.style.setProperty("--spaces-dot", dot + "px");
    viewport.style.backgroundPosition = `${view.x}px ${view.y}px`;
    const zoomText = Math.round(view.z * 100) + "%";
    if (zoomText !== lastZoomText) {
      lastZoomText = zoomText;
      zoomResetButton.textContent = zoomText;
    }
    clearTimeout(viewSaveTimer);
    viewSaveTimer = setTimeout(() => {
      try {
        localStorage.setItem(VIEW_KEY, JSON.stringify({ x: view.x, y: view.y, z: view.z }));
      } catch {
        // The view resets next time; nothing else depends on it.
      }
    }, 300);
  }

  function applyView() {
    if (viewRaf) return;
    viewRaf = requestAnimationFrame(() => {
      viewRaf = 0;
      applyViewImmediate();
    });
  }

  function animateViewTo(target, duration = 170) {
    cancelViewAnimation();
    const start = { x: view.x, y: view.y, z: view.z };
    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      const ease = 1 - Math.pow(1 - p, 3);
      view.x = start.x + (target.x - start.x) * ease;
      view.y = start.y + (target.y - start.y) * ease;
      view.z = start.z + (target.z - start.z) * ease;
      view.saved = true;
      applyViewImmediate();
      if (p < 1) viewAnimRaf = requestAnimationFrame(tick);
      else viewAnimRaf = 0;
    };
    viewAnimRaf = requestAnimationFrame(tick);
  }

  function toWorld(clientX, clientY) {
    const box = viewport.getBoundingClientRect();
    return { x: (clientX - box.left - view.x) / view.z, y: (clientY - box.top - view.y) / view.z };
  }

  function viewCenter() {
    const box = viewport.getBoundingClientRect();
    return toWorld(box.left + box.width / 2, box.top + box.height / 2);
  }

  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  // Where a new card goes so that its top middle sits near `point`.
  function cardSpot(point, offset = 0) {
    return {
      x: Math.round(clamp(point.x - CARD_WIDTH / 2 + offset, -LIMIT, LIMIT)),
      y: Math.round(clamp(point.y - 40 + offset, -LIMIT, LIMIT)),
    };
  }

  function zoomTo(next, clientX, clientY, smooth = false) {
    const box = viewport.getBoundingClientRect();
    const sx = (clientX ?? box.left + box.width / 2) - box.left;
    const sy = (clientY ?? box.top + box.height / 2) - box.top;
    const z = clamp(next, MIN_ZOOM, MAX_ZOOM);
    const target = {
      x: sx - (sx - view.x) * (z / view.z),
      y: sy - (sy - view.y) * (z / view.z),
      z,
    };
    if (smooth) {
      animateViewTo(target);
      return;
    }
    cancelViewAnimation();
    view.x = target.x;
    view.y = target.y;
    view.z = target.z;
    applyView();
  }

  // Saved cards on the canvas. A drawing that is still being made, or one drawn empty, is not.
  function cards() {
    return [...world.querySelectorAll(":scope > .spaces-card[data-id]:not([hidden])")];
  }

  function cardBox(node) {
    const at = positions.get(node.dataset.id) ?? { x: 0, y: 0 };
    return { x: at.x, y: at.y, w: node.offsetWidth, h: node.offsetHeight };
  }

  function showBox(box, maxZoom, smooth = false) {
    const area = viewport.getBoundingClientRect();
    if (!area.width) return;
    const pad = 80;
    const z = clamp(
      Math.min((area.width - pad * 2) / box.w, (area.height - pad * 2) / box.h, maxZoom),
      MIN_ZOOM,
      MAX_ZOOM,
    );
    const target = {
      x: area.width / 2 - (box.x + box.w / 2) * z,
      y: area.height / 2 - (box.y + box.h / 2) * z,
      z,
    };
    if (smooth) {
      animateViewTo(target);
      return;
    }
    cancelViewAnimation();
    view = { ...target, saved: true };
    applyViewImmediate();
  }

  function fit(smooth = false) {
    const boxes = cards().map(cardBox);
    if (!boxes.length) {
      showBox({ x: 0, y: 0, w: CARD_WIDTH, h: 120 }, 1, smooth);
      return;
    }
    const x = Math.min(...boxes.map((box) => box.x));
    const y = Math.min(...boxes.map((box) => box.y));
    const right = Math.max(...boxes.map((box) => box.x + box.w));
    const bottom = Math.max(...boxes.map((box) => box.y + box.h));
    showBox({ x, y, w: right - x, h: bottom - y }, 1, smooth);
  }

  function centerOn(node, smooth = true) {
    const box = cardBox(node);
    const area = viewport.getBoundingClientRect();
    const target = {
      x: area.width / 2 - (box.x + box.w / 2) * view.z,
      y: area.height / 2 - (box.y + box.h / 2) * view.z,
      z: view.z,
    };
    if (smooth) {
      animateViewTo(target);
      return;
    }
    cancelViewAnimation();
    view.x = target.x;
    view.y = target.y;
    applyView();
  }

  function place(node, at) {
    node.style.left = at.x + "px";
    node.style.top = at.y + "px";
    const frame = frames.get(node);
    if (frame) frame.at = { ...at };
    // A drawing sizes to its content; any other card takes its resized width or the default.
    else node.style.width = at.w ? at.w + "px" : "";
  }

  function resizeHandle() {
    const handle = element("div", "spaces-resize");
    handle.setAttribute("aria-hidden", "true");
    return handle;
  }

  function lift(node) {
    node.style.zIndex = String(++topLayer);
  }

  async function savePositions(entries) {
    const ids = entries.map((entry) => entry.id);
    for (const id of ids) savingPositions.add(id);
    try {
      for (let start = 0; start < entries.length; start += 200)
        await api("spaces", { action: "layout", positions: entries.slice(start, start + 200) });
    } catch (error) {
      message("spaces-error", "Couldn’t save where the card sits: " + error.message);
    } finally {
      for (const id of ids) savingPositions.delete(id);
    }
  }

  // Cards from before the canvas, or added by an agent, have no position. They go in columns
  // under everything already placed, measured as they render, and the result is saved.
  function layoutUnplaced() {
    if (!viewport.offsetWidth) return;
    const all = cards();
    const pending = all.filter((node) => !positions.has(node.dataset.id));
    if (!pending.length) return;
    const boxes = all.filter((node) => positions.has(node.dataset.id)).map(cardBox);
    const left = boxes.length ? Math.min(...boxes.map((box) => box.x)) : 0;
    const top = boxes.length ? Math.max(...boxes.map((box) => box.y + box.h)) + GAP * 2 : 0;
    const heights = [top, top, top, top];
    const entries = [];
    for (const node of pending) {
      const column = heights.indexOf(Math.min(...heights));
      const at = { x: left + column * (CARD_WIDTH + GAP), y: heights[column] };
      // A link's page text arrives after this and makes the card taller.
      const growing =
        node.classList.contains("spaces-card-link") &&
        node.querySelector(".spaces-link-summary")?.hidden;
      heights[column] += node.offsetHeight + GAP + (growing ? 72 : 0);
      positions.set(node.dataset.id, at);
      place(node, at);
      entries.push({ id: node.dataset.id, at });
    }
    void savePositions(entries);
    if (!view.saved) fit();
  }

  function closeIconPicker() {
    iconSwapMode = false;
    iconPicker.hidden = true;
  }

  function renderIconPickerGrid() {
    const q = iconQuery.trim().toLowerCase();
    const terms = q ? q.split(/\s+/).filter(Boolean) : [];
    const list = SPACES_ICONS.filter((icon) => {
      if (iconCategory !== "all" && icon.category !== iconCategory) return false;
      if (!terms.length) return true;
      const hay = [icon.id, icon.name, icon.shortLabel, icon.category, ...icon.keywords]
        .join(" ")
        .toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
    iconGridEl.replaceChildren();
    if (!list.length) {
      const empty = element("p", "spaces-icon-empty", "No matching icons.");
      iconGridEl.append(empty);
      return;
    }
    const chosen = iconSwapMode ? selectedElement() : null;
    for (const def of list) {
      const tile = element("button", "spaces-icon-tile");
      tile.type = "button";
      tile.dataset.iconId = def.id;
      tile.title = `${def.name} (${def.id})`;
      const isSelected = iconSwapMode ? chosen?.icon === def.id : activeIconId === def.id;
      tile.setAttribute("aria-pressed", String(isSelected));
      if (def.badge) {
        tile.append(element("span", "spaces-icon-tile-badge", def.badge));
      }
      tile.append(createIconPreviewSvg(def, 28));
      tile.append(element("span", "spaces-icon-tile-label", def.shortLabel));
      tile.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || iconSwapMode) return;
        startIconDragFromPicker(event, def);
      });
      tile.addEventListener("click", () => handleIconTileClick(def));
      iconGridEl.append(tile);
    }
  }

  function renderIconPickerCategories() {
    iconCatsEl.replaceChildren();
    const cats = [
      { id: "all", shortLabel: "All", label: "All categories" },
      ...SPACES_ICON_CATEGORIES,
    ];
    for (const cat of cats) {
      const tab = element("button", "spaces-icon-cat", cat.shortLabel);
      tab.type = "button";
      tab.role = "tab";
      tab.title = cat.label;
      tab.setAttribute("aria-selected", String(iconCategory === cat.id));
      tab.addEventListener("click", () => {
        iconCategory = cat.id;
        renderIconPickerCategories();
        renderIconPickerGrid();
      });
      iconCatsEl.append(tab);
    }
  }

  function openIconPicker({ swap = false } = {}) {
    iconSwapMode = swap;
    iconPickerTitle.textContent = swap ? "Swap Architecture Icon" : "Architecture Icons";
    iconPickerHint.textContent = swap
      ? "Click an icon to update the selected shape"
      : "Click to stamp or drag onto canvas · K";
    iconPicker.hidden = false;
    renderIconPickerCategories();
    renderIconPickerGrid();
    iconSearchInput.focus({ preventScroll: true });
    iconSearchInput.select();
  }

  function stampIconAtWorldPoint(def, point) {
    if (!ready || mutating) return;
    const state = nearbyFrame(point) || newFrame(point);
    if (state.elements.length >= MAX_ELEMENTS) {
      message("spaces-error", "This drawing is full. Start a new one on an empty spot.");
      syncFrame(state);
      return;
    }
    const before = snapshot(state);
    const w = 76;
    const h = 76;
    const local = {
      x: tenth(point.x - state.at.x - w / 2),
      y: tenth(point.y - state.at.y - h / 2),
    };
    const shape = {
      id: crypto.randomUUID(),
      type: "icon",
      icon: def.id,
      x: local.x,
      y: local.y,
      w,
      h,
      color: def.defaultColor,
    };
    state.elements.push(shape);
    selectCard(state.node);
    selectElement(state, shape.id);
    finish(state, before);
  }

  function handleIconTileClick(def) {
    if (iconSwapMode) {
      const chosen = selectedElement();
      if (chosen && selectedFrame && SHAPES.has(chosen.type)) {
        const before = snapshot(selectedFrame);
        const prevDef = chosen.icon ? SPACES_ICON_BY_ID.get(chosen.icon) : null;
        chosen.type = "icon";
        chosen.icon = def.id;
        if (prevDef && chosen.text?.trim() === prevDef.shortLabel) {
          delete chosen.text;
        }
        if (!prevDef || chosen.color === prevDef.defaultColor) {
          chosen.color = def.defaultColor;
        }
        finish(selectedFrame, before);
      }
      closeIconPicker();
      return;
    }
    activeIconId = def.id;
    currentColor = def.defaultColor;
    setTool("icon");
    renderIconPickerGrid();
  }

  function startIconDragFromPicker(startEvent, def) {
    const startX = startEvent.clientX;
    const startY = startEvent.clientY;
    let dragging = false;
    let ghost = null;
    const onMove = (event) => {
      if (!dragging && Math.hypot(event.clientX - startX, event.clientY - startY) < 6) return;
      if (!dragging) {
        dragging = true;
        ghost = element("div", "spaces-icon-drag-ghost");
        ghost.append(createIconPreviewSvg(def, 32), element("span", "", def.shortLabel));
        document.body.append(ghost);
      }
      ghost.style.left = event.clientX + "px";
      ghost.style.top = event.clientY + "px";
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      ghost?.remove();
    };
    const onUp = (event) => {
      cleanup();
      if (!dragging) return;
      const rect = viewport.getBoundingClientRect();
      const insideViewport =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;
      const overPicker = event.target?.closest?.("#spaces-icon-picker");
      if (insideViewport && !overPicker) {
        activeIconId = def.id;
        currentColor = def.defaultColor;
        stampIconAtWorldPoint(def, toWorld(event.clientX, event.clientY));
        setTool("select");
      }
    };
    const onCancel = () => cleanup();
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  }

  function setTool(name) {
    tool = name;
    viewport.dataset.tool = name;
    clearSnapHighlight();
    clearHoverCursor();
    for (const control of section.querySelectorAll(".spaces-tool[data-tool]"))
      control.setAttribute("aria-pressed", String(control.dataset.tool === name));
    if (name === "icon") {
      if (iconPicker.hidden || iconSwapMode) openIconPicker({ swap: false });
    } else if (!iconSwapMode) {
      closeIconPicker();
    }
    updateColors();
  }

  function embedFrame(embed) {
    const frame = element("iframe");
    frame.title = embed.title;
    frame.setAttribute("sandbox", embed.kind === "arxiv" ? "" : "allow-scripts allow-same-origin");
    frame.setAttribute("credentialless", "");
    frame.setAttribute(
      "allow",
      embed.kind === "youtube" ? "autoplay 'none'; encrypted-media; fullscreen" : "autoplay 'none'",
    );
    frame.referrerPolicy = "no-referrer";
    frame.src = embed.url;
    return frame;
  }

  // X posts and arXiv papers load as soon as their card is on screen; YouTube keeps a cached
  // poster until clicked so a board of videos never starts a player. A card unloads its iframe
  // when it scrolls away or Spaces is hidden, so a view switch never leaves an embed running.
  const autoLoad = (embed) => embed.kind !== "youtube";

  function mountFrame(slot) {
    const frame = embedFrame(sources.get(slot));
    frame.tabIndex = -1;
    slot.replaceChildren(frame);
  }

  function fillPoster(slot) {
    const embed = sources.get(slot);
    if (autoLoad(embed)) {
      slot.replaceChildren();
      observer.observe(slot);
      return;
    }
    observer.unobserve(slot);
    const play = button("spaces-embed-play", "", () => {
      slot.replaceChildren(embedFrame(embed));
      observer.observe(slot);
    });
    play.setAttribute("aria-label", "Play video");
    const image = element("img");
    image.alt = "";
    image.draggable = false;
    image.loading = "lazy";
    image.decoding = "async";
    image.src = "/api/spaces/poster?v=" + embed.url.split("/").pop();
    image.addEventListener("error", () => image.remove(), { once: true });
    play.append(image);
    const glyph = element("span", "spaces-embed-glyph");
    glyph.append($("spaces-video-icon").content.cloneNode(true));
    play.append(glyph);
    slot.replaceChildren(play);
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting, intersectionRatio } of entries) {
        const visible = isIntersecting && intersectionRatio > 0;
        const hasFrame = Boolean(target.querySelector("iframe"));
        if (!visible && hasFrame) fillPoster(target);
        else if (visible && !hasFrame && autoLoad(sources.get(target))) {
          if (active && !document.hidden && target.isConnected && !target.hidden)
            mountFrame(target);
        }
      }
    },
    { threshold: 0.01 },
  );

  function updateEmbedVisibility() {
    if (!active || document.hidden) {
      for (const frame of world.querySelectorAll(".spaces-embed iframe"))
        fillPoster(frame.parentElement);
    } else {
      // Re-observing reports each visible card again, which loads its embed.
      for (const slot of world.querySelectorAll(".spaces-embed")) {
        if (autoLoad(sources.get(slot)) && !slot.hidden) {
          observer.unobserve(slot);
          observer.observe(slot);
        }
      }
    }
    updatePaperReader();
  }

  function saveScanPrefs() {
    try {
      localStorage.setItem(SCAN_PREFS_KEY, JSON.stringify(scanPrefs));
    } catch {
      // Ignore storage errors in private contexts.
    }
  }

  function applyViewMode(nextMode) {
    viewMode = nextMode === "library" ? "library" : "canvas";
    section.dataset.view = viewMode;
    libraryPanel.hidden = viewMode !== "library";
    $("spaces-mode-canvas").setAttribute("aria-selected", String(viewMode === "canvas"));
    $("spaces-mode-library").setAttribute("aria-selected", String(viewMode === "library"));
    $("spaces-subtitle").textContent =
      viewMode === "library"
        ? "Papers, PDFs, notes & tags — searchable and auto-organized."
        : "Drop PDFs, paste links, or sketch ideas.";
    try {
      localStorage.setItem(VIEW_MODE_KEY, viewMode);
    } catch {
      // Ignore storage errors.
    }
    if (viewMode === "library") {
      if (tool === "icon") setTool("select");
      else closeIconPicker();
      renderLibrary();
    } else {
      layoutUnplaced();
      updateEmbedVisibility();
    }
  }

  function effectiveReaderMode(item) {
    if (!item || !supportsScannable(item)) return "original";
    if (!isReadablePaper(item)) {
      // Plain web links don't have an embedded original PDF/arXiv iframe; use Original (link preview) or Scannable.
      return readerMode === "scannable" ? "scannable" : "original";
    }
    if (readerMode === "split" && window.innerWidth < 960) return "original";
    return readerMode;
  }

  function updateNotesDrawerVisibility() {
    notesDrawer.hidden = !notesDrawerOpen;
    readerWorkspace.classList.toggle("notes-hidden", !notesDrawerOpen);
    $("spaces-toggle-notes").setAttribute("aria-pressed", String(notesDrawerOpen));
  }

  function renderCurrentScannable(paper) {
    const prevScrollTop = scannableReader.querySelector(".indent-page")?.scrollTop ?? 0;
    renderScannablePaper(scannableReader, paper, {
      focusMode: scanPrefs.focusMode,
      foldClauses: scanPrefs.foldClauses,
      fontScale: scanPrefs.fontScale,
      paperTint: scanPrefs.paperTint,
      onToggleFocus: () => {
        scanPrefs.focusMode = !scanPrefs.focusMode;
        saveScanPrefs();
        const shell = scannableReader.querySelector(".indent-shell");
        if (shell) {
          shell.classList.toggle("indent-focus", scanPrefs.focusMode);
          shell
            .querySelector('[data-action="focus"]')
            ?.setAttribute("aria-pressed", String(scanPrefs.focusMode));
        } else {
          renderCurrentScannable(paper);
        }
      },
      onToggleFold: () => {
        scanPrefs.foldClauses = !scanPrefs.foldClauses;
        saveScanPrefs();
        renderCurrentScannable(paper);
      },
      onChangeScale: (delta) => {
        scanPrefs.fontScale =
          Math.round(clamp(scanPrefs.fontScale + delta, 0.84, 1.38) * 100) / 100;
        saveScanPrefs();
        const shell = scannableReader.querySelector(".indent-shell");
        if (shell) shell.style.setProperty("--indent-scale", String(scanPrefs.fontScale));
        else renderCurrentScannable(paper);
      },
      onChangeTint: (nextTint) => {
        scanPrefs.paperTint = nextTint;
        saveScanPrefs();
        const shell = scannableReader.querySelector(".indent-shell");
        if (shell) {
          shell.dataset.tint = nextTint;
          for (const dot of shell.querySelectorAll(".indent-tint-dot")) {
            dot.setAttribute(
              "aria-pressed",
              String(dot.classList.contains(`indent-tint-${nextTint}`)),
            );
          }
        } else {
          renderCurrentScannable(paper);
        }
      },
    });
    if (prevScrollTop > 0) {
      const nextBody = scannableReader.querySelector(".indent-page");
      if (nextBody) nextBody.scrollTop = prevScrollTop;
    }
  }

  function usesReactReader(item) {
    return Boolean(
      window.PimiPaperReader &&
      item &&
      (isReadablePaper(item) || item.kind === "link" || item.kind === "note"),
    );
  }

  function formatCardMeta(item) {
    if (!item) return "";
    if (item.kind === "pdf") {
      const parts = ["PDF", `${item.pageCount} ${item.pageCount === 1 ? "page" : "pages"}`];
      const size = formatFileSize(item.sizeBytes);
      if (size) parts.push(size);
      return parts.join(" · ");
    }
    if (item.kind === "link") {
      const url = URL.parse(item.url);
      return isPaper(item) ? "arXiv paper" : (url?.host ?? "");
    }
    if (item.kind === "drawing") return `Diagram · ${item.elements.length} elements`;
    if (item.kind === "note") return "Note";
    if (item.kind === "image") return "Image";
    return "";
  }

  function toReactReaderItem(item) {
    return {
      id: item.id,
      kind: item.kind,
      title: item.meta?.title ?? "",
      filename: item.filename,
      text: item.text,
      excerpt: item.excerpt || item.preview?.text || "",
      url: item.url,
      embedUrl: item.embedUrl,
      pageCount: item.pageCount,
      bytes: item.sizeBytes,
      tags: item.meta?.tags ?? [],
      readingStatus: item.meta?.readingStatus ?? null,
      note: item.meta?.note ?? "",
      highlights: item.meta?.highlights ?? [],
    };
  }

  function reactReaderHandlers() {
    return {
      onModeChange: (nextMode) => {
        readerMode = nextMode;
        try {
          localStorage.setItem(READER_MODE_KEY, readerMode);
        } catch {
          // Ignore storage errors.
        }
        if (current && supportsScannable(current) && !paperTextCache.has(current.id)) {
          void ensureScannableLoaded(current);
        }
      },
      onToggleNotesDrawer: (open) => {
        notesDrawerOpen = open;
      },
      onUpdateScanPrefs: (patch) => {
        scanPrefs = { ...scanPrefs, ...patch };
        saveScanPrefs();
      },
      onSaveTitle: async (title) => {
        await saveCurrentMeta({ title });
      },
      onSaveStatus: async (status) => {
        await saveCurrentMeta({ readingStatus: status || null });
      },
      onAddTag: async (tag) => {
        if (!current) return;
        const normalized = tag.toLowerCase().replace(/^#/, "").trim();
        if (!normalized) return;
        const existing = current.meta?.tags ?? [];
        if (existing.includes(normalized)) return;
        await saveCurrentMeta({ tags: [...existing, normalized] });
      },
      onRemoveTag: async (tag) => {
        if (!current) return;
        const existing = current.meta?.tags ?? [];
        await saveCurrentMeta({ tags: existing.filter((t) => t !== tag) });
      },
      onAutoTag: async () => {
        if (!current) return;
        const id = current.id;
        try {
          reactReaderError = "";
          const { item: updated } = await api("spaces", { action: "auto-tag", id });
          applyUpdatedItem(updated);
          message("spaces-status", "Tags updated.");
        } catch (error) {
          reactReaderError = error.message;
          mountReactReader(current);
        }
      },
      onSaveNote: async (note) => {
        await saveCurrentMeta({ note }, { silent: true });
      },
      onSaveHighlights: async (highlights) => {
        await saveCurrentMeta({ highlights }, { silent: true });
      },
      onAskAgent: async (prompt) => {
        if (window.pimiWorkspace?.askAgent) {
          window.pimiWorkspace.askAgent(prompt);
          return;
        }
        await navigator.clipboard.writeText(prompt);
        message("spaces-status", "Copied passage for Agent.");
      },
      onCopyReference: async () => {
        if (!current) return;
        const text = "space:" + current.id;
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
      },
      onOpenExternal: (url) => {
        if (!url) return;
        if (window.pimiWorkspace?.openSpaceLink) {
          window.pimiWorkspace.openSpaceLink(url);
          return;
        }
        window.open(url, "_blank", "noopener,noreferrer");
      },
      onRemove: () => {
        confirmRemoval();
      },
      onClose: () => {
        dismissCard();
      },
    };
  }

  function mountReactReader(item) {
    if (!item || !usesReactReader(item) || !editor.open) return;
    const embed = item.kind === "link" ? inlineEmbed(item.embedUrl) : null;
    const arxivUrl =
      embed?.kind === "arxiv" && !unavailablePapers.has(embed.url) ? embed.url : null;
    window.PimiPaperReader.mount(reactRoot, {
      item: toReactReaderItem(item),
      displayTitle: itemDisplayTitle(item),
      metaText: formatCardMeta(item),
      pdfUrl: isPdf(item) ? pdfUrl(item.id) : null,
      arxivUrl,
      isReadablePaper: isReadablePaper(item),
      supportsScannable: supportsScannable(item),
      initialMode: effectiveReaderMode(item),
      paper: paperTextCache.get(item.id) ?? null,
      paperLoading: reactPaperLoading,
      scanPrefs: { ...scanPrefs },
      notesDrawerOpen,
      errorText: reactReaderError,
      portalContainer: editor,
      ...reactReaderHandlers(),
    });
  }

  async function ensureScannableLoaded(item) {
    if (!item || !supportsScannable(item)) return;
    const cached = paperTextCache.get(item.id);
    if (cached) {
      reactPaperLoading = false;
      scannableLoading.hidden = true;
      if (usesReactReader(item)) mountReactReader(item);
      else renderCurrentScannable(cached);
      return;
    }
    const gen = ++paperLoadGeneration;
    reactPaperLoading = true;
    if (usesReactReader(item)) mountReactReader(item);
    else {
      scannableReader.replaceChildren();
      scannableLoading.hidden = false;
    }
    try {
      const { paper } = await api("spaces", { action: "paper-text", id: item.id });
      if (!editor.open || current?.id !== item.id || gen !== paperLoadGeneration) return;
      paperTextCache.set(item.id, paper);
      reactPaperLoading = false;
      scannableLoading.hidden = true;
      if (usesReactReader(item)) mountReactReader(item);
      else renderCurrentScannable(paper);
    } catch {
      if (!editor.open || current?.id !== item.id || gen !== paperLoadGeneration) return;
      reactPaperLoading = false;
      scannableLoading.hidden = true;
      const fallback = { title: itemDisplayTitle(item), text: "" };
      if (usesReactReader(item)) mountReactReader(item);
      else renderCurrentScannable(fallback);
    }
  }

  function syncOriginalPaperFrame(item, isOpen, showOriginal) {
    if (!isOpen || !showOriginal) {
      reader.hidden = true;
      paperUnavailable.hidden = true;
      reader.replaceChildren();
      return;
    }
    if (isPdf(item)) {
      paperUnavailable.hidden = true;
      reader.hidden = false;
      const src = pdfUrl(item.id);
      if (reader.firstElementChild?.getAttribute("src") !== src) {
        const frame = document.createElement("iframe");
        frame.src = src;
        frame.title = itemDisplayTitle(item);
        reader.replaceChildren(frame);
      }
      return;
    }
    const embed = item?.kind === "link" ? inlineEmbed(item.embedUrl) : null;
    const arxiv = embed?.kind === "arxiv" ? embed : null;
    if (!arxiv) {
      reader.hidden = true;
      paperUnavailable.hidden = true;
      reader.replaceChildren();
      return;
    }
    const unavailable = unavailablePapers.has(arxiv.url);
    paperUnavailable.hidden = !unavailable;
    reader.hidden = unavailable;
    if (unavailable) reader.replaceChildren();
    else if (reader.firstElementChild?.src !== arxiv.url) reader.replaceChildren(embedFrame(arxiv));
  }

  function updatePaperReader() {
    const item = current;
    if (usesReactReader(item) && editor.open) return;
    const isOpen = Boolean(item && active && editor.open && !document.hidden);
    const scannableCapable = supportsScannable(item);
    const mode = effectiveReaderMode(item);

    readerModes.hidden = !scannableCapable;
    const narrow = window.innerWidth < 960;
    for (const tab of readerModes.querySelectorAll("[data-reader-mode]")) {
      const tabMode = tab.dataset.readerMode;
      tab.hidden = tabMode === "split" && (!isReadablePaper(item) || narrow);
      tab.setAttribute("aria-selected", String(tabMode === mode));
    }

    const usePaperStage = scannableCapable && (isReadablePaper(item) || mode === "scannable");
    editor.classList.toggle("spaces-dialog-paper", usePaperStage);
    paperStage.hidden = !usePaperStage;
    paperStage.dataset.readerMode = mode;
    $("spaces-card-link").hidden = !(
      item?.kind === "link" &&
      !isPaper(item) &&
      mode !== "scannable"
    );

    const showOriginal = usePaperStage && (mode === "original" || mode === "split");
    const showScannable = usePaperStage && (mode === "scannable" || mode === "split");
    paperOriginalPane.hidden = !showOriginal;
    scannablePane.hidden = !showScannable;

    syncOriginalPaperFrame(item, isOpen, showOriginal);
    if (isOpen && showScannable) void ensureScannableLoaded(item);
  }

  function hasDirtyFrames() {
    for (const node of world.querySelectorAll(":scope > .spaces-frame")) {
      const state = frames.get(node);
      if (state && (state.dirty || state.writing || state.editing)) return true;
    }
    return false;
  }

  function startBackgroundSync() {
    clearInterval(syncTimer);
    syncTimer = setInterval(() => {
      if (
        !active ||
        document.hidden ||
        !ready ||
        busy ||
        mutating ||
        gesture ||
        editor.open ||
        confirmation.open ||
        hasDirtyFrames()
      ) {
        return;
      }
      void loadCards({ poll: true }).catch(() => {});
    }, 3000);
  }

  function stopBackgroundSync() {
    clearInterval(syncTimer);
    syncTimer = 0;
  }

  function resume() {
    active = true;
    layoutUnplaced();
    updateEmbedVisibility();
    startBackgroundSync();
    if (ready && !busy && !gesture && !editor.open && !hasDirtyFrames())
      void loadCards({ poll: true }).catch(() => {});
  }

  document.addEventListener("visibilitychange", updateEmbedVisibility);

  function showEmpty() {
    $("spaces-empty").hidden =
      !ready || Boolean(world.querySelector(":scope > .spaces-card:not([hidden])"));
  }

  // A background run only fetches cards; the canvas stays usable while it runs.
  function setBusy(value, background) {
    busy = value;
    mutating = value && !background;
    $("spaces-image").disabled = mutating;
    $("spaces-pdf").disabled = mutating;
    $("spaces-lib-add-pdf").disabled = mutating;
    for (const id of ["spaces-close", "spaces-remove"]) $(id).disabled = mutating;
  }

  async function run(action, errorId = "spaces-error", background = false) {
    if (background ? busy : mutating) return;
    setBusy(true, background);
    message("spaces-error", "");
    message("spaces-card-error", "");
    message("spaces-status", "");
    try {
      await action();
    } catch (error) {
      if (editor.open && current && usesReactReader(current)) {
        reactReaderError = error.message;
        mountReactReader(current);
      } else {
        message(editor.open ? errorId : "spaces-error", error.message);
      }
    } finally {
      setBusy(false);
      if (searchPending) queueSearch();
    }
  }

  async function copyReference(id, control) {
    try {
      await navigator.clipboard.writeText("space:" + id);
      control.classList.add("spaces-copied");
      control.setAttribute("aria-label", "Copied");
      clearTimeout(copyTimer);
      if (feedback) feedback.hidden = true;
      feedback = $(editor.open ? "spaces-card-copy-feedback" : "spaces-copy-feedback");
      feedback.hidden = false;
      copyTimer = setTimeout(() => {
        feedback.hidden = true;
      }, 1800);
      setTimeout(() => {
        control.classList.remove("spaces-copied");
        control.setAttribute("aria-label", "Copy reference");
      }, 1300);
    } catch {
      message(editor.open ? "spaces-card-error" : "spaces-error", "Couldn’t copy the reference.");
    }
  }

  function showLinkText(item, status = "") {
    const body = $("spaces-card-link-text");
    body.textContent = isPaper(item) ? "" : (item?.preview?.text ?? "");
    body.hidden = !body.textContent;
    const excerpt = item?.preview?.truncated ? "Preview excerpt" : status;
    message("spaces-card-link-status", isPaper(item) ? "" : excerpt);
    if (item?.preview?.title && !item.meta?.title) {
      $("spaces-card-title").textContent = item.preview.title;
      titleInput.value = item.preview.title;
    }
  }

  function showCardPreview(loaded) {
    const caption = $("space-card-" + loaded.id)?.querySelector(".spaces-link-caption");
    if (!caption || !loaded.preview) return;
    if (loaded.preview.title) caption.querySelector("strong").textContent = loaded.preview.title;
    const summary = caption.querySelector(".spaces-link-summary");
    summary.textContent = isPaper(loaded) ? "" : loaded.preview.text;
    summary.hidden = !summary.textContent;
  }

  // Saved links read their page text when Spaces loads, not only when a card is opened. The
  // host fetches a few at a time and backs off a failed page, so this asks once per card.
  const hydrating = new Set();
  async function hydratePreviews(list) {
    for (const item of list) {
      if (item.kind !== "link" || item.preview || hydrating.has(item.id)) continue;
      hydrating.add(item.id);
      try {
        const { item: loaded } = await api("spaces", { action: "preview-link", id: item.id });
        if (active) showCardPreview(loaded);
      } catch {
        // The card keeps its host name; opening it retries.
      } finally {
        hydrating.delete(item.id);
      }
    }
  }

  async function loadLinkText(item) {
    try {
      const { item: loaded } = await api("spaces", { action: "preview-link", id: item.id });
      if (!editor.open || current?.id !== item.id) return;
      current = loaded;
      showLinkText(loaded, loaded.preview ? "" : "Link text unavailable.");
      showCardPreview(loaded);
    } catch {
      if (editor.open && current?.id === item.id) showLinkText(item, "Couldn’t load link text.");
    }
  }

  function renderCardTags(item) {
    tagsContainer.replaceChildren();
    const tags = item?.meta?.tags ?? [];
    for (const tag of tags) {
      const chip = element("span", "spaces-tag-removable");
      chip.append(document.createTextNode("#" + tag));
      const del = button("spaces-tag-remove", "×", () => {
        const next = (current?.meta?.tags ?? []).filter((entry) => entry !== tag);
        void saveCurrentMeta({ tags: next });
      });
      del.setAttribute("aria-label", "Remove tag " + tag);
      chip.append(del);
      tagsContainer.append(chip);
    }
  }

  function replaceCardNode(existing, next) {
    const wasSelected = selectedCards.has(existing);
    const wasPrimary = selectedCard === existing;
    const frame = frames.get(existing);
    if (frame) forget(frame);
    const old = existing.querySelector(".spaces-embed");
    if (old) observer.unobserve(old);
    existing.replaceWith(next);
    if (wasSelected) {
      selectedCards.delete(existing);
      selectedCards.add(next);
      next.classList.add("spaces-selected");
      if (wasPrimary) selectedCard = next;
    }
  }

  function applyUpdatedItem(updated) {
    if (!updated) return;
    items.set(updated.id, updated);
    if (current?.id === updated.id) {
      current = updated;
      if (usesReactReader(updated) && editor.open) {
        mountReactReader(updated);
      } else {
        renderCardTags(updated);
        statusSelect.value = updated.meta?.readingStatus ?? "";
      }
    }
    const existing = $("space-card-" + updated.id);
    if (existing && !holdsLocalState(existing)) {
      const next = card(updated);
      signatures.set(next, signature(updated));
      const at = positions.get(updated.id) ?? updated.at;
      if (at) place(next, at);
      replaceCardNode(existing, next);
    }
    if (viewMode === "library") renderLibrary();
  }

  async function saveCurrentMeta(patch, { silent = false } = {}) {
    if (!current) return;
    const id = current.id;
    try {
      const { item } = await api("spaces", { action: "update-meta", id, ...patch });
      applyUpdatedItem(item);
      if (!silent && patch.note !== undefined && current?.id === id) {
        $("spaces-note-save-state").textContent = "Saved";
      }
    } catch (error) {
      if (current?.id === id) {
        if (editor.open && usesReactReader(current)) {
          reactReaderError = error.message;
          mountReactReader(current);
        } else {
          message("spaces-card-error", error.message);
        }
      }
    }
  }

  function flushPendingNoteSave() {
    clearTimeout(noteSaveTimer);
    noteSaveTimer = 0;
    if (!noteDirtyId || current?.id !== noteDirtyId) {
      noteDirtyId = null;
      return;
    }
    noteDirtyId = null;
    void saveCurrentMeta({ note: noteTextarea.value });
  }

  function openLinkDetails(item) {
    const link = item?.kind === "link" ? item : null;
    $("spaces-card-url").textContent = link?.url ?? "";
    const openBtn = $("spaces-open-link");
    openBtn.dataset.spaceUrl = link?.url ?? "";
    openBtn.hidden = !link;
    showLinkText(link, link && !link.preview ? "Loading link text…" : "");
    if (link && !link.preview) void loadLinkText(link);
  }

  function openCard(item) {
    flushPendingNoteSave();
    current = item;
    reactReaderError = "";
    const displayTitle = itemDisplayTitle(item);
    $("spaces-card-title").textContent = displayTitle;

    if (usesReactReader(item)) {
      cardForm.hidden = true;
      reactRoot.hidden = false;
      editor.classList.remove("spaces-dialog-paper");
      editor.classList.add("spaces-dialog-react");
      if (!editor.open) editor.showModal();
      pushCardEntry();
      mountReactReader(item);
      if (supportsScannable(item)) void ensureScannableLoaded(item);
      return;
    }

    cardForm.hidden = false;
    reactRoot.hidden = true;
    editor.classList.remove("spaces-dialog-react");
    window.PimiPaperReader?.unmount();
    const readable = isReadablePaper(item);
    editor.classList.toggle("spaces-dialog-paper", readable || supportsScannable(item));
    titleInput.value = displayTitle;
    $("spaces-card-reference").textContent = "space:" + item.id;
    $("spaces-card-subtitle-meta").textContent = formatCardMeta(item);

    statusSelect.value = item.meta?.readingStatus ?? "";
    renderCardTags(item);
    tagInput.value = "";
    noteTextarea.value = item.meta?.note ?? "";
    $("spaces-note-save-state").textContent = "";

    preview.hidden = item.kind !== "image";
    if (item.kind === "image") preview.src = imageUrl(item.id);
    else if (item.kind === "drawing") {
      preview.hidden = false;
      preview.src = imageUrl(item.id, item.updatedAt);
    } else preview.removeAttribute("src");

    const noteView = $("spaces-card-note-view");
    noteView.hidden = item.kind !== "note";
    noteView.textContent = item.kind === "note" ? item.text : "";

    updateNotesDrawerVisibility();
    message("spaces-card-error", "");
    if (!editor.open) editor.showModal();
    pushCardEntry();
    openLinkDetails(item);
    updatePaperReader();
    $("spaces-close").focus();
  }

  function referenceButton(id) {
    const copy = button(
      "button quiet glyph-button spaces-reference",
      "",
      () => void copyReference(id, copy),
    );
    copy.setAttribute("aria-label", "Copy reference");
    copy.title = "Copy reference · space:" + id;
    copy.append($("spaces-copy-icon").content.cloneNode(true));
    return copy;
  }

  function linkBody(item, node, open) {
    const url = new URL(item.url);
    const embed = inlineEmbed(item.embedUrl);
    const repository = githubRepository(url);
    const title = item.preview?.title || (embed?.name ?? repository ?? url.host);
    const badge = element("span", "spaces-link-icon");
    const icon = embed?.icon ?? (repository ? "repo" : "link");
    badge.append($(`spaces-${icon}-icon`).content.cloneNode(true));
    const caption = element("span", "spaces-link-caption");
    const summary = element(
      "span",
      "spaces-link-summary",
      embed?.kind === "arxiv" ? "" : item.preview?.text,
    );
    summary.hidden = !summary.textContent;
    caption.append(
      element("strong", "", title),
      element("span", "subtitle", repository ? "GitHub repository" : url.host + url.pathname),
      summary,
    );
    open.append(badge, caption);
    if (!embed) return;
    const slot = element("div", "spaces-embed");
    slot.dataset.embedKind = embed.kind;
    sources.set(slot, embed);
    fillPoster(slot);
    slot.hidden = unavailablePapers.has(embed.url);
    if (embed.kind !== "arxiv") {
      node.append(slot);
      return;
    }
    const peek = button("spaces-paper-peek", "", () => openCard(item));
    peek.tabIndex = -1;
    peek.setAttribute("aria-label", "Open arXiv paper");
    const previewArea = element("div", "spaces-paper-peek-area");
    previewArea.hidden = slot.hidden;
    previewArea.append(slot, peek);
    node.append(previewArea);
  }

  function stickyCard(item) {
    const node = element("article", "spaces-card spaces-card-note spaces-sticky");
    const body = element("div", "spaces-sticky-text", item?.text ?? "");
    body.tabIndex = 0;
    node.append(body);
    stickies.set(node, item ?? null);
    return node;
  }

  function pdfBody(item, open) {
    open.setAttribute("aria-label", "Open PDF paper: " + itemDisplayTitle(item));
    const head = element("div", "spaces-pdf-card-head");
    const badge = element("span", "spaces-pdf-badge");
    badge.append($("spaces-pdf-icon").content.cloneNode(true));
    badge.append(
      document.createTextNode(`PDF · ${item.pageCount} ${item.pageCount === 1 ? "p." : "pp."}`),
    );
    head.append(badge);
    if (item.meta?.readingStatus) {
      const pill = element("span", "spaces-status-pill spaces-status-" + item.meta.readingStatus);
      pill.append(
        element("span", "spaces-status-dot"),
        document.createTextNode(STATUS_LABELS[item.meta.readingStatus] || item.meta.readingStatus),
      );
      head.append(pill);
    }
    const title = element("strong", "spaces-pdf-card-title", itemDisplayTitle(item));
    const excerptText = item.meta?.note?.trim() || item.excerpt || "";
    open.append(head, title);
    if (excerptText) {
      open.append(element("span", "spaces-pdf-card-excerpt", excerptText));
    }
    const tags = item.meta?.tags ?? [];
    if (tags.length) {
      const row = element("div", "spaces-card-tag-row");
      for (const tag of tags.slice(0, 4)) {
        row.append(element("span", "spaces-tag-chip", "#" + tag));
      }
      open.append(row);
    }
  }

  function card(item) {
    items.set(item.id, item);
    let node;
    if (item.kind === "drawing") {
      const at = positions.get(item.id) ?? item.at ?? cardSpot(viewCenter());
      node = buildFrame(item.id, structuredClone(item.elements), at).node;
    } else if (item.kind === "note") {
      node = stickyCard(item);
    } else {
      node = element("article", "spaces-card spaces-card-" + item.kind);
      const open = button("spaces-card-body", "", () => openCard(item));
      if (item.kind === "image") {
        open.setAttribute("aria-label", "Open pasted image");
        const img = element("img");
        img.alt = "Pasted image";
        // The card moves by its picture too; a native image drag would take the pointer instead.
        img.draggable = false;
        img.loading = "lazy";
        img.src = imageUrl(item.id);
        open.append(img);
      } else if (item.kind === "pdf") {
        pdfBody(item, open);
      } else linkBody(item, node, open);
      node.append(open);
    }
    node.id = "space-card-" + item.id;
    node.dataset.id = item.id;
    const footer = element("div", "spaces-card-footer");
    const time = element("time", "subtitle", date.format(new Date(item.updatedAt)));
    time.dateTime = item.updatedAt;
    footer.append(time, referenceButton(item.id));
    node.append(footer);
    if (!frames.has(node)) node.append(resizeHandle());
    return node;
  }

  // A card leaves the canvas: its embed stops being watched and its drawing history goes.
  function discard(node) {
    const slot = node.querySelector(".spaces-embed");
    if (slot) observer.unobserve(slot);
    const frame = frames.get(node);
    if (frame) forget(frame);
    if (selectedCards.has(node)) {
      selectedCards.delete(node);
      node.classList.remove("spaces-selected");
      selectedCard = [...selectedCards].at(-1) ?? null;
      updateColors();
    } else if (selectedCard === node) {
      selectCard(null);
    }
    node.remove();
  }

  function removeCard(id) {
    const node = $("space-card-" + id);
    if (node) discard(node);
    items.delete(id);
    if (searchInput.value.trim()) searchPending = true;
  }

  // The position is not part of a card's content; moving a card must not rebuild it.
  function signature(item) {
    return JSON.stringify({ ...item, at: undefined });
  }

  function insert(item) {
    // A list fetched before this change would drop the new card.
    listGeneration++;
    const hasExplicitSpot = Boolean(positions.get(item.id) ?? item.at);
    const at =
      positions.get(item.id) ??
      item.at ??
      (viewMode === "canvas" && viewport.offsetWidth ? cardSpot(viewCenter()) : null);
    if (at && !item.at && !positions.has(item.id)) void savePositions([{ id: item.id, at }]);
    if (at) positions.set(item.id, at);
    removeCard(item.id);
    const node = card(item);
    signatures.set(node, signature(item));
    if (at || hasExplicitSpot) place(node, at);
    lift(node);
    world.append(node);
    showEmpty();
    if (viewMode === "library") renderLibrary();
    return node;
  }

  // ---- Drawings -------------------------------------------------------------------------

  function buildFrame(id, elements, at) {
    const node = element("article", "spaces-card spaces-frame");
    const svg = createSvg();
    node.append(svg, resizeHandle());
    const state = {
      id,
      node,
      svg,
      elements,
      at: { ...at },
      timer: 0,
      saving: Promise.resolve(),
      dirty: false,
      writing: false,
      selected: null,
      selectedSet: new Set(),
      overlay: null,
      editing: null,
    };
    frames.set(node, state);
    place(node, at);
    sizeFrame(state);
    return state;
  }

  function nearbyFrame(point) {
    let best = null;
    let bestDistance = JOIN_DISTANCE;
    // Unsaved drawings count too; they have no id yet.
    for (const node of world.querySelectorAll(":scope > .spaces-frame:not([hidden])")) {
      const state = frames.get(node);
      if (!state?.elements.length) continue;
      const dx = Math.max(state.at.x - point.x, 0, point.x - (state.at.x + node.offsetWidth));
      const dy = Math.max(state.at.y - point.y, 0, point.y - (state.at.y + node.offsetHeight));
      const distance = Math.hypot(dx, dy);
      if (distance <= bestDistance) {
        best = state;
        bestDistance = distance;
      }
    }
    return best;
  }

  function newFrame(point) {
    const at = {
      x: Math.round(clamp(point.x - PAD, -LIMIT, LIMIT)),
      y: Math.round(clamp(point.y - PAD, -LIMIT, LIMIT)),
    };
    const state = buildFrame(null, [], at);
    world.append(state.node);
    lift(state.node);
    return state;
  }

  function render(state) {
    const shown = state.editing
      ? state.elements.map((entry) => (entry.id === state.editing ? { ...entry, text: "" } : entry))
      : state.elements;
    let selection = null;
    if (!state.editing) {
      selection = state.selectedSet.size ? state.selectedSet : state.selected;
    }
    renderDrawing(state.svg, shown, selection, state.overlay ?? undefined);
  }

  function scheduleRender(state) {
    pendingRenders.add(state);
    if (renderRaf) return;
    renderRaf = requestAnimationFrame(() => {
      renderRaf = 0;
      for (const target of pendingRenders) render(target);
      pendingRenders.clear();
    });
  }

  function clearSnapHighlight() {
    if (!snapHighlightFrame) return;
    snapHighlightFrame.overlay = null;
    scheduleRender(snapHighlightFrame);
    snapHighlightFrame = null;
  }

  function setSnapHighlight(state, snapTargetId, snapPoint = null) {
    if (snapHighlightFrame && snapHighlightFrame !== state) clearSnapHighlight();
    state.overlay = snapTargetId ? { snapTargetId, snapPoint } : null;
    snapHighlightFrame = snapTargetId ? state : null;
    scheduleRender(state);
  }

  function snapMargin() {
    return clamp(SNAP_MARGIN / view.z, 8, 28);
  }

  function framesInVisualOrder() {
    const nodes = [...world.querySelectorAll(":scope > .spaces-frame:not([hidden])")];
    return nodes
      .map((node, domIndex) => ({
        state: frames.get(node),
        z: Number(node.style.zIndex) || 0,
        domIndex,
      }))
      .filter((entry) => entry.state?.elements.length)
      .sort((a, b) => b.z - a.z || b.domIndex - a.domIndex)
      .map((entry) => entry.state);
  }

  // Finds the best connectable shape under or near `worldPoint` across all frames.
  // Pass 1 checks strictly-inside hits across every frame (visual z-order, smallest enclosing shape)
  // before Pass 2 checks boundary proximity by smallest actual distance to the shape's edge.
  function findShapeInAnyFrame(worldPoint, preferredState, excludeId, margin) {
    const ordered = framesInVisualOrder();
    const states =
      preferredState && preferredState.elements.length
        ? [preferredState, ...ordered.filter((s) => s !== preferredState)]
        : ordered;

    for (const state of states) {
      const local = { x: worldPoint.x - state.at.x, y: worldPoint.y - state.at.y };
      const inside = shapeAt(state.elements, local, 0, state === preferredState ? excludeId : null);
      if (inside) return { state, shape: inside };
    }

    if (margin > 0) {
      let best = null;
      let bestDist = margin + 0.001;
      for (const state of states) {
        const local = { x: worldPoint.x - state.at.x, y: worldPoint.y - state.at.y };
        const near = shapeAt(
          state.elements,
          local,
          margin,
          state === preferredState ? excludeId : null,
        );
        if (!near) continue;
        const dist = distanceToShapeEdge(near, local);
        if (dist < bestDist) {
          bestDist = dist;
          best = { state, shape: near };
        }
      }
      return best;
    }
    return null;
  }

  // Finds a drawing element under `worldPoint` in any visible frame (respecting visual z-order).
  function findElementInAnyFrame(worldPoint, excludeState, slack) {
    for (const state of framesInVisualOrder()) {
      if (state === excludeState) continue;
      const local = { x: worldPoint.x - state.at.x, y: worldPoint.y - state.at.y };
      const hit = hitElement(state.elements, local, slack);
      if (hit) return { state, element: hit };
    }
    return null;
  }

  // Computes the exact border point on a target shape in another frame for live cross-frame previews.
  function virtualTargetEdge(state, targetState, targetShape, fromLocal) {
    const dx = targetState.at.x - state.at.x;
    const dy = targetState.at.y - state.at.y;
    const virtualShape = { ...targetShape, x: targetShape.x + dx, y: targetShape.y + dy };
    const edgeInState = edge(virtualShape, fromLocal);
    return {
      edgeInState,
      edgeInTarget: { x: edgeInState.x - dx, y: edgeInState.y - dy },
    };
  }

  // Seamlessly merges `otherState` into `targetState` (e.g. when coupling an arrow across two frames).
  function mergeFrameInto(targetState, otherState) {
    if (!otherState || otherState === targetState) return new Map();
    const dx = otherState.at.x - targetState.at.x;
    const dy = otherState.at.y - targetState.at.y;
    const existingIds = new Set(targetState.elements.map((entry) => entry.id));
    const idMap = new Map();
    const moved = otherState.elements.map((entry) => {
      const copy = structuredClone(entry);
      const nextId = existingIds.has(copy.id) ? crypto.randomUUID() : copy.id;
      idMap.set(entry.id, nextId);
      copy.id = nextId;
      copy.x = tenth(copy.x + dx);
      copy.y = tenth(copy.y + dy);
      return copy;
    });
    for (const entry of moved) {
      if (entry.start && idMap.has(entry.start)) entry.start = idMap.get(entry.start);
      if (entry.end && idMap.has(entry.end)) entry.end = idMap.get(entry.end);
    }
    if (targetState.elements.length + moved.length > MAX_ELEMENTS) return null;
    targetState.elements.push(...moved);
    otherState.elements = [];
    otherState.selected = null;
    otherState.selectedSet.clear();
    otherState.overlay = null;
    syncFrame(otherState);
    if (otherState.id) scheduleSave(otherState);
    return idMap;
  }

  function sizeFrame(state) {
    const box = contentBounds(state.elements);
    state.node.style.width = (box ? box.x + box.w + PAD : PAD * 2) + "px";
    state.node.style.height = (box ? box.y + box.h + PAD : PAD * 2) + "px";
    render(state);
  }

  // An empty frame hides until its save removes the card; undo can bring it back.
  function syncFrame(state) {
    const empty = !state.elements.length;
    state.node.hidden = empty;
    if (empty && !state.id) state.node.remove();
    if (empty && selectedCard === state.node) selectCard(null);
    if (!empty && !state.node.isConnected) {
      world.append(state.node);
      lift(state.node);
    }
    sizeFrame(state);
    showEmpty();
  }

  // Elements start PAD inside the frame; the frame moves so nothing on the canvas shifts.
  // Also synchronizes bound connectors' stored points so bounds, cloning, and detaching stay exact.
  function normalize(state) {
    const box = contentBounds(state.elements);
    if (!box) return;
    const dx = Math.round(PAD - box.x);
    const dy = Math.round(PAD - box.y);
    if (dx || dy) {
      for (const entry of state.elements) {
        entry.x = tenth(entry.x + dx);
        entry.y = tenth(entry.y + dy);
      }
      const at = { x: state.at.x - dx, y: state.at.y - dy };
      place(state.node, at);
      if (state.id) positions.set(state.id, at);
    }
    const byId = indexElements(state.elements);
    for (const entry of state.elements) {
      if ((entry.type === "arrow" || entry.type === "line") && (entry.start || entry.end)) {
        const [a, b] = connectorEnds(entry, byId);
        entry.x = tenth(a.x);
        entry.y = tenth(a.y);
        entry.points = [
          [0, 0],
          [tenth(b.x - a.x), tenth(b.y - a.y)],
        ];
      }
    }
  }

  function snapshotFrame(state) {
    return { state, elements: structuredClone(state.elements), at: { ...state.at } };
  }

  function snapshot(state) {
    return { frames: [snapshotFrame(state)] };
  }

  function snapshotMany(stateList) {
    const seen = new Set();
    const list = [];
    for (const state of stateList) {
      if (!state || seen.has(state)) continue;
      seen.add(state);
      list.push(snapshotFrame(state));
    }
    return { frames: list };
  }

  function forget(state) {
    clearTimeout(state.timer);
    state.dirty = false;
    state.overlay = null;
    if (snapHighlightFrame === state) snapHighlightFrame = null;
    for (const stack of [undoStack, redoStack]) {
      const kept = stack.filter((entry) => !entry.frames.some((f) => f.state === state));
      stack.splice(0, stack.length, ...kept);
    }
    if (selectedFrame === state) selectedFrame = null;
  }

  function frameChanged(frameSnap) {
    const { state } = frameSnap;
    return (
      JSON.stringify(state.elements) !== JSON.stringify(frameSnap.elements) ||
      state.at.x !== frameSnap.at.x ||
      state.at.y !== frameSnap.at.y
    );
  }

  // Ends a multi-frame or single-frame edit atomically for undo/redo and persistence.
  function finishMany(states, before) {
    const allStates = [];
    const seen = new Set();
    for (const s of [...states, ...before.frames.map((f) => f.state)]) {
      if (!s || seen.has(s)) continue;
      seen.add(s);
      allStates.push(s);
    }
    for (const state of allStates) {
      state.overlay = null;
      normalize(state);
    }
    const beforeMap = new Map(before.frames.map((f) => [f.state, f]));
    const changedStates = allStates.filter((state) => {
      const snap = beforeMap.get(state);
      return snap ? frameChanged(snap) : state.elements.length > 0;
    });
    if (changedStates.length) {
      const fullBefore = {
        frames: allStates.map(
          (s) => beforeMap.get(s) ?? { state: s, elements: [], at: { ...s.at } },
        ),
      };
      undoStack.push(fullBefore);
      if (undoStack.length > HISTORY) undoStack.shift();
      redoStack.length = 0;
      for (const state of changedStates) scheduleSave(state);
    }
    for (const state of allStates) syncFrame(state);
    updateColors();
  }

  // Ends a single-frame edit: records it for undo and saves it, unless nothing changed.
  function finish(state, before) {
    finishMany([state], before);
  }

  function restore(entry) {
    for (const frameSnap of entry.frames) {
      const { state } = frameSnap;
      state.elements = structuredClone(frameSnap.elements);
      state.selected = null;
      state.selectedSet.clear();
      state.overlay = null;
      if (selectedFrame === state) selectedFrame = null;
      place(state.node, frameSnap.at);
      if (state.id) positions.set(state.id, frameSnap.at);
      syncFrame(state);
      scheduleSave(state);
    }
    updateColors();
  }

  function undo() {
    const entry = undoStack.pop();
    if (!entry) return;
    redoStack.push(snapshotMany(entry.frames.map((f) => f.state)));
    restore(entry);
  }

  function redo() {
    const entry = redoStack.pop();
    if (!entry) return;
    undoStack.push(snapshotMany(entry.frames.map((f) => f.state)));
    restore(entry);
  }

  function scheduleSave(state) {
    state.dirty = true;
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      // A stroke still being drawn saves once it ends.
      if (gesture?.state === state || state.editing) scheduleSave(state);
      else void flush(state);
    }, 500);
  }

  // Saves run one at a time per frame, so an edit never races the add that gave it an id.
  function flush(state) {
    clearTimeout(state.timer);
    if (!state.dirty) return state.saving;
    state.dirty = false;
    state.saving = state.saving
      .then(() => saveFrame(state))
      .catch((error) => {
        state.dirty = true;
        message("spaces-error", "Couldn’t save the drawing: " + error.message);
      })
      .finally(() => {
        state.writing = false;
      });
    return state.saving;
  }

  async function saveFrame(state) {
    state.writing = true;
    const elements = structuredClone(state.elements);
    const at = { ...state.at };
    if (!elements.length) {
      if (state.id) await dropFrame(state);
      if (!state.elements.length) state.node.remove();
      showEmpty();
      return;
    }
    const box = contentBounds(elements);
    const png = await rasterize(elements, box.x + box.w + PAD, box.y + box.h + PAD);
    const drawing = JSON.stringify({ elements });
    const { item } = await api(
      "spaces",
      state.id
        ? { action: "edit-drawing", id: state.id, drawing, png, at }
        : { action: "add-drawing", drawing, png, at },
    );
    adopt(state, item);
  }

  async function dropFrame(state) {
    await api("spaces", { action: "remove", id: state.id });
    positions.delete(state.id);
    items.delete(state.id);
    state.node.querySelector(".spaces-card-footer")?.remove();
    state.node.removeAttribute("id");
    delete state.node.dataset.id;
    state.id = null;
  }

  function adopt(state, item) {
    items.set(item.id, item);
    if (!state.id) {
      state.id = item.id;
      state.node.id = "space-card-" + item.id;
      state.node.dataset.id = item.id;
      const footer = element("div", "spaces-card-footer");
      if (item.updatedAt) {
        const time = element("time", "subtitle", date.format(new Date(item.updatedAt)));
        time.dateTime = item.updatedAt;
        footer.append(time);
      }
      footer.append(referenceButton(item.id));
      state.node.append(footer);
      listGeneration++;
    }
    positions.set(item.id, { ...state.at });
    signatures.set(state.node, signature(item));
  }

  function clearSelectedCards() {
    for (const node of selectedCards) node.classList.remove("spaces-selected");
    selectedCards.clear();
    selectedCard = null;
  }

  function selectCard(node, additive = false) {
    if (!additive) {
      if (selectedCard === node && selectedCards.size <= 1 && (!node || selectedCards.has(node)))
        return;
      clearSelectedCards();
      if (node) {
        selectedCard = node;
        selectedCards.add(node);
        node.classList.add("spaces-selected");
      }
      updateColors();
      return;
    }
    if (!node) return;
    if (selectedCards.has(node)) {
      selectedCards.delete(node);
      node.classList.remove("spaces-selected");
      selectedCard = [...selectedCards].at(-1) ?? null;
    } else {
      selectedCards.add(node);
      node.classList.add("spaces-selected");
      selectedCard = node;
    }
    updateColors();
  }

  function selectElements(state, ids) {
    if (selectedFrame && selectedFrame !== state) {
      selectedFrame.selected = null;
      selectedFrame.selectedSet.clear();
      render(selectedFrame);
    }
    const list = state && ids ? [...ids].filter(Boolean) : [];
    selectedFrame = state && list.length ? state : null;
    if (state) {
      state.selectedSet = new Set(list);
      state.selected = list.at(-1) ?? null;
      render(state);
    }
    updateColors();
  }

  function selectElement(state, id, additive = false) {
    if (!state || !id) {
      selectElements(state, []);
      return;
    }
    if (additive && selectedFrame === state) {
      const next = new Set(state.selectedSet);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      selectElements(state, next);
      return;
    }
    selectElements(state, [id]);
  }

  function selectedElements() {
    if (!selectedFrame || !selectedFrame.selectedSet.size) return [];
    return selectedFrame.elements.filter((entry) => selectedFrame.selectedSet.has(entry.id));
  }

  function selectedElement() {
    const id = selectedFrame?.selected;
    return id ? selectedFrame.elements.find((entry) => entry.id === id) : null;
  }

  function hasCoupledSelection() {
    if (!selectedFrame) return false;
    const chosen = selectedElements();
    if (!chosen.length) return false;
    const ids = selectedFrame.selectedSet;
    for (const entry of chosen) {
      if ((entry.type === "arrow" || entry.type === "line") && (entry.start || entry.end))
        return true;
    }
    for (const entry of selectedFrame.elements) {
      if (
        (entry.type === "arrow" || entry.type === "line") &&
        ((entry.start && ids.has(entry.start)) || (entry.end && ids.has(entry.end)))
      ) {
        return true;
      }
    }
    return false;
  }

  function selectedDrawingFrames() {
    return [...selectedCards]
      .map((node) => frames.get(node))
      .filter((state) => Boolean(state?.elements.length));
  }

  function canConnectSelection() {
    const chosen = selectedElements();
    if (selectedFrame && chosen.filter((entry) => CONNECTABLE.has(entry.type)).length >= 2) {
      return true;
    }
    const multiFrames = selectedDrawingFrames();
    if (multiFrames.length >= 2) {
      const connectableFrames = multiFrames.filter((state) =>
        state.elements.some((entry) => CONNECTABLE.has(entry.type)),
      );
      return connectableFrames.length >= 2;
    }
    return false;
  }

  function updateColors() {
    const chosenList = selectedElements();
    const chosen = chosenList.at(-1) ?? null;
    const multiFrames = selectedDrawingFrames();
    const canSwapIcon = Boolean(chosenList.length === 1 && chosen && SHAPES.has(chosen.type));
    const canConnect = canConnectSelection();
    const canMerge = multiFrames.length >= 2;
    const canUnlink = hasCoupledSelection();
    const canDetach = Boolean(
      selectedFrame && chosenList.length > 0 && chosenList.length < selectedFrame.elements.length,
    );
    const canDuplicate = chosenList.length > 0;
    const hasActions =
      canSwapIcon || canConnect || canMerge || canUnlink || canDetach || canDuplicate;
    colors.hidden = !chosen && !DRAW_TOOLS.has(tool) && !hasActions;
    const color = chosen?.color ?? currentColor;
    for (const swatch of colors.querySelectorAll("[data-color]"))
      swatch.setAttribute("aria-pressed", String(swatch.dataset.color === color));
    swapIconBtn.hidden = !canSwapIcon;
    connectBtn.hidden = !canConnect;
    mergeBtn.hidden = !canMerge;
    unlinkBtn.hidden = !canUnlink;
    detachBtn.hidden = !canDetach;
    duplicateBtn.hidden = !canDuplicate;
    contextDivider.hidden = !hasActions;
  }

  function setColor(color) {
    currentColor = color;
    const chosenList = selectedElements();
    if (chosenList.length && chosenList.some((entry) => entry.color !== color)) {
      const before = snapshot(selectedFrame);
      for (const entry of chosenList) entry.color = color;
      finish(selectedFrame, before);
    }
    updateColors();
  }

  // Decouples selected connectors (or connectors attached to selected shapes) in place.
  function unlinkSelected() {
    if (!selectedFrame) return;
    const state = selectedFrame;
    const chosen = selectedElements();
    if (!chosen.length) return;
    const ids = state.selectedSet;
    const before = snapshot(state);
    const byId = indexElements(state.elements);
    let decoupled = 0;
    for (const entry of state.elements) {
      if (entry.type !== "arrow" && entry.type !== "line") continue;
      if (ids.has(entry.id) && (entry.start || entry.end)) {
        freeze(entry, byId);
        decoupled++;
        continue;
      }
      if (entry.start && ids.has(entry.start)) {
        freezeEnd(entry, "start", byId);
        decoupled++;
      }
      if (entry.end && ids.has(entry.end)) {
        freezeEnd(entry, "end", byId);
        decoupled++;
      }
    }
    if (!decoupled) return;
    finish(state, before);
    message("spaces-status", "Decoupled.");
  }

  // Connects 2+ selected connectable shapes (within a frame OR across multiple selected frames)
  // with coupled arrows in clean spatial/selection order.
  function connectSelected() {
    const chosen = selectedElements().filter((entry) => CONNECTABLE.has(entry.type));
    if (selectedFrame && chosen.length >= 2) {
      const state = selectedFrame;
      if (state.elements.length + chosen.length - 1 > MAX_ELEMENTS) return;
      const before = snapshot(state);
      // Preserve explicit Shift+click order; if all were selected together, sort spatially.
      const ordered = [...chosen];
      const createdIds = [];
      for (let i = 0; i < ordered.length - 1; i++) {
        const a = ordered[i];
        const b = ordered[i + 1];
        const exists = state.elements.some(
          (entry) =>
            (entry.type === "arrow" || entry.type === "line") &&
            entry.start === a.id &&
            entry.end === b.id,
        );
        if (exists) continue;
        const arrow = {
          id: crypto.randomUUID(),
          type: "arrow",
          x: 0,
          y: 0,
          w: 0,
          h: 0,
          points: [
            [0, 0],
            [0, 0],
          ],
          color: currentColor,
          start: a.id,
          end: b.id,
        };
        state.elements.push(arrow);
        createdIds.push(arrow.id);
      }
      if (!createdIds.length) {
        message("spaces-status", "Already connected.");
        return;
      }
      finish(state, before);
      selectElements(state, createdIds);
      message("spaces-status", "Connected.");
      return;
    }

    // Cross-frame connect: merge selected frames atomically and connect their primary shapes.
    const multiFrames = selectedDrawingFrames().filter((state) =>
      state.elements.some((entry) => CONNECTABLE.has(entry.type)),
    );
    if (multiFrames.length < 2) return;
    const totalCount = multiFrames.reduce((sum, s) => sum + s.elements.length, 0);
    if (totalCount + multiFrames.length - 1 > MAX_ELEMENTS) {
      message("spaces-error", "Too many elements to connect into one drawing.");
      return;
    }
    // Sort frames spatially left-to-right (breaking ties top-to-bottom).
    const sorted = [...multiFrames].sort((a, b) => {
      const ca = { x: a.at.x + a.node.offsetWidth / 2, y: a.at.y + a.node.offsetHeight / 2 };
      const cb = { x: b.at.x + b.node.offsetWidth / 2, y: b.at.y + b.node.offsetHeight / 2 };
      return Math.abs(ca.x - cb.x) > 36 ? ca.x - cb.x : ca.y - cb.y;
    });
    const before = snapshotMany(sorted);
    const target = sorted[0];
    const primaryIds = [];
    const pickPrimary = (state) => {
      const shapes = state.elements.filter((e) => SHAPES.has(e.type));
      const pool = shapes.length ? shapes : state.elements.filter((e) => CONNECTABLE.has(e.type));
      return pool.at(-1)?.id ?? null;
    };
    const firstId = pickPrimary(target);
    if (firstId) primaryIds.push(firstId);
    for (let i = 1; i < sorted.length; i++) {
      const other = sorted[i];
      const otherPrimary = pickPrimary(other);
      const idMap = mergeFrameInto(target, other);
      if (!idMap) continue;
      if (otherPrimary && idMap.has(otherPrimary)) primaryIds.push(idMap.get(otherPrimary));
    }
    const createdIds = [];
    for (let i = 0; i < primaryIds.length - 1; i++) {
      const arrow = {
        id: crypto.randomUUID(),
        type: "arrow",
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        points: [
          [0, 0],
          [0, 0],
        ],
        color: currentColor,
        start: primaryIds[i],
        end: primaryIds[i + 1],
      };
      target.elements.push(arrow);
      createdIds.push(arrow.id);
    }
    finishMany(sorted, before);
    selectCard(target.node);
    if (createdIds.length) selectElements(target, createdIds);
    message("spaces-status", "Connected.");
  }

  // Merges 2+ selected drawing frames into one unified drawing card (inverse of Detach).
  function mergeSelectedFrames() {
    const multiFrames = selectedDrawingFrames();
    if (multiFrames.length < 2) return;
    const totalCount = multiFrames.reduce((sum, s) => sum + s.elements.length, 0);
    if (totalCount > MAX_ELEMENTS) {
      message("spaces-error", "Too many elements to group into one drawing.");
      return;
    }
    const before = snapshotMany(multiFrames);
    const target = multiFrames[0];
    for (let i = 1; i < multiFrames.length; i++) {
      mergeFrameInto(target, multiFrames[i]);
    }
    finishMany(multiFrames, before);
    selectCard(target.node);
    selectElements(
      target,
      target.elements.map((entry) => entry.id),
    );
    message("spaces-status", "Grouped into one card.");
  }

  // Extracts selected element(s) out of a multi-element drawing into an independent drawing card.
  function detachSelected() {
    if (!selectedFrame) return;
    const state = selectedFrame;
    const chosen = selectedElements();
    if (!chosen.length || chosen.length >= state.elements.length) return;
    const ids = new Set(chosen.map((entry) => entry.id));
    const byId = indexElements(state.elements);
    const detachedState = buildFrame(null, [], { ...state.at });
    const before = snapshotMany([state, detachedState]);
    // Freeze any connectors that cross the boundary between kept and detached elements.
    for (const entry of state.elements) {
      if (entry.type !== "arrow" && entry.type !== "line") continue;
      const inChosen = ids.has(entry.id);
      if (entry.start && ids.has(entry.start) !== inChosen) freezeEnd(entry, "start", byId);
      if (entry.end && ids.has(entry.end) !== inChosen) freezeEnd(entry, "end", byId);
    }
    const extracted = state.elements
      .filter((entry) => ids.has(entry.id))
      .map((entry) => structuredClone(entry));
    state.elements = state.elements.filter((entry) => !ids.has(entry.id));
    detachedState.elements = extracted;
    world.append(detachedState.node);
    lift(detachedState.node);
    finishMany([state, detachedState], before);
    selectCard(detachedState.node);
    selectElements(
      detachedState,
      extracted.map((entry) => entry.id),
    );
    message("spaces-status", "Detached into its own card.");
  }

  // Duplicates selected drawing element(s) cleanly with a slight offset.
  function duplicateSelected() {
    if (!selectedFrame) return;
    const state = selectedFrame;
    const chosen = selectedElements();
    if (!chosen.length || state.elements.length + chosen.length > MAX_ELEMENTS) return;
    const before = snapshot(state);
    const copies = cloneElements(chosen, 24, 24, state.elements);
    state.elements.push(...copies);
    selectElements(
      state,
      copies.map((entry) => entry.id),
    );
    finish(state, before);
  }

  function localPoint(state, event) {
    const point = toWorld(event.clientX, event.clientY);
    return { x: point.x - state.at.x, y: point.y - state.at.y };
  }

  // Snaps a vector (dx, dy) to the nearest 45-degree angle when Shift is held.
  function snapAngle(dx, dy) {
    const dist = Math.hypot(dx, dy);
    if (dist < 0.001) return [dx, dy];
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    return [Math.cos(angle) * dist, Math.sin(angle) * dist];
  }

  function createDraftElement(local, startHit, state) {
    const iconDef = tool === "icon" ? SPACES_ICON_BY_ID.get(activeIconId) : null;
    const shape = {
      id: crypto.randomUUID(),
      type: tool,
      x: local.x,
      y: local.y,
      w: 0,
      h: 0,
      color: currentColor || iconDef?.defaultColor || "ink",
      ...(iconDef ? { icon: iconDef.id } : {}),
    };
    if (tool === "pen") shape.points = [[0, 0]];
    if (tool === "arrow" || tool === "line") {
      shape.points = [
        [0, 0],
        [0, 0],
      ];
      if (startHit && startHit.state === state) {
        shape.start = startHit.shape.id;
      }
    }
    return shape;
  }

  function startDraw(event, node) {
    event.preventDefault();
    cancelViewAnimation();
    clearSnapHighlight();
    const point = toWorld(event.clientX, event.clientY);
    let state = null;
    let startHit = null;
    if (tool === "arrow" || tool === "line") {
      // Search connectable shapes across ALL frames first so overlapping frame DOM boxes never
      // prevent an arrow from attaching cleanly to the shape under the cursor.
      startHit = event.altKey ? null : findShapeInAnyFrame(point, null, null, snapMargin());
      if (startHit) state = startHit.state;
    }
    state ||= (node && frames.get(node)) || nearbyFrame(point) || newFrame(point);
    if (state.elements.length >= MAX_ELEMENTS) {
      message("spaces-error", "This drawing is full. Start a new one on an empty spot.");
      syncFrame(state);
      return;
    }
    const before = snapshot(state);
    const local = { x: tenth(point.x - state.at.x), y: tenth(point.y - state.at.y) };
    const shape = createDraftElement(local, startHit, state);
    selectCard(state.node);
    if (tool === "text") {
      shape.y = tenth(local.y - 11);
      shape.text = "";
      state.elements.push(shape);
      setTool("select");
      selectElement(state, shape.id);
      editLabel(state, shape, before);
      return;
    }
    state.elements.push(shape);
    selectElement(null, null);
    render(state);
    gesture = {
      kind: "draw",
      state,
      element: shape,
      before,
      origin: local,
      snapTarget: null,
      byId: indexElements(state.elements),
      node: state.svg.lastChild,
    };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add("spaces-gesturing");
  }

  function moveDraw(event) {
    const { state, element: shape, origin } = gesture;
    const worldPt = toWorld(event.clientX, event.clientY);
    const local = { x: worldPt.x - state.at.x, y: worldPt.y - state.at.y };
    if (shape.type === "pen") {
      const last = shape.points.at(-1);
      const x = tenth(local.x - shape.x);
      const y = tenth(local.y - shape.y);
      if (shape.points.length >= MAX_POINTS) return;
      if (Math.hypot(x - last[0], y - last[1]) < 1.5 / view.z) return;
      shape.points.push([x, y]);
      const next = elementNode(shape, gesture.byId);
      gesture.node.replaceWith(next);
      gesture.node = next;
      return;
    }
    if (SHAPES.has(shape.type)) {
      let dx = local.x - origin.x;
      let dy = local.y - origin.y;
      if (event.shiftKey) {
        const size = Math.max(Math.abs(dx), Math.abs(dy));
        dx = Math.sign(dx || 1) * size;
        dy = Math.sign(dy || 1) * size;
      }
      shape.x = tenth(Math.min(origin.x, origin.x + dx));
      shape.y = tenth(Math.min(origin.y, origin.y + dy));
      shape.w = tenth(Math.abs(dx));
      shape.h = tenth(Math.abs(dy));
      const next = elementNode(shape, gesture.byId);
      gesture.node.replaceWith(next);
      gesture.node = next;
      return;
    }
    // Arrow / Line with live magnetic snapping across same or other frames!
    let dx = local.x - shape.x;
    let dy = local.y - shape.y;
    if (event.shiftKey) [dx, dy] = snapAngle(dx, dy);
    shape.points[1] = [tenth(dx), tenth(dy)];
    const tipWorld = { x: state.at.x + shape.x + dx, y: state.at.y + shape.y + dy };
    const hit = event.altKey
      ? null
      : findShapeInAnyFrame(tipWorld, state, shape.start, snapMargin());
    gesture.snapTarget = hit;
    if (hit && hit.state === state) {
      shape.end = hit.shape.id;
      delete shape.endPort;
      const [, endPt] = connectorEnds(shape, gesture.byId);
      setSnapHighlight(state, hit.shape.id, endPt);
    } else if (hit) {
      delete shape.end;
      delete shape.endPort;
      const startShape = shape.start ? gesture.byId.get(shape.start) : null;
      const fromLocal = startShape
        ? { x: startShape.x + startShape.w / 2, y: startShape.y + startShape.h / 2 }
        : { x: shape.x, y: shape.y };
      const { edgeInState, edgeInTarget } = virtualTargetEdge(
        state,
        hit.state,
        hit.shape,
        fromLocal,
      );
      shape.points[1] = [tenth(edgeInState.x - shape.x), tenth(edgeInState.y - shape.y)];
      setSnapHighlight(hit.state, hit.shape.id, edgeInTarget);
      scheduleRender(state);
    } else {
      delete shape.end;
      delete shape.endPort;
      clearSnapHighlight();
      scheduleRender(state);
    }
  }

  function endDraw() {
    const { state, element: shape, before, snapTarget } = gesture;
    clearSnapHighlight();
    let mergedFrame = null;
    let undoBefore = before;
    if (snapTarget && snapTarget.state !== state) {
      mergedFrame = snapTarget.state;
      undoBefore = { frames: [...before.frames, snapshotFrame(mergedFrame)] };
    }
    const keep = settleDrawn(state, shape, snapTarget);
    if (!keep) state.elements = state.elements.filter((entry) => entry !== shape);
    finishMany(mergedFrame ? [state, mergedFrame] : [state], undoBefore);
    if (!keep || shape.type === "pen") return;
    setTool("select");
    selectElement(state, shape.id);
  }

  // Gives a click-sized shape a default size and attaches a connector's far end (even cross-frame).
  function settleDrawn(state, shape, snapTarget) {
    if (shape.type === "pen") {
      if (shape.points.length < 2) shape.points.push([0.1, 0.1]);
      return true;
    }
    if (SHAPES.has(shape.type)) {
      if (shape.w < 4 && shape.h < 4) {
        if (shape.type === "icon") {
          Object.assign(shape, { x: shape.x - 38, y: shape.y - 38, w: 76, h: 76 });
        } else {
          Object.assign(shape, { x: shape.x - 60, y: shape.y - 32, w: 120, h: 64 });
        }
      }
      return true;
    }
    const [dx, dy] = shape.points[1];
    if (Math.hypot(dx, dy) < 4 && !shape.end && !snapTarget) return false;
    if (snapTarget) {
      if (snapTarget.state === state) {
        if (snapTarget.shape.id !== shape.start) shape.end = snapTarget.shape.id;
      } else {
        const idMap = mergeFrameInto(state, snapTarget.state);
        if (idMap) {
          const mergedId = idMap.get(snapTarget.shape.id);
          if (mergedId && mergedId !== shape.start) shape.end = mergedId;
        }
      }
      return true;
    }
    const others = state.elements.filter((entry) => entry !== shape);
    const end = shapeAt(others, { x: shape.x + dx, y: shape.y + dy }, snapMargin(), shape.start);
    if (end) shape.end = end.id;
    return true;
  }

  function hitCornerHandle(shape, local) {
    const radius = 9 / view.z;
    for (const handle of resizeHandles(shape)) {
      if (Math.hypot(local.x - handle.x, local.y - handle.y) <= radius) return handle;
    }
    return null;
  }

  function hitQuickConnectPort(shape, local) {
    if (!CONNECTABLE.has(shape.type)) return null;
    const radius = 9 / view.z;
    for (const port of quickConnectPorts(shape)) {
      if (Math.hypot(local.x - port.x, local.y - port.y) <= radius) return port;
    }
    return null;
  }

  function hitConnectorEndpoint(connector, byId, local) {
    const radius = 11 / view.z;
    const handles = connectorHandles(connector, byId);
    if (Math.hypot(local.x - handles.end.x, local.y - handles.end.y) <= radius) return "end";
    if (Math.hypot(local.x - handles.start.x, local.y - handles.start.y) <= radius) return "start";
    return null;
  }

  // Starts dragging a new coupled arrow directly from one of a selected shape's quick-connect ports.
  function startQuickConnect(event, state, shape, port) {
    if (state.elements.length >= MAX_ELEMENTS) return false;
    event.preventDefault();
    cancelViewAnimation();
    const before = snapshot(state);
    const arrow = {
      id: crypto.randomUUID(),
      type: "arrow",
      x: port.x,
      y: port.y,
      w: 0,
      h: 0,
      points: [
        [0, 0],
        [0, 0],
      ],
      color: currentColor,
      start: shape.id,
      startPort: port.id,
    };
    state.elements.push(arrow);
    selectElement(null, null);
    render(state);
    gesture = {
      kind: "draw",
      state,
      element: arrow,
      before,
      origin: { x: port.x, y: port.y },
      snapTarget: null,
      byId: indexElements(state.elements),
      node: state.svg.lastChild,
      quickConnect: true,
    };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add("spaces-cursor-crosshair", "spaces-gesturing");
    return true;
  }

  // Checks ONLY interactive handles (connector endpoints, quick-connect ports, resize corners) of
  // the currently selected element so overhanging handles work without stealing clicks on other cards.
  function startHandleGesture(event, state) {
    const local = localPoint(state, event);
    const chosenList = selectedFrame === state ? selectedElements() : [];
    const chosen = chosenList.length === 1 ? chosenList[0] : null;
    if (!chosen) return false;
    const base = { state, before: snapshot(state), x: event.clientX, y: event.clientY };

    if (chosen.type === "arrow" || chosen.type === "line") {
      const byId = indexElements(state.elements);
      const which = hitConnectorEndpoint(chosen, byId, local);
      if (which) {
        event.preventDefault();
        // Defer `freezeEnd` until pointer moves >= 3px so clicking a bound handle never detaches it!
        gesture = {
          ...base,
          kind: "endpoint",
          element: chosen,
          which,
          snapTarget: null,
          moved: false,
        };
        viewport.setPointerCapture(event.pointerId);
        viewport.classList.add("spaces-cursor-crosshair");
        return true;
      }
    }

    if (SHAPES.has(chosen.type)) {
      const handle = hitCornerHandle(chosen, local);
      if (handle) {
        event.preventDefault();
        gesture = {
          ...base,
          kind: "resize",
          handle: handle.id,
          element: chosen,
          from: { x: chosen.x, y: chosen.y, w: chosen.w, h: chosen.h },
        };
        viewport.setPointerCapture(event.pointerId);
        viewport.classList.add(
          handle.id === "nw" || handle.id === "se" ? "spaces-cursor-nwse" : "spaces-cursor-nesw",
        );
        return true;
      }
    }

    if (CONNECTABLE.has(chosen.type)) {
      const port = hitQuickConnectPort(chosen, local);
      if (port) return startQuickConnect(event, state, chosen, port);
    }

    return false;
  }

  // Select tool on a drawing: hit-tests elements inside `state` for selection and dragging.
  function startElementGesture(event, state) {
    if (startHandleGesture(event, state)) return true;
    const local = localPoint(state, event);
    const base = { state, before: snapshot(state), x: event.clientX, y: event.clientY };

    const hit = hitElement(state.elements, local, 7 / view.z);
    if (!hit) {
      if (!event.shiftKey) selectElement(null, null);
      return false;
    }

    if (event.shiftKey) {
      selectElement(state, hit.id, true);
      event.preventDefault();
      return true;
    }

    // Keep an existing multi-selection intact if clicking one of its members so the whole group drags.
    if (!(selectedFrame === state && state.selectedSet.has(hit.id))) {
      selectElement(state, hit.id);
    }

    event.preventDefault();
    const draggingIds = [...state.selectedSet];
    gesture = {
      ...base,
      kind: "element",
      element: hit,
      draggingIds,
      fromMap: null,
      moved: false,
      altClone: event.altKey,
      snapStart: null,
      snapEnd: null,
    };
    return true;
  }

  function moveEndpoint(event) {
    const { state, element: connector, which } = gesture;
    if (!gesture.moved) {
      if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 3) return;
      gesture.moved = true;
      freezeEnd(connector, which, indexElements(state.elements));
    }
    const worldPt = toWorld(event.clientX, event.clientY);
    const local = { x: worldPt.x - state.at.x, y: worldPt.y - state.at.y };
    const byId = indexElements(state.elements);
    const [curStart, curEnd] = connectorEnds(connector, byId);
    const anchor = which === "start" ? curEnd : curStart;

    let targetX = local.x;
    let targetY = local.y;
    if (event.shiftKey) {
      const [sdx, sdy] = snapAngle(targetX - anchor.x, targetY - anchor.y);
      targetX = anchor.x + sdx;
      targetY = anchor.y + sdy;
    }

    const otherBoundId = which === "start" ? connector.end : connector.start;
    const targetWorld = { x: state.at.x + targetX, y: state.at.y + targetY };
    const hit = event.altKey
      ? null
      : findShapeInAnyFrame(targetWorld, state, otherBoundId, snapMargin());
    gesture.snapTarget = hit;

    const portKey = which === "start" ? "startPort" : "endPort";
    if (hit && hit.state === state) {
      connector[which] = hit.shape.id;
      delete connector[portKey];
      const [a, b] = connectorEnds(connector, byId);
      setSnapHighlight(state, hit.shape.id, which === "start" ? a : b);
    } else {
      delete connector[which];
      delete connector[portKey];
      if (hit) {
        const { edgeInState, edgeInTarget } = virtualTargetEdge(
          state,
          hit.state,
          hit.shape,
          anchor,
        );
        targetX = edgeInState.x;
        targetY = edgeInState.y;
        setSnapHighlight(hit.state, hit.shape.id, edgeInTarget);
      } else {
        clearSnapHighlight();
      }
      if (which === "start") {
        const endPt = curEnd;
        connector.x = tenth(targetX);
        connector.y = tenth(targetY);
        connector.points = [
          [0, 0],
          [tenth(endPt.x - targetX), tenth(endPt.y - targetY)],
        ];
      } else {
        const startPt = curStart;
        connector.x = tenth(startPt.x);
        connector.y = tenth(startPt.y);
        connector.points = [
          [0, 0],
          [tenth(targetX - startPt.x), tenth(targetY - startPt.y)],
        ];
      }
      scheduleRender(state);
    }
  }

  function endEndpoint() {
    const { state, element: connector, which, before, snapTarget, moved } = gesture;
    clearSnapHighlight();
    if (!moved) return;
    const otherBoundId = which === "start" ? connector.end : connector.start;
    let mergedFrame = null;
    let undoBefore = before;
    if (snapTarget) {
      if (snapTarget.state === state) {
        if (snapTarget.shape.id !== otherBoundId) connector[which] = snapTarget.shape.id;
      } else {
        mergedFrame = snapTarget.state;
        undoBefore = { frames: [...before.frames, snapshotFrame(mergedFrame)] };
        const idMap = mergeFrameInto(state, snapTarget.state);
        if (idMap) {
          const mergedId = idMap.get(snapTarget.shape.id);
          if (mergedId && mergedId !== otherBoundId) connector[which] = mergedId;
        }
      }
    }
    finishMany(mergedFrame ? [state, mergedFrame] : [state], undoBefore);
  }

  function collectSnapCandidateBoxes(state, movingIds) {
    const candidateBoxes = [];
    for (const frameState of framesInVisualOrder()) {
      const byId = indexElements(frameState.elements);
      const ox = frameState.at.x - state.at.x;
      const oy = frameState.at.y - state.at.y;
      for (const entry of frameState.elements) {
        if ((frameState === state && movingIds.has(entry.id)) || !SHAPES.has(entry.type)) continue;
        const b = bounds(entry, byId);
        candidateBoxes.push({ x: b.x + ox, y: b.y + oy, w: b.w, h: b.h });
      }
    }
    return candidateBoxes;
  }

  function computeSnapGuides(state, movingIds, rawBox) {
    const tol = GUIDE_TOLERANCE / view.z;
    const candidateBoxes = collectSnapCandidateBoxes(state, movingIds);
    if (!candidateBoxes.length) return { dx: 0, dy: 0, guides: [] };

    const mX = [rawBox.x, rawBox.x + rawBox.w / 2, rawBox.x + rawBox.w];
    const mY = [rawBox.y, rawBox.y + rawBox.h / 2, rawBox.y + rawBox.h];
    let bestDx = null;
    let bestXLine = null;
    let bestDy = null;
    let bestYLine = null;

    for (const b of candidateBoxes) {
      const oX = [b.x, b.x + b.w / 2, b.x + b.w];
      const oY = [b.y, b.y + b.h / 2, b.y + b.h];
      for (const x1 of mX) {
        for (const x2 of oX) {
          const d = x2 - x1;
          if (Math.abs(d) <= tol && (bestDx === null || Math.abs(d) < Math.abs(bestDx))) {
            bestDx = d;
            bestXLine = {
              x1: x2,
              y1: Math.min(rawBox.y, b.y) - 16,
              x2: x2,
              y2: Math.max(rawBox.y + rawBox.h, b.y + b.h) + 16,
            };
          }
        }
      }
      for (const y1 of mY) {
        for (const y2 of oY) {
          const d = y2 - y1;
          if (Math.abs(d) <= tol && (bestDy === null || Math.abs(d) < Math.abs(bestDy))) {
            bestDy = d;
            bestYLine = {
              x1: Math.min(rawBox.x, b.x) - 16,
              y1: y2,
              x2: Math.max(rawBox.x + rawBox.w, b.x + b.w) + 16,
              y2: y2,
            };
          }
        }
      }
    }
    const guides = [];
    if (bestXLine) guides.push(bestXLine);
    if (bestYLine) guides.push(bestYLine);
    return { dx: bestDx ?? 0, dy: bestDy ?? 0, guides };
  }

  function freezeUnselectedConnectorEnds(entry, idSet, byId) {
    if (entry.type !== "arrow" && entry.type !== "line") return;
    if (entry.start && !idSet.has(entry.start)) freezeEnd(entry, "start", byId);
    if (entry.end && !idSet.has(entry.end)) freezeEnd(entry, "end", byId);
  }

  function beginElementDrag(event, state) {
    gesture.moved = true;
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add("spaces-dragging", "spaces-cursor-move");

    if (gesture.altClone && state.elements.length + gesture.draggingIds.length <= MAX_ELEMENTS) {
      const originals = state.elements.filter((entry) => gesture.draggingIds.includes(entry.id));
      const copies = cloneElements(originals, 0, 0, state.elements);
      state.elements.push(...copies);
      gesture.draggingIds = copies.map((entry) => entry.id);
      selectElements(state, gesture.draggingIds);
    }

    const idSet = new Set(gesture.draggingIds);
    const byId = indexElements(state.elements);
    const fromMap = new Map();
    for (const entry of state.elements) {
      if (!idSet.has(entry.id)) continue;
      freezeUnselectedConnectorEnds(entry, idSet, byId);
      fromMap.set(entry.id, { x: entry.x, y: entry.y });
    }
    gesture.fromMap = fromMap;
    gesture.idSet = idSet;
  }

  function applyElementSnap(state, movingEntries, wdx, wdy) {
    for (const entry of movingEntries) {
      const origin = gesture.fromMap.get(entry.id);
      entry.x = origin.x + wdx;
      entry.y = origin.y + wdy;
    }
    const byId = indexElements(state.elements);
    const boxes = movingEntries
      .filter((entry) => SHAPES.has(entry.type))
      .map((entry) => bounds(entry, byId));
    const minX = Math.min(...boxes.map((b) => b.x));
    const minY = Math.min(...boxes.map((b) => b.y));
    const maxX = Math.max(...boxes.map((b) => b.x + b.w));
    const maxY = Math.max(...boxes.map((b) => b.y + b.h));
    const snapped = computeSnapGuides(state, gesture.idSet, {
      x: minX,
      y: minY,
      w: maxX - minX,
      h: maxY - minY,
    });
    state.overlay = snapped.guides.length ? { guides: snapped.guides } : null;
    return [wdx + snapped.dx, wdy + snapped.dy];
  }

  function moveElement(event) {
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    const { state } = gesture;
    if (!gesture.moved) {
      if (Math.hypot(dx, dy) < 3) return;
      beginElementDrag(event, state);
    }
    let wdx = dx / view.z;
    let wdy = dy / view.z;
    const movingEntries = state.elements.filter((entry) => gesture.idSet.has(entry.id));
    if (!event.altKey && movingEntries.some((entry) => SHAPES.has(entry.type))) {
      [wdx, wdy] = applyElementSnap(state, movingEntries, wdx, wdy);
    } else {
      state.overlay = null;
    }
    for (const entry of movingEntries) {
      const origin = gesture.fromMap.get(entry.id);
      entry.x = tenth(origin.x + wdx);
      entry.y = tenth(origin.y + wdy);
    }
    // Dragging a free connector body magnetically previews attachment to shapes on drop.
    gesture.snapStart = null;
    gesture.snapEnd = null;
    if (
      !event.altKey &&
      movingEntries.length === 1 &&
      (movingEntries[0].type === "arrow" || movingEntries[0].type === "line")
    ) {
      const conn = movingEntries[0];
      const byId = indexElements(state.elements);
      const [a, b] = connectorEnds(conn, byId);
      const margin = snapMargin();
      const sHit = !conn.start
        ? findShapeInAnyFrame({ x: state.at.x + a.x, y: state.at.y + a.y }, state, conn.end, margin)
        : null;
      const eHit = !conn.end
        ? findShapeInAnyFrame(
            { x: state.at.x + b.x, y: state.at.y + b.y },
            state,
            conn.start || (sHit?.state === state ? sHit.shape.id : null),
            margin,
          )
        : null;
      gesture.snapStart = sHit;
      gesture.snapEnd = eHit;
      const previewHit = eHit || sHit;
      if (previewHit) {
        const ptLocal = previewHit === eHit ? b : a;
        const localOnTarget = {
          x: state.at.x + ptLocal.x - previewHit.state.at.x,
          y: state.at.y + ptLocal.y - previewHit.state.at.y,
        };
        setSnapHighlight(
          previewHit.state,
          previewHit.shape.id,
          edge(previewHit.shape, localOnTarget),
        );
      } else {
        clearSnapHighlight();
      }
    }
    scheduleRender(state);
  }

  function moveResize(event) {
    const { element: shape, from, state, handle } = gesture;
    const dx = (event.clientX - gesture.x) / view.z;
    const dy = (event.clientY - gesture.y) / view.z;
    const minSize = 16;

    let left = from.x;
    let top = from.y;
    let right = from.x + from.w;
    let bottom = from.y + from.h;

    if (handle.includes("e")) right = Math.max(left + minSize, from.x + from.w + dx);
    if (handle.includes("w")) left = Math.min(right - minSize, from.x + dx);
    if (handle.includes("s")) bottom = Math.max(top + minSize, from.y + from.h + dy);
    if (handle.includes("n")) top = Math.min(bottom - minSize, from.y + dy);

    let w = right - left;
    let h = bottom - top;
    if (event.shiftKey && from.w > 0 && from.h > 0) {
      const ratio = from.w / from.h;
      if (w / h > ratio) h = w / ratio;
      else w = h * ratio;
      if (handle.includes("w")) left = right - w;
      if (handle.includes("n")) top = bottom - h;
    }

    shape.x = tenth(left);
    shape.y = tenth(top);
    shape.w = tenth(Math.max(minSize, w));
    shape.h = tenth(Math.max(minSize, h));
    scheduleRender(state);
  }

  function endElement() {
    clearSnapHighlight();
    if (gesture.kind === "element" && !gesture.moved) return;
    const { state, before, snapStart, snapEnd } = gesture;
    const mergedFrames = [];
    let undoBefore = before;
    if (gesture.kind === "element" && (snapStart || snapEnd)) {
      const conn = state.elements.find((e) => gesture.idSet?.has(e.id));
      if (conn && (conn.type === "arrow" || conn.type === "line")) {
        const extraFrames = [];
        for (const hit of [snapStart, snapEnd]) {
          if (hit && hit.state !== state && !extraFrames.includes(hit.state)) {
            extraFrames.push(hit.state);
          }
        }
        if (extraFrames.length) {
          undoBefore = {
            frames: [...before.frames, ...extraFrames.map((f) => snapshotFrame(f))],
          };
        }
        const idMaps = new Map();
        for (const other of extraFrames) {
          const map = mergeFrameInto(state, other);
          if (map) {
            idMaps.set(other, map);
            mergedFrames.push(other);
          }
        }
        const resolveId = (hit) => {
          if (!hit) return null;
          if (hit.state === state) return hit.shape.id;
          return idMaps.get(hit.state)?.get(hit.shape.id) ?? null;
        };
        const startId = resolveId(snapStart);
        const endId = resolveId(snapEnd);
        if (startId && startId !== conn.end) conn.start = startId;
        if (endId && endId !== conn.start) conn.end = endId;
      }
    }
    finishMany([state, ...mergedFrames], undoBefore);
  }

  function deleteElement() {
    const state = selectedFrame;
    if (!state || !state.selectedSet.size) return;
    const ids = new Set(state.selectedSet);
    const before = snapshot(state);
    const byId = indexElements(state.elements);
    for (const entry of state.elements) {
      if (ids.has(entry.id)) continue;
      if (entry.start && ids.has(entry.start)) freezeEnd(entry, "start", byId);
      if (entry.end && ids.has(entry.end)) freezeEnd(entry, "end", byId);
    }
    state.elements = state.elements.filter((entry) => !ids.has(entry.id));
    selectElement(null, null);
    finish(state, before);
  }

  // Text on a shape, a connector or loose on the canvas is typed in place.
  function fitLabel(state, shape, input) {
    input.style.height = "0";
    const height = Math.max(22, input.scrollHeight);
    input.style.height = height + "px";
    let box;
    if (shape.type === "text") {
      box = { x: shape.x, y: shape.y, w: textBox(input.value || " ").w + 24 };
    } else if (shape.type === "icon") {
      box = {
        x: shape.x + 4,
        y: Math.max(shape.y + shape.h * 0.56, shape.y + shape.h - 10 - height),
        w: Math.max(40, shape.w - 8),
      };
    } else if (SHAPES.has(shape.type)) {
      box = { x: shape.x, y: shape.y + shape.h / 2 - height / 2, w: shape.w };
    } else {
      const [a, b] = connectorEnds(shape, indexElements(state.elements));
      box = { x: (a.x + b.x) / 2 - 90, y: (a.y + b.y) / 2 - height / 2, w: 180 };
    }
    input.style.left = box.x + "px";
    input.style.top = box.y + "px";
    input.style.width = box.w + "px";
  }

  function editLabel(state, shape, before = snapshot(state)) {
    const input = element("textarea", "spaces-draw-input draw-" + shape.color);
    input.maxLength = 4000;
    input.value = shape.text ?? "";
    input.setAttribute("aria-label", shape.type === "text" ? "Text" : "Label");
    input.classList.toggle("spaces-draw-input-free", shape.type === "text");
    state.editing = shape.id;
    render(state);
    state.node.append(input);
    fitLabel(state, shape, input);
    input.focus({ preventScroll: true });
    input.select();
    input.addEventListener("input", () => fitLabel(state, shape, input));
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) {
        event.preventDefault();
        input.blur();
      }
    });
    input.addEventListener("blur", () => commitLabel(state, shape.id, input, before), {
      once: true,
    });
  }

  function commitLabel(state, id, input, before) {
    const value = input.value.replace(/\s+$/, "");
    input.remove();
    state.editing = null;
    const shape = state.elements.find((entry) => entry.id === id);
    if (shape?.type === "text" && !value.trim()) {
      state.elements = state.elements.filter((entry) => entry !== shape);
      if (selectedFrame === state) selectElement(null, null);
    } else if (shape) {
      if (value.trim()) shape.text = value;
      else delete shape.text;
      if (shape.type === "text") Object.assign(shape, textBox(value));
    }
    finish(state, before);
    viewport.focus({ preventScroll: true });
  }

  // ---- Sticky notes ---------------------------------------------------------------------

  function newSticky(point, text = "") {
    if (!ready || mutating) return;
    const node = stickyCard(null);
    place(node, cardSpot(point));
    lift(node);
    world.append(node);
    selectCard(node);
    showEmpty();
    editSticky(node, text);
  }

  function editSticky(node, text) {
    if (node.classList.contains("spaces-editing")) return;
    const body = node.querySelector(".spaces-sticky-text");
    const input = element("textarea", "spaces-sticky-input");
    input.maxLength = 65536;
    input.value = text ?? stickies.get(node)?.text ?? "";
    input.setAttribute("aria-label", "Note");
    node.classList.add("spaces-editing");
    body.hidden = true;
    node.insertBefore(input, body);
    const grow = () => {
      input.style.height = "0";
      input.style.height = input.scrollHeight + "px";
    };
    grow();
    input.focus({ preventScroll: true });
    input.addEventListener("input", grow);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) {
        event.preventDefault();
        input.blur();
      }
    });
    input.addEventListener("blur", () => void commitSticky(node, input), { once: true });
  }

  async function commitSticky(node, input) {
    const item = stickies.get(node);
    const value = input.value;
    const body = node.querySelector(".spaces-sticky-text");
    input.remove();
    node.classList.remove("spaces-editing");
    body.hidden = false;
    if (!value.trim() || value === item?.text) {
      if (item) body.textContent = item.text;
      else discard(node);
      showEmpty();
      return;
    }
    body.textContent = value;
    const at = item ? undefined : { x: parseFloat(node.style.left), y: parseFloat(node.style.top) };
    try {
      const { item: saved } = await api(
        "spaces",
        item
          ? { action: "edit-note", id: item.id, text: value }
          : { action: "add-note", text: value, at },
      );
      if (!item) discard(node);
      const next = insert(saved);
      if (selectedCard === node || !item) selectCard(next);
    } catch (error) {
      message("spaces-error", "Couldn’t save the note: " + error.message);
    }
  }

  // ---- Lists and search -----------------------------------------------------------------

  async function load(action) {
    active = true;
    if (action && (editor.open || busy)) {
      message("spaces-status", "Finish the open card first.");
      return;
    }
    if (action?.kind === "search") searchInput.value = action.query;
    if (action && ["saved", "open", "remove"].includes(action.kind)) searchInput.value = "";
    let list;
    await run(
      async () => {
        unavailablePapers.clear();
        list = await loadCards();
      },
      "spaces-error",
      true,
    );
    if (active && list && action) applyLoadedAction(action, list);
    if (active) startBackgroundSync();
  }

  function applyLoadedAction(action, list) {
    if (action.kind === "search") {
      searchInput.focus();
      showNextMatch();
      return;
    }
    if (editor.open) return;
    if (action.kind === "draft") newSticky(viewCenter(), action.text);
    if (action.kind !== "open" && action.kind !== "remove") return;
    const item = list.find((entry) => entry.id === action.id);
    if (!item) {
      message("spaces-status", "That card is no longer available.");
      return;
    }
    const node = $("space-card-" + item.id);
    if (node) {
      centerOn(node);
      selectCard(node);
    }
    current = item;
    if (item.kind === "link" || item.kind === "image" || item.kind === "pdf") openCard(item);
    if (action.kind === "remove") confirmRemoval();
  }

  // A card being edited, drawn on or saved keeps its local state over the listed one.
  function holdsLocalState(node) {
    const frame = frames.get(node);
    if (node.classList.contains("spaces-editing")) return true;
    if (!frame) return false;
    return Boolean(frame.dirty || frame.writing || frame.editing || gesture?.state === frame);
  }

  function reconcileCardItem(item, existing) {
    const node = existing.get(item.id);
    if (node && holdsLocalState(node)) return;
    const positionPending = savingPositions.has(item.id);
    if (item.at && !positionPending && (!node || gesture?.node !== node))
      positions.set(item.id, item.at);
    items.set(item.id, item);
    const sig = signature(item);
    let target = node;
    if (!target || signatures.get(target) !== sig) {
      const next = card(item);
      signatures.set(next, sig);
      if (target) {
        replaceCardNode(target, next);
      } else world.append(next);
      target = next;
    } else refreshPaper(target);
    const at = positions.get(item.id);
    if (at && !positionPending && gesture?.node !== target) place(target, at);
  }

  // Reuse the card of every unchanged item so its images stay decoded and its embeds do not
  // reload; only added, edited and removed cards touch the DOM. Cards are never reordered,
  // since moving an iframe in the DOM reloads it.
  function reconcileCards(list) {
    const existing = new Map();
    for (const node of world.querySelectorAll(":scope > .spaces-card[data-id]"))
      existing.set(node.dataset.id, node);
    const wanted = new Set();
    for (const item of list) {
      wanted.add(item.id);
      reconcileCardItem(item, existing);
    }
    for (const [id, node] of existing) {
      if (wanted.has(id) || holdsLocalState(node)) continue;
      discard(node);
      positions.delete(id);
      items.delete(id);
    }
    layoutUnplaced();
  }

  // A reused card follows the cleared list of unavailable papers like a new one would.
  function refreshPaper(node) {
    const slot = node.querySelector(".spaces-embed");
    if (!slot) return;
    slot.hidden = unavailablePapers.has(sources.get(slot).url);
    if (slot.parentElement !== node) slot.parentElement.hidden = slot.hidden;
  }

  async function loadCards({ poll = false } = {}) {
    const generation = ++listGeneration;
    const payload =
      poll && lastRevision !== null
        ? { action: "list", sinceRevision: lastRevision }
        : { action: "list" };
    const result = await api("spaces", payload);
    if (!active || generation !== listGeneration) return;
    if (typeof result.revision === "number") lastRevision = result.revision;
    if (result.settings && typeof result.settings.autoTag === "boolean") {
      spacesSettings = result.settings;
      autoTagToggle.checked = spacesSettings.autoTag;
    }
    if (result.unchanged) return;
    ready = true;
    reconcileCards(result.items);
    updateEmbedVisibility();
    showEmpty();
    if (viewMode === "library") renderLibrary();
    void hydratePreviews(result.items);
    await applySearch();
    return result.items;
  }

  // Search leaves every card where it is: matches stay lit, the rest fade, and Enter in the
  // search box moves the view from one match to the next.
  async function applySearch() {
    const generation = ++searchGeneration;
    const query = searchInput.value.trim();
    let result = null;
    if (query) {
      result = await api("spaces", { action: "search", query });
      if (!active || generation !== searchGeneration || query !== searchInput.value.trim()) return;
    }
    matches = result ? result.items.map((item) => item.id) : null;
    matchCursor = -1;
    const found = new Set(matches);
    for (const node of cards()) {
      node.classList.toggle("spaces-dim", Boolean(matches) && !found.has(node.dataset.id));
      node.classList.toggle("spaces-match", Boolean(matches) && found.has(node.dataset.id));
    }
    const count = matches?.length ?? 0;
    let summary = "";
    if (matches && count) summary = `${count} ${count === 1 ? "match" : "matches"} · Enter to go`;
    else if (matches) summary = "No matching cards";
    message("spaces-matches", summary);
    if (result?.unindexedLinks) {
      const unindexed = result.unindexedLinks;
      message(
        "spaces-status",
        `Link text unavailable for ${unindexed} ${unindexed === 1 ? "card" : "cards"}.`,
      );
    }
    if (viewMode === "library") renderLibrary();
  }

  function showNextMatch() {
    const nodes = (matches ?? []).map((id) => $("space-card-" + id)).filter(Boolean);
    if (!nodes.length) return;
    matchCursor = (matchCursor + 1) % nodes.length;
    centerOn(nodes[matchCursor]);
  }

  function queueSearch() {
    clearTimeout(searchTimer);
    searchGeneration++;
    searchPending = busy;
    if (!active || busy) return;
    searchTimer = setTimeout(async () => {
      const generation = searchGeneration + 1;
      try {
        message("spaces-error", "");
        await applySearch();
      } catch (error) {
        if (active && generation === searchGeneration) message("spaces-error", error.message);
      }
    }, 180);
  }

  searchInput.addEventListener("input", queueSearch);

  document.addEventListener("copy", (event) => {
    if (
      section.hidden ||
      editor.open ||
      event.target.closest?.("input, textarea, [contenteditable]")
    )
      return;
    const chosen = selectedElements();
    if (!selectedFrame || !chosen.length) return;
    const payload = cloneElements(chosen, 0, 0, selectedFrame.elements);
    event.clipboardData?.setData("application/x-pimi-elements", JSON.stringify(payload));
    event.preventDefault();
    message("spaces-status", "Copied.");
  });

  function tryPasteCopiedElements(rawElements) {
    if (!rawElements) return false;
    try {
      const parsed = JSON.parse(rawElements);
      if (!Array.isArray(parsed) || !parsed.length) return false;
      const at = pointer ?? viewCenter();
      const target = selectedFrame ?? nearbyFrame(at) ?? newFrame(at);
      if (target.elements.length + parsed.length > MAX_ELEMENTS) {
        message("spaces-error", "This drawing is full.");
        return true;
      }
      const box = contentBounds(parsed);
      const before = snapshot(target);
      const dx = box ? at.x - target.at.x - (box.x + box.w / 2) : 24;
      const dy = box ? at.y - target.at.y - (box.y + box.h / 2) : 24;
      const copies = cloneElements(parsed, dx, dy, parsed);
      target.elements.push(...copies);
      finish(target, before);
      selectCard(target.node);
      selectElements(
        target,
        copies.map((entry) => entry.id),
      );
      return true;
    } catch {
      return false;
    }
  }

  document.addEventListener("paste", (event) => {
    if (
      section.hidden ||
      editor.open ||
      event.target.closest?.("input, textarea, [contenteditable]")
    )
      return;
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    if (tryPasteCopiedElements(clipboard.getData("application/x-pimi-elements"))) {
      event.preventDefault();
      return;
    }
    const files = [...clipboard.files];
    const note = clipboard.getData("text/plain") || clipboard.getData("text/uri-list");
    if (!files.length && !note.trim()) return;
    event.preventDefault();
    if (busy || !ready) {
      message("spaces-error", "Wait for Spaces to load or finish saving, then paste again.");
      return;
    }
    const at = pointer ?? viewCenter();
    if (files.length) addFiles(files, at);
    else
      void run(async () => {
        const { item } = await api("spaces", { action: "add-note", text: note, at: cardSpot(at) });
        insert(item);
        message("spaces-status", "Added to Spaces.");
      });
  });

  function addFiles(files, at) {
    void run(async () => {
      for (const file of files) {
        if (isPdfFile(file)) {
          if (file.size > MAX_PDF_BYTES) {
            throw new Error("Add a PDF file up to 24 MB.");
          }
        } else if (!imageTypes.has(file.type) || file.size > 4 * 1024 * 1024) {
          throw new Error("Add a PDF up to 24 MB or a PNG, JPEG or WebP image up to 4 MB.");
        }
      }
      let addedPdf = null;
      for (const [index, file] of files.entries()) {
        const spot = at ? cardSpot(at, index * GAP) : undefined;
        if (isPdfFile(file)) {
          message("spaces-status", `Parsing ${file.name}…`);
          const input = { ...(await pdfInput(file)), ...(spot ? { at: spot } : {}) };
          const { item } = await api("spaces", input);
          insert(item);
          addedPdf = item;
        } else {
          const input = { ...(await imageInput(file)), ...(spot ? { at: spot } : {}) };
          const { item } = await api("spaces", input);
          insert(item);
        }
      }
      if (viewMode === "library") renderLibrary();
      message("spaces-status", addedPdf ? "PDF added & indexed." : "Added to Spaces.");
    });
  }

  // ---- Library View (gallery, tags, reading queue & auto-tagging) ----------

  function matchesKindFilter(item, kind) {
    if (kind === "all") return true;
    if (kind === "papers") return item.kind === "pdf" || isPaper(item);
    return item.kind === kind;
  }

  function nextReadingStatus(currentStatus) {
    const idx = STATUS_ORDER.indexOf(currentStatus);
    return STATUS_ORDER[(idx + 1) % STATUS_ORDER.length];
  }

  const LIB_TYPE_DEFS = [
    { id: "all", label: "All Items" },
    { id: "papers", label: "Papers & PDFs" },
    { id: "link", label: "Links" },
    { id: "note", label: "Notes" },
    { id: "drawing", label: "Diagrams" },
    { id: "image", label: "Images" },
  ];

  const LIBRARY_CARD_PALETTE = [
    "sage",
    "sky",
    "lavender",
    "sand",
    "rose",
    "mist",
    "olive",
    "blush",
  ];

  function categoryTone(key) {
    const text = String(key || "paper");
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    return LIBRARY_CARD_PALETTE[hash % LIBRARY_CARD_PALETTE.length];
  }

  function formatCategoryName(tag) {
    return tag
      .split("-")
      .map((part) =>
        part.length <= 3 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1),
      )
      .join(" ");
  }

  function primaryCategoryFor(item) {
    const tags = item.meta?.tags ?? [];
    const topic = tags.find(
      (t) => !["paper", "pdf", "note", "image", "diagram", "article"].includes(t),
    );
    if (topic) return formatCategoryName(topic);
    if (item.kind === "pdf") return "Paper";
    if (isPaper(item)) return "arXiv";
    if (item.kind === "note") return "Note";
    if (item.kind === "drawing") return "Diagram";
    if (item.kind === "image") return "Image";
    return "Article";
  }

  function renderLibraryRail(searchFiltered) {
    const typesWrap = $("spaces-lib-types");
    typesWrap.replaceChildren();
    for (const def of LIB_TYPE_DEFS) {
      const count = searchFiltered.filter((item) => matchesKindFilter(item, def.id)).length;
      const btn = button("spaces-lib-nav-btn", "", () => {
        Object.assign(libFilter, { kind: def.id, status: null, tag: null });
        renderLibrary();
      });
      btn.setAttribute(
        "aria-pressed",
        String(libFilter.kind === def.id && !libFilter.status && !libFilter.tag),
      );
      btn.append(
        element("span", "spaces-lib-nav-label", def.label),
        element("span", "spaces-lib-nav-count", String(count)),
      );
      typesWrap.append(btn);
    }

    const statusWrap = $("spaces-lib-statuses");
    statusWrap.replaceChildren();
    for (const st of STATUS_ORDER) {
      const count = searchFiltered.filter((item) => item.meta?.readingStatus === st).length;
      const btn = button("spaces-lib-nav-btn", "", () => {
        Object.assign(libFilter, {
          kind: "all",
          status: libFilter.status === st ? null : st,
          tag: null,
        });
        renderLibrary();
      });
      btn.setAttribute("aria-pressed", String(libFilter.status === st));
      const labelWrap = element("span", "spaces-lib-nav-label");
      const dotWrap = element("span", "spaces-status-" + st);
      dotWrap.append(element("span", "spaces-status-dot"));
      labelWrap.append(dotWrap, document.createTextNode(STATUS_LABELS[st]));
      btn.append(labelWrap, element("span", "spaces-lib-nav-count", String(count)));
      statusWrap.append(btn);
    }

    const tagCounts = new Map();
    for (const item of searchFiltered) {
      for (const tag of item.meta?.tags ?? []) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
    const sortedTags = [...tagCounts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    );
    const tagsWrap = $("spaces-lib-tags");
    tagsWrap.replaceChildren();
    if (!sortedTags.length) {
      tagsWrap.append(element("span", "spaces-lib-empty-tags", "No categories yet"));
      return;
    }
    for (const [tag, count] of sortedTags) {
      const btn = button("spaces-lib-nav-btn", "", () => {
        Object.assign(libFilter, {
          kind: "all",
          status: null,
          tag: libFilter.tag === tag ? null : tag,
        });
        renderLibrary();
      });
      btn.setAttribute("aria-pressed", String(libFilter.tag === tag));
      const labelWrap = element("span", "spaces-lib-nav-label");
      const dot = element("span", `spaces-cat-dot spaces-tone-${categoryTone(tag)}`);
      labelWrap.append(dot, document.createTextNode(formatCategoryName(tag)));
      btn.append(labelWrap, element("span", "spaces-lib-nav-count", String(count)));
      tagsWrap.append(btn);
    }
  }

  function libraryCardMetaLabel(item) {
    if (item.kind === "pdf") return `${item.pageCount} pp`;
    if (isPaper(item)) return "arXiv";
    if (item.kind === "drawing") return "Diagram";
    if (item.kind === "note") return "Note";
    if (item.kind === "image") return "Image";
    return URL.parse(item.url)?.hostname.replace(/^www\./, "") ?? "Web";
  }

  function libraryItemSnippet(item) {
    if (item.kind === "pdf") return item.excerpt;
    if (item.kind === "note") return item.text;
    return item.preview?.text || item.url || "";
  }

  function buildLibraryCard(item) {
    const category = primaryCategoryFor(item);
    const tone = categoryTone(category.toLowerCase());
    const cardEl = element("article", `spaces-lib-card spaces-card-tone-${tone}`);
    cardEl.tabIndex = 0;
    cardEl.addEventListener("click", (event) => {
      if (event.target.closest("button")) return;
      openCard(item);
    });
    cardEl.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openCard(item);
      }
    });

    const top = element("div", "spaces-lib-card-top");
    const eyebrow = element("div", "spaces-lib-eyebrow");
    eyebrow.append(
      element("span", "spaces-lib-year-badge", libraryCardMetaLabel(item)),
      element("span", "spaces-lib-cat-label", category),
    );
    top.append(eyebrow);

    const st = item.meta?.readingStatus;
    const statusBtn = button(
      "spaces-lib-status-btn" + (st ? " spaces-status-" + st : ""),
      "",
      (event) => {
        event.stopPropagation();
        const next = nextReadingStatus(st);
        void (async () => {
          try {
            const { item: updated } = await api("spaces", {
              action: "update-meta",
              id: item.id,
              readingStatus: next,
            });
            applyUpdatedItem(updated);
          } catch (error) {
            message("spaces-error", error.message);
          }
        })();
      },
    );
    statusBtn.title = "Click to change reading status";
    if (st) statusBtn.append(element("span", "spaces-status-dot"));
    statusBtn.append(document.createTextNode(st ? STATUS_LABELS[st] : "Queue"));
    top.append(statusBtn);
    cardEl.append(top, element("h3", "spaces-lib-card-title", itemDisplayTitle(item)));

    if (item.kind === "image" || item.kind === "drawing") {
      const img = element("img", "spaces-lib-card-thumb");
      img.src = imageUrl(item.id, item.kind === "drawing" ? item.updatedAt : undefined);
      img.alt = itemDisplayTitle(item);
      img.loading = "lazy";
      cardEl.append(img);
    } else {
      const snippet = libraryItemSnippet(item);
      if (snippet) cardEl.append(element("p", "spaces-lib-card-body", snippet));
    }

    const foot = element("div", "spaces-lib-card-foot");
    const hasNote = Boolean(item.meta?.note?.trim());
    const footMeta = element("span", "spaces-lib-foot-meta");
    if (hasNote) {
      footMeta.append(element("span", "spaces-lib-note-dot"), document.createTextNode("1 note"));
    } else {
      footMeta.textContent = date.format(new Date(item.updatedAt));
    }
    foot.append(footMeta);

    const actions = element("div", "spaces-lib-card-actions");
    actions.append(
      button("spaces-lib-card-action", "Canvas", () => {
        applyViewMode("canvas");
        const node = $("space-card-" + item.id);
        if (node) {
          centerOn(node);
          selectCard(node);
        }
      }),
    );
    foot.append(actions);
    cardEl.append(foot);
    return cardEl;
  }

  function sortLibraryItems(list) {
    if (libFilter.sort === "title") {
      return [...list].sort((a, b) =>
        itemDisplayTitle(a).localeCompare(itemDisplayTitle(b), undefined, { sensitivity: "base" }),
      );
    }
    if (libFilter.sort === "status") {
      const rank = (item) => {
        const idx = STATUS_ORDER.indexOf(item.meta?.readingStatus);
        return idx === -1 ? 99 : idx;
      };
      return [...list].sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt));
    }
    return [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  function renderLibrary() {
    const all = [...items.values()];
    const matchSet = matches ? new Set(matches) : null;
    const searchFiltered = matchSet ? all.filter((item) => matchSet.has(item.id)) : all;
    renderLibraryRail(searchFiltered);

    const filtered = searchFiltered.filter((item) => {
      if (libFilter.status) return item.meta?.readingStatus === libFilter.status;
      if (libFilter.tag) return (item.meta?.tags ?? []).includes(libFilter.tag);
      return matchesKindFilter(item, libFilter.kind);
    });
    const visible = sortLibraryItems(filtered);

    let heading = "My Library";
    if (libFilter.status) heading = STATUS_LABELS[libFilter.status];
    else if (libFilter.tag) heading = formatCategoryName(libFilter.tag);
    else if (libFilter.kind !== "all") {
      heading = LIB_TYPE_DEFS.find((d) => d.id === libFilter.kind)?.label ?? "My Library";
    }
    $("spaces-lib-title").textContent = heading;
    $("spaces-lib-count").textContent = `Items (${visible.length})`;

    const grid = $("spaces-lib-grid");
    grid.replaceChildren();
    $("spaces-lib-empty").hidden = visible.length > 0;
    for (const item of visible) grid.append(buildLibraryCard(item));
  }

  $("spaces-mode-canvas").addEventListener("click", () => applyViewMode("canvas"));
  $("spaces-mode-library").addEventListener("click", () => applyViewMode("library"));
  $("spaces-lib-sort").addEventListener("change", (event) => {
    libFilter = { ...libFilter, sort: event.target.value };
    renderLibrary();
  });
  autoTagToggle.addEventListener("change", () => {
    const enabled = autoTagToggle.checked;
    spacesSettings = { autoTag: enabled };
    void (async () => {
      try {
        const { settings } = await api("spaces", { action: "set-settings", autoTag: enabled });
        spacesSettings = settings;
        autoTagToggle.checked = settings.autoTag;
        message("spaces-status", enabled ? "Auto-tagging enabled." : "Auto-tagging paused.");
      } catch (error) {
        autoTagToggle.checked = !enabled;
        message("spaces-error", error.message);
      }
    })();
  });
  $("spaces-lib-autotag-all").addEventListener("click", () => {
    void run(async () => {
      message("spaces-status", "Auto-tagging library…");
      const { updated, items: fresh } = await api("spaces", { action: "auto-tag" });
      if (Array.isArray(fresh)) reconcileCards(fresh);
      renderLibrary();
      message(
        "spaces-status",
        updated
          ? `Auto-tagged ${updated} ${updated === 1 ? "item" : "items"}.`
          : "All items already tagged.",
      );
    });
  });

  // Reader modal controls: mode switcher, title editing, status, tags, auto-tag & persistent notes
  for (const tab of readerModes.querySelectorAll("[data-reader-mode]")) {
    tab.addEventListener("click", () => {
      readerMode = tab.dataset.readerMode;
      try {
        localStorage.setItem(READER_MODE_KEY, readerMode);
      } catch {
        // Ignore storage errors.
      }
      updatePaperReader();
    });
  }
  $("spaces-toggle-notes").addEventListener("click", () => {
    notesDrawerOpen = !notesDrawerOpen;
    updateNotesDrawerVisibility();
  });
  titleInput.addEventListener("change", () => {
    if (!current) return;
    const nextTitle = titleInput.value.trim();
    $("spaces-card-title").textContent = nextTitle || itemDisplayTitle(current);
    void saveCurrentMeta({ title: nextTitle }, { silent: true });
  });
  titleInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      titleInput.blur();
    }
  });
  $("spaces-card-form").addEventListener("submit", (event) => {
    event.preventDefault();
  });
  window.addEventListener("resize", () => {
    if (editor.open) updatePaperReader();
  });
  statusSelect.addEventListener("change", () => {
    if (!current) return;
    const val = statusSelect.value;
    let readingStatus;
    if (val === "") readingStatus = null;
    else if (STATUS_ORDER.includes(val)) readingStatus = val;
    if (readingStatus !== undefined) {
      void saveCurrentMeta({ readingStatus }, { silent: true });
    }
  });
  tagInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    if (!current) return;
    const raw = tagInput.value.replace(/^#+/, "").trim().toLowerCase();
    tagInput.value = "";
    if (!raw) return;
    const existing = current.meta?.tags ?? [];
    if (existing.includes(raw)) return;
    if (existing.length >= 20) {
      message("spaces-card-error", "Up to 20 tags per item.");
      return;
    }
    const next = [...existing, raw];
    current = { ...current, meta: { ...current.meta, tags: next } };
    renderCardTags(current);
    void saveCurrentMeta({ tags: next }, { silent: true });
  });
  $("spaces-card-autotag").addEventListener("click", () => {
    if (!current) return;
    const id = current.id;
    void (async () => {
      try {
        const { item } = await api("spaces", { action: "auto-tag", id });
        applyUpdatedItem(item);
        message("spaces-status", "Tags updated.");
      } catch (error) {
        message("spaces-card-error", error.message);
      }
    })();
  });
  noteTextarea.addEventListener("input", () => {
    if (!current) return;
    noteDirtyId = current.id;
    $("spaces-note-save-state").textContent = "Saving…";
    clearTimeout(noteSaveTimer);
    noteSaveTimer = setTimeout(() => flushPendingNoteSave(), 550);
  });
  noteTextarea.addEventListener("blur", () => flushPendingNoteSave());

  $("spaces-image").addEventListener("click", () => $("spaces-image-file").click());
  $("spaces-image-file").addEventListener("change", (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    if (files.length) addFiles(files, viewCenter());
  });
  $("spaces-pdf").addEventListener("click", () => $("spaces-pdf-file").click());
  $("spaces-lib-add-pdf").addEventListener("click", () => $("spaces-pdf-file").click());
  $("spaces-pdf-file").addEventListener("change", (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    if (files.length) addFiles(files, viewMode === "canvas" ? viewCenter() : undefined);
  });

  // Drag-and-drop PDFs or images anywhere onto Spaces (Canvas or Library)
  let dragDepth = 0;
  section.addEventListener("dragenter", (event) => {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    dragDepth++;
    section.classList.add("spaces-drop-active");
  });
  section.addEventListener("dragover", (event) => {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  section.addEventListener("dragleave", (event) => {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) section.classList.remove("spaces-drop-active");
  });
  section.addEventListener("drop", (event) => {
    dragDepth = 0;
    section.classList.remove("spaces-drop-active");
    const files = [...(event.dataTransfer?.files ?? [])];
    if (!files.length) return;
    event.preventDefault();
    if (busy || !ready) {
      message("spaces-error", "Wait for Spaces to finish loading, then drop again.");
      return;
    }
    const at = viewMode === "canvas" ? toWorld(event.clientX, event.clientY) : undefined;
    addFiles(files, at);
  });
  for (const control of section.querySelectorAll(".spaces-tool[data-tool]"))
    control.addEventListener("click", () => {
      if (
        control.dataset.tool === "icon" &&
        tool === "icon" &&
        !iconPicker.hidden &&
        !iconSwapMode
      ) {
        setTool("select");
        return;
      }
      setTool(control.dataset.tool);
    });
  for (const swatch of colors.querySelectorAll("[data-color]"))
    swatch.addEventListener("click", () => setColor(swatch.dataset.color));
  swapIconBtn.addEventListener("click", () => openIconPicker({ swap: true }));
  iconPickerClose.addEventListener("click", () => {
    closeIconPicker();
    if (tool === "icon") setTool("select");
  });
  iconSearchInput.addEventListener("input", () => {
    iconQuery = iconSearchInput.value;
    renderIconPickerGrid();
  });
  iconSearchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeIconPicker();
      if (tool === "icon") setTool("select");
      viewport.focus({ preventScroll: true });
    }
  });
  connectBtn.addEventListener("click", connectSelected);
  mergeBtn.addEventListener("click", mergeSelectedFrames);
  unlinkBtn.addEventListener("click", unlinkSelected);
  detachBtn.addEventListener("click", detachSelected);
  duplicateBtn.addEventListener("click", duplicateSelected);
  $("spaces-zoom-in").addEventListener("click", () =>
    zoomTo(view.z * 1.25, undefined, undefined, true),
  );
  $("spaces-zoom-out").addEventListener("click", () =>
    zoomTo(view.z / 1.25, undefined, undefined, true),
  );
  $("spaces-zoom-reset").addEventListener("click", () => zoomTo(1, undefined, undefined, true));
  $("spaces-zoom-fit").addEventListener("click", () => fit(true));
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      showNextMatch();
    }
  });
  $("spaces-close").addEventListener("click", () => editor.close());
  window.pimiWorkspace?.onSpaceLinkError(() => {
    message("spaces-card-error", "Couldn’t open this link in your browser.");
  });
  window.pimiWorkspace?.onPaperUnavailable?.((url) => {
    if (inlineEmbed(url)?.kind !== "arxiv") return;
    unavailablePapers.add(url);
    for (const slot of world.querySelectorAll('.spaces-embed[data-embed-kind="arxiv"]')) {
      if (sources.get(slot)?.url !== url) continue;
      observer.unobserve(slot);
      slot.replaceChildren();
      slot.hidden = true;
      slot.parentElement.hidden = true;
    }
    updatePaperReader();
  });
  $("spaces-copy").addEventListener(
    "click",
    (event) => void copyReference(current.id, event.currentTarget),
  );
  function confirmRemoval(ids = null) {
    pendingRemovalIds = ids && ids.length > 1 ? ids : null;
    $("spaces-remove-title").textContent = pendingRemovalIds
      ? `Remove ${pendingRemovalIds.length} cards?`
      : "Remove this card?";
    confirmation.returnValue = "";
    confirmation.showModal();
  }
  $("spaces-remove").addEventListener("click", () => confirmRemoval());
  confirmation.addEventListener("close", () => {
    const batch = pendingRemovalIds;
    pendingRemovalIds = null;
    if (confirmation.returnValue !== "remove") return;
    const ids = batch ?? (current ? [current.id] : []);
    if (!ids.length) return;
    clearTimeout(noteSaveTimer);
    noteSaveTimer = 0;
    noteDirtyId = null;
    void run(async () => {
      for (const id of ids) {
        const frame = frames.get($("space-card-" + id));
        if (frame) {
          forget(frame);
          await frame.saving;
        }
        await api("spaces", { action: "remove", id });
        removeCard(id);
        positions.delete(id);
      }
      if (editor.open) editor.close();
      showEmpty();
      if (viewMode === "library") renderLibrary();
      else viewport.focus({ preventScroll: true });
      message("spaces-status", ids.length > 1 ? `${ids.length} cards removed.` : "Card removed.");
    }, "spaces-card-error");
  });

  function dismissCard() {
    if (!editor.open || mutating) return;
    if (confirmation.open) {
      confirmation.close();
      return;
    }
    editor.close();
  }

  // An open card holds one history entry, so the mouse back button and Cmd+[ close it instead
  // of acting on the page behind it. Forward never reopens a card.
  let cardEntry = false;
  function pushCardEntry() {
    if (!cardEntry) history.pushState({ spacesCard: true }, "");
    cardEntry = true;
    window.pimiWorkspace?.setDialogOpen?.(true);
  }
  window.addEventListener("popstate", () => {
    if (!cardEntry) return;
    cardEntry = false;
    dismissCard();
  });
  window.pimiWorkspace?.onCloseDialog?.(dismissCard);

  editor.addEventListener("cancel", (event) => {
    event.preventDefault();
    dismissCard();
  });
  editor.addEventListener("close", () => {
    flushPendingNoteSave();
    window.PimiPaperReader?.unmount();
    reactRoot.hidden = true;
    cardForm.hidden = false;
    editor.classList.remove("spaces-dialog-react");
    updatePaperReader();
    window.pimiWorkspace?.setDialogOpen?.(false);
    if (cardEntry) {
      cardEntry = false;
      history.back();
    }
  });
  $("spaces-dismiss").addEventListener("click", dismissCard);

  // Only a press and release that both land on the backdrop dismiss the card, so a text
  // selection dragged out of the dialog does not. Clicks inside the arXiv iframe never reach
  // this page.
  let pressedBackdrop = false;
  const onBackdrop = (event) => {
    if (event.target !== editor) return false;
    const box = editor.getBoundingClientRect();
    return (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    );
  };
  editor.addEventListener("pointerdown", (event) => {
    pressedBackdrop = onBackdrop(event);
  });
  editor.addEventListener("click", (event) => {
    const dismiss = pressedBackdrop && onBackdrop(event);
    pressedBackdrop = false;
    if (dismiss) dismissCard();
  });

  // ---- Pointer --------------------------------------------------------------------------

  const CURSOR_CLASSES = [
    "spaces-cursor-nwse",
    "spaces-cursor-nesw",
    "spaces-cursor-move",
    "spaces-cursor-crosshair",
  ];

  function clearHoverCursor() {
    viewport.classList.remove(...CURSOR_CLASSES);
  }

  function updateConnectorHoverSnap(event) {
    clearHoverCursor();
    if (event.altKey) {
      clearSnapHighlight();
      return;
    }
    const worldPt = toWorld(event.clientX, event.clientY);
    const hit = findShapeInAnyFrame(worldPt, null, null, snapMargin());
    if (hit) {
      const local = { x: worldPt.x - hit.state.at.x, y: worldPt.y - hit.state.at.y };
      setSnapHighlight(hit.state, hit.shape.id, edge(hit.shape, local));
    } else {
      clearSnapHighlight();
    }
  }

  function selectHandleCursorClass(chosen, frame, local) {
    if (chosen.type === "arrow" || chosen.type === "line") {
      return hitConnectorEndpoint(chosen, indexElements(frame.elements), local)
        ? "spaces-cursor-crosshair"
        : null;
    }
    if (SHAPES.has(chosen.type)) {
      const handle = hitCornerHandle(chosen, local);
      if (handle) {
        return handle.id === "nw" || handle.id === "se"
          ? "spaces-cursor-nwse"
          : "spaces-cursor-nesw";
      }
    }
    if (CONNECTABLE.has(chosen.type) && hitQuickConnectPort(chosen, local)) {
      return "spaces-cursor-crosshair";
    }
    return null;
  }

  function updateHoverCursor(event) {
    if (gesture || spaceHeld) {
      clearHoverCursor();
      return;
    }
    if (tool === "arrow" || tool === "line") {
      updateConnectorHoverSnap(event);
      return;
    }
    if (tool !== "select") {
      clearHoverCursor();
      return;
    }
    const chosenList = selectedFrame ? selectedElements() : [];
    const chosen = chosenList.length === 1 ? chosenList[0] : null;
    const cursorClass =
      chosen && selectedFrame
        ? selectHandleCursorClass(chosen, selectedFrame, localPoint(selectedFrame, event))
        : null;
    clearHoverCursor();
    if (cursorClass) viewport.classList.add(cursorClass);
  }

  function startPan(event, clearSelectionOnClick = false) {
    event.preventDefault();
    cancelViewAnimation();
    gesture = {
      kind: "pan",
      x: event.clientX,
      y: event.clientY,
      from: { ...view },
      moved: false,
      clearSelectionOnClick,
    };
    viewport.setPointerCapture(event.pointerId);
    if (!clearSelectionOnClick) viewport.classList.add("spaces-panning");
  }

  function endPan() {
    if (gesture.moved) {
      justDragged = true;
      setTimeout(() => {
        justDragged = false;
      });
    } else if (gesture.clearSelectionOnClick) {
      selectCard(null);
      selectElement(null, null);
    }
  }

  function startMarquee(event) {
    event.preventDefault();
    cancelViewAnimation();
    const area = viewport.getBoundingClientRect();
    const startWorld = toWorld(event.clientX, event.clientY);
    gesture = {
      kind: "marquee",
      area,
      x: event.clientX,
      y: event.clientY,
      startWorld,
      moved: false,
      additive: event.shiftKey,
      baseCards: event.shiftKey ? new Set(selectedCards) : new Set(),
      baseFrame: event.shiftKey ? selectedFrame : null,
      baseElementIds:
        event.shiftKey && selectedFrame ? new Set(selectedFrame.selectedSet) : new Set(),
    };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add("spaces-gesturing");
  }

  function boxesIntersect(a, b) {
    return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
  }

  function collectMarqueeHits(rect) {
    const matchedFrames = [];
    for (const node of world.querySelectorAll(":scope > .spaces-frame:not([hidden])")) {
      const state = frames.get(node);
      if (!state?.elements.length) continue;
      const byId = indexElements(state.elements);
      const localRect = { x: rect.x - state.at.x, y: rect.y - state.at.y, w: rect.w, h: rect.h };
      const ids = state.elements
        .filter((entry) => elementIntersectsRect(entry, byId, localRect))
        .map((entry) => entry.id);
      if (ids.length) matchedFrames.push({ state, ids });
    }
    const nonFrameHits = cards().filter(
      (node) => !frames.has(node) && boxesIntersect(cardBox(node), rect),
    );
    return { matchedFrames, nonFrameHits };
  }

  function applyMarqueeSelection(matchedFrames, nonFrameHits) {
    const singleFrameEligible =
      matchedFrames.length === 1 &&
      !nonFrameHits.length &&
      (!gesture.additive ||
        !gesture.baseCards.size ||
        (gesture.baseCards.size === 1 && gesture.baseCards.has(matchedFrames[0].state.node)));
    if (singleFrameEligible) {
      const { state, ids } = matchedFrames[0];
      const mergedIds =
        gesture.additive && gesture.baseFrame === state
          ? [...new Set([...gesture.baseElementIds, ...ids])]
          : ids;
      selectCard(state.node);
      selectElements(state, mergedIds);
      return;
    }

    if (
      gesture.additive &&
      !matchedFrames.length &&
      !nonFrameHits.length &&
      gesture.baseFrame &&
      gesture.baseElementIds.size
    ) {
      selectElements(gesture.baseFrame, gesture.baseElementIds);
      return;
    }

    const nextCards = new Set(gesture.additive ? gesture.baseCards : []);
    for (const { state } of matchedFrames) nextCards.add(state.node);
    for (const node of nonFrameHits) nextCards.add(node);

    selectElement(null, null);
    clearSelectedCards();
    for (const node of nextCards) {
      selectedCards.add(node);
      node.classList.add("spaces-selected");
      selectedCard = node;
    }
    updateColors();
  }

  function moveMarquee(event) {
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
    if (!gesture.moved) {
      gesture.moved = true;
      viewport.classList.add("spaces-marquee-active");
    }
    const { area } = gesture;
    marqueeNode.hidden = false;
    marqueeNode.style.left = Math.min(gesture.x, event.clientX) - area.left + "px";
    marqueeNode.style.top = Math.min(gesture.y, event.clientY) - area.top + "px";
    marqueeNode.style.width = Math.abs(dx) + "px";
    marqueeNode.style.height = Math.abs(dy) + "px";

    const curWorld = toWorld(event.clientX, event.clientY);
    const rect = {
      x: Math.min(gesture.startWorld.x, curWorld.x),
      y: Math.min(gesture.startWorld.y, curWorld.y),
      w: Math.abs(curWorld.x - gesture.startWorld.x),
      h: Math.abs(curWorld.y - gesture.startWorld.y),
    };
    const { matchedFrames, nonFrameHits } = collectMarqueeHits(rect);
    applyMarqueeSelection(matchedFrames, nonFrameHits);
  }

  function endMarquee() {
    marqueeNode.hidden = true;
    viewport.classList.remove("spaces-marquee-active");
    if (!gesture.moved && !gesture.additive) {
      selectCard(null);
      selectElement(null, null);
    }
  }

  // A card moves once the pointer travels a few pixels, so a plain click still opens it.
  // Uses GPU translate3d during drag and commits left/top once on pointerup for 60fps smoothness.
  function startCardGesture(event, node) {
    const groupNodes =
      selectedCards.has(node) && selectedCards.size > 1 ? [...selectedCards] : [node];
    const entries = [];
    for (const itemNode of groupNodes) {
      const frame = frames.get(itemNode);
      const from = frame?.at ?? positions.get(itemNode.dataset.id);
      if (from) entries.push({ node: itemNode, from: { ...from } });
    }
    if (!entries.length) return;
    gesture = {
      kind: "card",
      node,
      entries,
      x: event.clientX,
      y: event.clientY,
      dx: 0,
      dy: 0,
      moved: false,
    };
  }

  function moveCard(event) {
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      gesture.moved = true;
      viewport.setPointerCapture(event.pointerId);
      viewport.classList.add("spaces-dragging", "spaces-cursor-move");
      for (const entry of gesture.entries) {
        entry.node.classList.add("spaces-card-lifted");
        lift(entry.node);
      }
    }
    const wdx = Math.round(dx / view.z);
    const wdy = Math.round(dy / view.z);
    gesture.dx = wdx;
    gesture.dy = wdy;
    for (const entry of gesture.entries) {
      entry.node.style.transform = `translate3d(${wdx}px, ${wdy}px, 0)`;
    }
  }

  function endCard() {
    if (!gesture.moved) return;
    const toSave = [];
    for (const entry of gesture.entries) {
      const { node, from } = entry;
      node.style.transform = "";
      node.classList.remove("spaces-card-lifted");
      const at = {
        ...from,
        x: Math.round(clamp(from.x + gesture.dx, -LIMIT, LIMIT)),
        y: Math.round(clamp(from.y + gesture.dy, -LIMIT, LIMIT)),
      };
      place(node, at);
      const id = node.dataset.id;
      if (id) {
        positions.set(id, at);
        toSave.push({ id, at });
      } else if (frames.has(node)) {
        scheduleSave(frames.get(node));
      }
    }
    if (toSave.length) void savePositions(toSave);
    justDragged = true;
    setTimeout(() => {
      justDragged = false;
    });
  }

  // The corner handle. A drawing scales what is drawn in it, keeping its shape; any other card
  // changes width and its content reflows to a new height.
  function startCardResize(event, node) {
    const state = frames.get(node);
    const base = { kind: "card-resize", node, x: event.clientX };
    if (state) {
      const box = contentBounds(state.elements);
      if (!box) return;
      gesture = {
        ...base,
        state,
        box,
        before: snapshot(state),
        source: structuredClone(state.elements),
      };
    } else {
      const from = positions.get(node.dataset.id);
      if (!from) return;
      gesture = { ...base, from, width: node.offsetWidth };
    }
    event.preventDefault();
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add("spaces-resizing");
    lift(node);
  }

  function moveCardResize(event) {
    const dx = (event.clientX - gesture.x) / view.z;
    if (!gesture.state) {
      const w = Math.round(clamp(gesture.width + dx, MIN_CARD_WIDTH, MAX_CARD_WIDTH));
      const at = { ...gesture.from, w };
      positions.set(gesture.node.dataset.id, at);
      place(gesture.node, at);
      return;
    }
    const { state, box, source } = gesture;
    const longest = Math.max(box.w, box.h, 1);
    const scale = clamp((box.w + dx) / Math.max(box.w, 1), 24 / longest, 20_000 / longest);
    state.elements = source.map((entry) => scaleElement(entry, box, scale));
    sizeFrame(state);
  }

  // Scales one element about the top-left of the drawing's content. Text keeps its font size,
  // so only where it sits moves.
  function scaleElement(entry, box, scale) {
    const next = {
      ...entry,
      x: tenth(box.x + (entry.x - box.x) * scale),
      y: tenth(box.y + (entry.y - box.y) * scale),
    };
    if (entry.type !== "text") {
      next.w = tenth(entry.w * scale);
      next.h = tenth(entry.h * scale);
    }
    if (entry.points)
      next.points = entry.points.map(([x, y]) => [tenth(x * scale), tenth(y * scale)]);
    return next;
  }

  function endCardResize() {
    const { node, state } = gesture;
    viewport.classList.remove("spaces-resizing");
    if (state) finish(state, gesture.before);
    else void savePositions([{ id: node.dataset.id, at: positions.get(node.dataset.id) }]);
    justDragged = true;
    setTimeout(() => {
      justDragged = false;
    });
  }

  // Two fingers zoom about their midpoint and pan as it moves: the canvas point first under
  // the midpoint stays under it. A second touch takes over from whatever the first one began.
  const touches = new Map();

  function startPinch() {
    if (gesture) dropGesture();
    cancelViewAnimation();
    const [a, b] = [...touches.values()];
    const area = viewport.getBoundingClientRect();
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    gesture = {
      kind: "pinch",
      area,
      distance: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1),
      z: view.z,
      anchor: {
        x: (mid.x - area.left - view.x) / view.z,
        y: (mid.y - area.top - view.y) / view.z,
      },
    };
  }

  function movePinch() {
    const [a, b] = [...touches.values()];
    const { area, anchor } = gesture;
    const z = clamp(
      (gesture.z * Math.hypot(a.x - b.x, a.y - b.y)) / gesture.distance,
      MIN_ZOOM,
      MAX_ZOOM,
    );
    view.x = (a.x + b.x) / 2 - area.left - anchor.x * z;
    view.y = (a.y + b.y) / 2 - area.top - anchor.y * z;
    view.z = z;
    applyView();
  }

  // Ends the one-finger gesture a pinch interrupts. A stroke being drawn is thrown away, since
  // the second finger means the first was not drawing; a move or resize keeps where it got to.
  function dropGesture() {
    clearSnapHighlight();
    if (gesture.kind === "draw") {
      const { state, element: shape, before } = gesture;
      state.elements = state.elements.filter((entry) => entry !== shape);
      gesture = null;
      finish(state, before);
    } else ends[gesture.kind]?.();
    gesture = null;
    marqueeNode.hidden = true;
    viewport.classList.remove(
      "spaces-panning",
      "spaces-dragging",
      "spaces-resizing",
      "spaces-marquee-active",
      "spaces-gesturing",
      ...CURSOR_CLASSES,
    );
  }

  function movePan(event) {
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.moved && Math.hypot(dx, dy) >= 3) {
      gesture.moved = true;
      viewport.classList.add("spaces-panning");
    }
    view.x = gesture.from.x + dx;
    view.y = gesture.from.y + dy;
    applyView();
  }

  const moves = {
    pan: movePan,
    marquee: moveMarquee,
    card: moveCard,
    draw: moveDraw,
    element: moveElement,
    endpoint: moveEndpoint,
    resize: moveResize,
    "card-resize": moveCardResize,
    pinch: movePinch,
  };
  const ends = {
    pan: endPan,
    marquee: endMarquee,
    card: endCard,
    draw: endDraw,
    element: endElement,
    endpoint: endEndpoint,
    resize: endElement,
    "card-resize": endCardResize,
  };

  // Records a touch; true when it is a second or later finger, which only pinches.
  function extraTouch(event) {
    if (event.pointerType !== "touch") return false;
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touches.size < 2) return false;
    event.preventDefault();
    viewport.setPointerCapture(event.pointerId);
    if (touches.size === 2) startPinch();
    return true;
  }

  function handleSelectPointerDown(event, node) {
    if (event.target.closest(".spaces-resize")) {
      selectCard(node);
      startCardResize(event, node);
      return;
    }
    // Check ONLY overhanging handles (endpoints, quick-connect ports, resize corners) of the
    // currently selected element — never body hits, so cards stacked on top stay clickable.
    const prevSelectedFrame = selectedFrame;
    if (prevSelectedFrame && startHandleGesture(event, prevSelectedFrame)) {
      selectCard(prevSelectedFrame.node);
      return;
    }
    // Plain single-click + drag on empty canvas ALWAYS starts box-select (marquee).
    // On the second click of a double-click (event.detail >= 2), skip starting a marquee or card
    // drag so double-clicking never flashes or sticks the drag/move cursor.
    if (!node) {
      if (event.detail < 2) startMarquee(event);
      return;
    }
    const frame = frames.get(node);
    if (frame) {
      if (event.detail >= 2) {
        clearHoverCursor();
        return;
      }
      if (startElementGesture(event, frame)) {
        selectCard(node);
        return;
      }
      // Clicked empty transparent space inside a frame's bounding box:
      // 1. Shift+click toggles frame multi-selection (for Group / Connect across frames).
      if (event.shiftKey) {
        selectElement(null, null);
        selectCard(node, true);
        return;
      }
      // 2. Check if another overlapping frame underneath has an element right under the cursor.
      const worldPt = toWorld(event.clientX, event.clientY);
      const under = findElementInAnyFrame(worldPt, frame, 7 / view.z);
      if (under && startElementGesture(event, under.state)) {
        selectCard(under.state.node);
        return;
      }
      // 3. If this frame is part of an active multi-card selection, drag the group.
      if (selectedCards.has(node) && selectedCards.size > 1) {
        startCardGesture(event, node);
        return;
      }
      // 4. Otherwise start a marquee box-select so dragging inside empty frame space selects shapes!
      startMarquee(event);
      return;
    }
    selectCard(node, event.shiftKey);
    selectElement(null, null);
    if (event.detail < 2) startCardGesture(event, node);
  }

  // Capture Space+left-click, Hand tool, and middle-click BEFORE child cards/buttons/stickies
  // so holding Space + dragging works 100% reliably anywhere on the canvas.
  viewport.addEventListener(
    "pointerdown",
    (event) => {
      if (touches.size > 0) return;
      const editingTextarea =
        event.target.closest?.("textarea") &&
        document.activeElement === event.target.closest("textarea");
      if (editingTextarea) return;
      if (event.button === 1 || (event.button === 0 && (tool === "hand" || spaceHeld))) {
        event.stopPropagation();
        viewport.focus({ preventScroll: true });
        startPan(event);
      }
    },
    true,
  );

  viewport.addEventListener("pointerdown", (event) => {
    if (extraTouch(event)) return;
    if (gesture?.kind === "pan") return;
    if (event.target.closest("textarea")) return;
    viewport.focus({ preventScroll: true });
    if (event.button === 1 || (event.button === 0 && (tool === "hand" || spaceHeld))) {
      startPan(event);
      return;
    }
    if (event.button !== 0 || mutating || gesture) return;
    const node = event.target.closest(".spaces-card");
    if (DRAW_TOOLS.has(tool)) {
      startDraw(event, node?.classList.contains("spaces-frame") ? node : null);
      return;
    }
    if (tool === "sticky") {
      event.preventDefault();
      newSticky(toWorld(event.clientX, event.clientY));
      setTool("select");
      return;
    }
    handleSelectPointerDown(event, node);
  });

  viewport.addEventListener("pointermove", (event) => {
    if (touches.has(event.pointerId))
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (gesture?.kind === "pinch") {
      if (touches.has(event.pointerId)) movePinch();
      return;
    }
    pointer = toWorld(event.clientX, event.clientY);
    if (gesture) moves[gesture.kind](event);
    else updateHoverCursor(event);
  });

  function endGesture(event) {
    const pinching = gesture?.kind === "pinch";
    touches.delete(event.pointerId);
    // With three fingers down, lifting one pinches with the other two. A single finger left
    // after a pinch does nothing until it lifts too.
    if (pinching && touches.size >= 2) {
      startPinch();
      return;
    }
    if (gesture) ends[gesture.kind]?.();
    gesture = null;
    marqueeNode.hidden = true;
    viewport.classList.remove(
      "spaces-panning",
      "spaces-dragging",
      "spaces-resizing",
      "spaces-marquee-active",
      "spaces-gesturing",
      ...CURSOR_CLASSES,
    );
  }
  viewport.addEventListener("pointerup", endGesture);
  viewport.addEventListener("pointercancel", endGesture);
  viewport.addEventListener("pointerleave", () => {
    if (!gesture) {
      pointer = null;
      clearHoverCursor();
      clearSnapHighlight();
    }
  });
  // The click that ends a drag must not open the card.
  world.addEventListener(
    "click",
    (event) => {
      if (!justDragged) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );

  // Double-click writes: a sticky on the canvas, a label on a shape or connector, loose text
  // inside a drawing.
  viewport.addEventListener("dblclick", (event) => {
    if (gesture && !gesture.moved) gesture = null;
    viewport.classList.remove(
      "spaces-panning",
      "spaces-dragging",
      "spaces-resizing",
      "spaces-marquee-active",
      "spaces-gesturing",
      ...CURSOR_CLASSES,
    );
    if (tool !== "select" || spaceHeld || mutating || event.target.closest("textarea")) return;
    const node = event.target.closest(".spaces-card");
    if (!node) {
      newSticky(toWorld(event.clientX, event.clientY));
      return;
    }
    if (stickies.has(node)) {
      editSticky(node);
      return;
    }
    const frame = frames.get(node);
    if (!frame) return;
    const hit = hitElement(frame.elements, localPoint(frame, event), 7 / view.z);
    if (hit && hit.type !== "pen") {
      selectElement(frame, hit.id);
      editLabel(frame, hit);
    } else if (!hit) {
      setTool("text");
      startDraw(event, node);
    }
  });

  // Two-finger trackpad drag / wheel scrolls pan smoothly in any tool across the whole Spaces
  // view (including over floating overlays); pinch or Ctrl/Cmd+scroll zooms around the pointer.
  section.addEventListener(
    "wheel",
    (event) => {
      if (event.target.closest("dialog, .spaces-library")) return;
      const editable = event.target.closest("textarea, input");
      if (editable && editable === document.activeElement) return;
      event.preventDefault();
      cancelViewAnimation();
      if (event.ctrlKey || event.metaKey) {
        const dy = clamp(event.deltaY, -80, 80);
        zoomTo(view.z * Math.exp(-dy * 0.008), event.clientX, event.clientY);
        return;
      }
      const unit = event.deltaMode === 1 ? 16 : 1;
      view.x -= event.deltaX * unit;
      view.y -= event.deltaY * unit;
      applyView();
    },
    { passive: false },
  );

  // Focus can scroll an overflow-hidden box; keep it at the origin and move the view instead.
  viewport.addEventListener("scroll", () => {
    viewport.scrollTop = 0;
    viewport.scrollLeft = 0;
  });
  world.addEventListener("focusin", (event) => {
    const node = event.target.closest(".spaces-card");
    if (!node || gesture || !node.dataset.id) return;
    const box = node.getBoundingClientRect();
    const area = viewport.getBoundingClientRect();
    const hidden =
      box.right < area.left + 40 ||
      box.left > area.right - 40 ||
      box.bottom < area.top + 40 ||
      box.top > area.bottom - 40;
    if (hidden) centerOn(node);
  });

  // ---- Keys -----------------------------------------------------------------------------

  function clearSpaceHeld() {
    if (!spaceHeld) return;
    spaceHeld = false;
    viewport.classList.remove("spaces-space-held");
  }

  function nudgeSelection(dx, dy) {
    if (selectedFrame?.selectedSet.size) {
      const state = selectedFrame;
      const before = snapshot(state);
      const idSet = new Set(state.selectedSet);
      const byId = indexElements(state.elements);
      for (const entry of state.elements) {
        if (!idSet.has(entry.id)) continue;
        freezeUnselectedConnectorEnds(entry, idSet, byId);
        entry.x = tenth(entry.x + dx);
        entry.y = tenth(entry.y + dy);
      }
      finish(state, before);
      return;
    }
    if (!selectedCards.size) return;
    const toSave = [];
    for (const node of selectedCards) {
      const frame = frames.get(node);
      const from = frame?.at ?? positions.get(node.dataset.id);
      if (!from) continue;
      const at = {
        ...from,
        x: Math.round(clamp(from.x + dx, -LIMIT, LIMIT)),
        y: Math.round(clamp(from.y + dy, -LIMIT, LIMIT)),
      };
      place(node, at);
      const id = node.dataset.id;
      if (id) {
        positions.set(id, at);
        toSave.push({ id, at });
      } else if (frame) {
        scheduleSave(frame);
      }
    }
    if (toSave.length) void savePositions(toSave);
  }

  function reorderSelection(direction) {
    if (!selectedFrame?.selectedSet.size) return;
    const state = selectedFrame;
    const ids = state.selectedSet;
    const before = snapshot(state);
    const chosen = state.elements.filter((e) => ids.has(e.id));
    const rest = state.elements.filter((e) => !ids.has(e.id));
    state.elements = direction > 0 ? [...rest, ...chosen] : [...chosen, ...rest];
    finish(state, before);
  }

  function removeSelected() {
    if (selectedFrame?.selectedSet.size) {
      deleteElement();
      return;
    }
    const cardIds = [...selectedCards].map((node) => node.dataset.id).filter((id) => items.has(id));
    if (cardIds.length > 1) {
      current = items.get(cardIds[0]);
      confirmRemoval(cardIds);
      return;
    }
    const item = items.get(selectedCard?.dataset.id);
    if (!item) return;
    current = item;
    confirmRemoval();
  }

  function editSelected(event) {
    const sticky = event.target.closest?.(".spaces-sticky") ?? selectedCard;
    const chosen = selectedElement();
    if (chosen && chosen.type !== "pen") editLabel(selectedFrame, chosen);
    else if (sticky && stickies.has(sticky)) editSticky(sticky);
    else if (selectedCard && items.has(selectedCard.dataset.id)) {
      const item = items.get(selectedCard.dataset.id);
      if (item.kind === "link" || item.kind === "image" || item.kind === "pdf") openCard(item);
    }
  }

  const shortcuts = {
    v: () => setTool("select"),
    h: () => setTool("hand"),
    p: () => setTool("pen"),
    r: () => setTool("rect"),
    o: () => setTool("ellipse"),
    d: () => setTool("diamond"),
    k: () => {
      if (tool === "icon" && !iconPicker.hidden && !iconSwapMode) setTool("select");
      else setTool("icon");
    },
    a: () => setTool("arrow"),
    l: () => setTool("line"),
    t: () => setTool("text"),
    n: () => setTool("sticky"),
    c: connectSelected,
    u: unlinkSelected,
    "[": () => reorderSelection(-1),
    "]": () => reorderSelection(1),
    i: () => $("spaces-image-file").click(),
    f: () => $("spaces-pdf-file").click(),
    0: () => zoomTo(1, undefined, undefined, true),
    1: () => fit(true),
    "=": () => zoomTo(view.z * 1.25, undefined, undefined, true),
    "+": () => zoomTo(view.z * 1.25, undefined, undefined, true),
    "-": () => zoomTo(view.z / 1.25, undefined, undefined, true),
  };
  function canvasKeys(event) {
    return (
      !section.hidden &&
      viewMode === "canvas" &&
      !editor.open &&
      !confirmation.open &&
      !event.target.closest?.("input, textarea, select, [contenteditable]")
    );
  }
  const keyActions = {
    Delete: removeSelected,
    Backspace: removeSelected,
    Enter: editSelected,
    Escape: () => {
      if (!iconPicker.hidden) {
        closeIconPicker();
      }
      setTool("select");
      selectCard(null);
      selectElement(null, null);
    },
    ArrowUp: (event) => nudgeSelection(0, event.shiftKey ? -10 : -1),
    ArrowDown: (event) => nudgeSelection(0, event.shiftKey ? 10 : 1),
    ArrowLeft: (event) => nudgeSelection(event.shiftKey ? -10 : -1, 0),
    ArrowRight: (event) => nudgeSelection(event.shiftKey ? 10 : 1, 0),
  };
  function handleModifierKey(event, key) {
    if (key === "z") {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return true;
    }
    if (key === "d") {
      event.preventDefault();
      duplicateSelected();
      return true;
    }
    if (key === "g") {
      event.preventDefault();
      if (event.shiftKey) detachSelected();
      else mergeSelectedFrames();
      return true;
    }
    if (key === "a" && selectedFrame?.elements.length) {
      event.preventDefault();
      selectElements(
        selectedFrame,
        selectedFrame.elements.map((entry) => entry.id),
      );
      return true;
    }
    return false;
  }

  const isSpaceKey = (event) => event.code === "Space" || event.key === " ";

  // Handle Space-to-pan in capture phase on window so focused toolbar/card buttons never swallow
  // Space or misfire click events instead of panning the canvas.
  window.addEventListener(
    "keydown",
    (event) => {
      if (!isSpaceKey(event) || event.metaKey || event.ctrlKey || event.altKey) return;
      if (!canvasKeys(event)) return;
      event.preventDefault();
      if (document.activeElement instanceof HTMLButtonElement) {
        document.activeElement.blur();
      }
      if (!spaceHeld) {
        spaceHeld = true;
        viewport.classList.add("spaces-space-held");
      }
    },
    true,
  );
  window.addEventListener(
    "keyup",
    (event) => {
      if (!isSpaceKey(event)) return;
      clearSpaceHeld();
    },
    true,
  );

  document.addEventListener("keydown", (event) => {
    if (!canvasKeys(event) || gesture) return;
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (mod) {
      handleModifierKey(event, key);
      return;
    }
    if (event.altKey || isSpaceKey(event)) return;
    const action = keyActions[event.key] ?? shortcuts[key];
    const allowRepeat = event.key.startsWith("Arrow");
    if (!action || (event.repeat && !allowRepeat) || mutating) return;
    event.preventDefault();
    action(event);
  });
  window.addEventListener("blur", clearSpaceHeld);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearSpaceHeld();
  });
  applyViewImmediate();
  updateColors();
  applyViewMode(viewMode);

  return {
    load,
    resume,
    suspend() {
      active = false;
      clearSpaceHeld();
      clearSnapHighlight();
      stopBackgroundSync();
      cancelViewAnimation();
      clearTimeout(searchTimer);
      searchGeneration++;
      searchPending = false;
      // Typing commits on blur, and the drawings save now instead of after their delay.
      const typing = section.querySelector("textarea:focus");
      typing?.blur();
      for (const node of world.querySelectorAll(":scope > .spaces-frame"))
        void flush(frames.get(node));
      updateEmbedVisibility();
      if (!editor.open) return;
      confirmation.close();
      dismissCard();
      updatePaperReader();
    },
  };
}
