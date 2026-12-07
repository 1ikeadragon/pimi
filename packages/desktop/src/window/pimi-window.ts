// Pimi. PolyForm-Noncommercial-1.0.0.
import { app, BrowserWindow, nativeTheme, shell, WebContentsView } from "electron";
import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readLocalCredentialForTarget } from "@pimi/server/daemon-control";
import { parseAgentDeepLink, type AgentDeepLinkTarget } from "@pimi/protocol/agent-deep-link";
import { isPimiArxivEmbed, isPimiSpaceEmbed, parsePimiSpaceUrl } from "@pimi/protocol/pimi-task";
import type {
  PimiActivitySection,
  PimiDestination as ProtocolPimiDestination,
  PimiReviewSummary,
  PimiVoiceBubbleState,
  PimiVoiceCommandInput,
  PimiVoiceResult,
  PimiWorkspaceSection,
} from "@pimi/protocol/pimi-task";
import type { TaskImportRecord } from "@pimi/protocol/task/types";
import { resolveDesktopDaemonStatus } from "../daemon/daemon-manager.js";
import { createPimiWorkspaceSession } from "./pimi-workspace-session.js";

const AGENT_CONSOLE_URL = "pimi-agents://open";
const APPEARANCE_FILE = "pimi-appearance.json";
// The page keeps Memory and Spaces; tasks and Review are native app screens.
export type PimiDestination = Extract<ProtocolPimiDestination, { view: "memory" | "spaces" }>;
type PageSection = Extract<PimiWorkspaceSection, "memory" | "spaces">;
const DESTINATION_SECTIONS: Record<PimiDestination["view"], PageSection> = {
  memory: "memory",
  spaces: "spaces",
};
const PIMI_APPEARANCES = [
  "system",
  "light",
  "dark",
  "blush",
  "plum",
  "paper",
  "sakura",
  "cel-night",
  "ayu-light",
  "one-dark",
  "nord",
  "gruvbox",
  "catppuccin-mocha",
  "sky-day",
  "sky-dusk",
  "sky-night",
  "sky-dawn",
  "sky-cirrus",
  "sky-mist",
  "sky-gold",
  "sky-aurora",
  "sky-storm",
  "tide",
  "pixel-8bit",
  "game-boy",
  "terminal-green",
  "terminal-amber",
  "ascii-legion",
  "ascii-pool",
  "ascii-aqueduct",
  "ascii-library",
  "ascii-mithraeum",
  "ascii-milky-way",
  "ascii-rider",
  "ascii-winter-forum",
  "ascii-hypogeum",
  "ascii-colossus",
  "ascii-pantheon",
  "ascii-tholos",
  "ascii-arch",
  "ascii-marble-hall",
  "ascii-pyramid",
  "ascii-atrium",
  "ascii-vesuvius",
  "ascii-athena",
  "ascii-ruins",
  "ascii-island",
] as const;
export type PimiAppearance = (typeof PIMI_APPEARANCES)[number];

export interface PimiWorkspaceCustomTheme {
  colorScheme: "light" | "dark";
  background: string;
  canvas: string;
  surface: string;
  sidebar: string;
  toolbar: string;
  raised: string;
  hover: string;
  selected: string;
  line: string;
  controlLine: string;
  text: string;
  muted: string;
  accent: string;
  accentHover: string;
  accentText: string;
  focus: string;
  hasBackdrop?: boolean;
}

const PIMI_APPEARANCE_BACKGROUNDS: Record<Exclude<PimiAppearance, "system">, string> = {
  light: "#ffffff",
  dark: "#0e0e10",
  blush: "#faf7f6",
  plum: "#232224",
  paper: "#f7f2e8",
  sakura: "#f7edf5",
  "cel-night": "#171a2c",
  "ayu-light": "#f3f4f5",
  "one-dark": "#21252b",
  nord: "#292f3a",
  gruvbox: "#212323",
  "catppuccin-mocha": "#181825",
  "sky-day": "#eff6fa",
  "sky-dusk": "#0f0705",
  "sky-night": "#050508",
  "sky-dawn": "#faf2ec",
  "sky-cirrus": "#d9e6f5",
  "sky-mist": "#d6dedf",
  "sky-gold": "#f6daac",
  "sky-aurora": "#0d212a",
  "sky-storm": "#2b3038",
  tide: "#050e12",
  "pixel-8bit": "#141524",
  "game-boy": "#082408",
  "terminal-green": "#080b09",
  "terminal-amber": "#0b0804",
  "ascii-legion": "#110d09",
  "ascii-pool": "#100c0f",
  "ascii-aqueduct": "#0e0e0f",
  "ascii-library": "#f9f5ee",
  "ascii-mithraeum": "#110a12",
  "ascii-milky-way": "#0a0d12",
  "ascii-rider": "#f9f0ee",
  "ascii-winter-forum": "#f4f2f5",
  "ascii-hypogeum": "#120c0a",
  "ascii-colossus": "#120a0a",
  "ascii-pantheon": "#080d14",
  "ascii-tholos": "#f9f3ee",
  "ascii-arch": "#f0f1f7",
  "ascii-marble-hall": "#f6f4f1",
  "ascii-pyramid": "#140d08",
  "ascii-atrium": "#f7f0f3",
  "ascii-vesuvius": "#140808",
  "ascii-athena": "#f2f3f5",
  "ascii-ruins": "#120e0a",
  "ascii-island": "#120a0b",
};

// These appearances paint one backdrop across the whole window. The workspace view is clear over
// it, so Memory and Spaces sit on the same sky as the rest of the app.
const WINDOW_BACKDROP_APPEARANCES: ReadonlySet<PimiAppearance> = new Set([
  "sky-day",
  "sky-dusk",
  "sky-night",
  "sky-dawn",
  "sky-cirrus",
  "sky-mist",
  "sky-gold",
  "sky-aurora",
  "sky-storm",
  "tide",
  "ascii-legion",
  "ascii-pool",
  "ascii-aqueduct",
  "ascii-library",
  "ascii-mithraeum",
  "ascii-milky-way",
  "ascii-rider",
  "ascii-winter-forum",
  "ascii-hypogeum",
  "ascii-colossus",
  "ascii-pantheon",
  "ascii-tholos",
  "ascii-arch",
  "ascii-marble-hall",
  "ascii-pyramid",
  "ascii-atrium",
  "ascii-vesuvius",
  "ascii-athena",
  "ascii-ruins",
  "ascii-island",
]);

function workspaceViewBackground(appearance: PimiAppearance): string {
  if (customTheme) return customTheme.hasBackdrop ? "#00000000" : customTheme.background;
  if (WINDOW_BACKDROP_APPEARANCES.has(appearance)) return "#00000000";
  const systemMode = nativeTheme.shouldUseDarkColors ? "dark" : "light";
  return PIMI_APPEARANCE_BACKGROUNDS[appearance === "system" ? systemMode : appearance];
}

function isPimiAppearance(value: unknown): value is PimiAppearance {
  return PIMI_APPEARANCES.some((mode) => mode === value);
}
export type WorkspaceLayout = "inline" | "attached" | "hidden";
export interface PimiContentBounds extends Electron.Rectangle {
  sidebar: boolean;
}
interface WorkspaceSurface {
  view: WebContentsView;
  host?: BrowserWindow;
  owner?: BrowserWindow;
  releaseHost?: () => void;
  resizeHost?: () => void;
  options: PimiWindowOptions;
  layout: WorkspaceLayout;
  section: PageSection;
  dialogOpen: boolean;
}
let workspace: WorkspaceSurface | undefined;
let workspaceRuntime: Promise<PimiRuntimeResult> | undefined;
let opening: Promise<WorkspaceSurface> | undefined;
let requestedOwner: BrowserWindow | undefined;
let navigationRequest = 0;
let appearanceWrites: Promise<void> = Promise.resolve();
let customTheme: PimiWorkspaceCustomTheme | null = null;
const consoleBounds = new WeakMap<BrowserWindow, PimiContentBounds>();
const voiceBubbleStates = new WeakMap<BrowserWindow, PimiVoiceBubbleState>();
const VOICE_OFF: PimiVoiceBubbleState = { visible: false, active: false, status: "", level: 0 };

export function updatePimiVoiceBubble(win: BrowserWindow, state: PimiVoiceBubbleState): void {
  voiceBubbleStates.set(win, state);
  if (workspace?.host === win && !workspace.view.webContents.isDestroyed()) {
    workspace.view.webContents.send("pimi:voice:state", state);
  }
}

export function updatePimiContentBounds(win: BrowserWindow, bounds: PimiContentBounds): void {
  consoleBounds.set(win, bounds);
  if (workspace?.host === win) workspace.resizeHost?.();
}

export function getPimiAppearance(): PimiAppearance {
  try {
    const value: unknown = JSON.parse(
      readFileSync(path.join(app.getPath("userData"), APPEARANCE_FILE), "utf8"),
    );
    if (isPimiAppearance(value)) return value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.warn("Could not read Pimi appearance:", error);
    }
  }
  return "system";
}

export async function setPimiAppearance(mode: unknown): Promise<void> {
  if (!isPimiAppearance(mode)) {
    throw new Error("Choose a supported appearance.");
  }
  const save = appearanceWrites.then(async () => {
    const directory = app.getPath("userData");
    const file = path.join(directory, APPEARANCE_FILE);
    const temporary = file + ".tmp";
    await mkdir(directory, { recursive: true });
    await writeFile(temporary, JSON.stringify(mode), { mode: 0o600 });
    await rename(temporary, file);
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send("pimi:appearance:change", mode);
    }
    const contents = workspace?.view.webContents;
    if (workspace && contents && !contents.isDestroyed()) {
      workspace.view.setBackgroundColor(workspaceViewBackground(mode));
      contents.send("pimi:appearance:change", mode);
    }
    return undefined;
  });
  appearanceWrites = save.catch(() => undefined);
  await save;
}

function isCssColorString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64;
}

function sanitizeCustomTheme(value: unknown): PimiWorkspaceCustomTheme | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (raw.colorScheme !== "light" && raw.colorScheme !== "dark") return null;
  const requiredKeys = [
    "background",
    "canvas",
    "surface",
    "sidebar",
    "toolbar",
    "raised",
    "hover",
    "selected",
    "line",
    "controlLine",
    "text",
    "muted",
    "accent",
    "accentHover",
    "accentText",
    "focus",
  ] as const;
  for (const key of requiredKeys) {
    if (!isCssColorString(raw[key])) return null;
  }
  return {
    colorScheme: raw.colorScheme,
    background: raw.background as string,
    canvas: raw.canvas as string,
    surface: raw.surface as string,
    sidebar: raw.sidebar as string,
    toolbar: raw.toolbar as string,
    raised: raw.raised as string,
    hover: raw.hover as string,
    selected: raw.selected as string,
    line: raw.line as string,
    controlLine: raw.controlLine as string,
    text: raw.text as string,
    muted: raw.muted as string,
    accent: raw.accent as string,
    accentHover: raw.accentHover as string,
    accentText: raw.accentText as string,
    focus: raw.focus as string,
    hasBackdrop: raw.hasBackdrop === true,
  };
}

export function setPimiCustomTheme(value: unknown): void {
  customTheme = sanitizeCustomTheme(value);
  const contents = workspace?.view.webContents;
  if (workspace && contents && !contents.isDestroyed()) {
    workspace.view.setBackgroundColor(workspaceViewBackground(getPimiAppearance()));
    contents.send("pimi:appearance:custom", customTheme);
  }
}

interface PimiRuntimeResult {
  origin: string;
  observeWorkspaces(): Promise<void>;
  importTasks(tasks: TaskImportRecord[]): Promise<{ imported: number; skipped: number }>;
  localServerId(): Promise<string>;
  runVoiceCommand(
    input: PimiVoiceCommandInput,
    onStatus: (status: string) => void,
  ): Promise<PimiVoiceResult>;
  close(): Promise<void>;
}

export async function getPimiReviewSummary(
  runtimeDir: string,
  checkout: string,
): Promise<PimiReviewSummary | null> {
  const entry = pathToFileURL(path.join(runtimeDir, "pimi", "git.mjs")).href;
  const { summarizeReviewDirectory } = (await import(entry)) as {
    summarizeReviewDirectory(path: string): Promise<PimiReviewSummary | null>;
  };
  return summarizeReviewDirectory(checkout);
}

interface PimiRuntime {
  startPimi(options: {
    native: boolean;
    dataHome: string;
    getAppearance: () => PimiAppearance;
    connection: () => Promise<DesktopDaemonConnection>;
    onActivity: (section: PimiActivitySection) => void;
  }): Promise<PimiRuntimeResult>;
}

interface PimiWindowOptions {
  runtimeDir: string;
  resolveConsoleWindow: (preferred?: BrowserWindow) => Promise<BrowserWindow>;
  openAgentChat: (target: AgentDeepLinkTarget) => void;
  workspacePreload: string;
}

export interface DesktopDaemonConnection {
  url: string;
  credential?: string;
  localDataCredential?: string;
}

export async function connectToDesktopDaemon(): Promise<DesktopDaemonConnection> {
  if (process.env.PIMI_DESKTOP_DAEMON_URL) return { url: process.env.PIMI_DESKTOP_DAEMON_URL };
  const status = await resolveDesktopDaemonStatus();
  const endpoint = status.listen ?? process.env.PIMI_LISTEN ?? "127.0.0.1:6767";
  const local = readLocalCredentialForTarget(status.home, endpoint) ?? undefined;
  return {
    url: `ws://${endpoint}/ws`,
    credential: status.desktopManaged ? local : undefined,
    localDataCredential: local,
  };
}

function isSuperseded(request: number, owner: BrowserWindow): boolean {
  return request !== navigationRequest || requestedOwner !== owner || owner.isDestroyed();
}

export async function showPimiWindow(
  options: PimiWindowOptions,
  destination?: PimiDestination,
  preferred?: BrowserWindow,
): Promise<void> {
  const request = ++navigationRequest;
  const owner = await options.resolveConsoleWindow(preferred);
  if (request !== navigationRequest) return;
  requestedOwner = owner;
  if (!workspace || workspace.view.webContents.isDestroyed()) {
    opening ??= createWorkspaceSurface(options).finally(() => {
      opening = undefined;
    });
    workspace = await opening;
  }
  if (isSuperseded(request, owner)) return;
  const surface = workspace;
  surface.owner = owner;
  // The page repaints as soon as the view is attached. Hand it the layout and the requested
  // section first and wait until it has applied them, so the first painted frame is the final one
  // and not the previous section in the hidden layout.
  if (surface.host !== owner) {
    const layout = layoutFor(owner);
    if (surface.layout !== layout) sendLayout(surface, layout);
  }
  if (destination) surface.view.webContents.send("pimi:workspace:navigate", destination);
  await flushView(surface.view.webContents);
  if (surface.view.webContents.isDestroyed()) return;
  if (isSuperseded(request, owner)) {
    if (!surface.host) sendLayout(surface, "hidden");
    return;
  }
  const section = destination && DESTINATION_SECTIONS[destination.view];
  if (section && surface.host !== owner) {
    await paintSectionBackdrop(owner, section);
    if (isSuperseded(request, owner)) {
      if (!surface.host) sendLayout(surface, "hidden");
      return;
    }
  }
  attach(surface, owner, section);
  reveal(owner, surface.view);
}

/** Resolves once the page has painted two frames since this call. */
// Let the window paint the section's own backdrop before the view goes over it. Attached at
// once, the view is clear over the previous screen for a frame, and that screen shows through.
async function paintSectionBackdrop(owner: BrowserWindow, section: string): Promise<void> {
  owner.webContents.send("pimi:workspace:section", section);
  await paintedTwice(owner.webContents);
}

function paintedTwice(contents: Electron.WebContents): Promise<void> {
  return contents
    .executeJavaScript(
      "new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))",
    )
    .then(
      () => undefined,
      () => undefined,
    );
}

let flushRequest = 0;
const FLUSH_TIMEOUT_MS = 300;
const PAGE_READY_TIMEOUT_MS = 1500;

/**
 * Resolves once the page has run every message sent to it before this call. IPC to one renderer is
 * ordered, so the reply proves the earlier layout and navigation handlers ran.
 */
function flushView(contents: Electron.WebContents): Promise<void> {
  const id = ++flushRequest;
  return waitForPage(
    contents,
    "pimi:workspace:flushed",
    FLUSH_TIMEOUT_MS,
    (value) => value === id,
    () => contents.send("pimi:workspace:flush", id),
  );
}

/**
 * Waits for the page's main frame to send `channel`. The timeout only keeps an unresponsive page
 * from blocking the open; the view then shows whatever state it has.
 */
async function waitForPage(
  contents: Electron.WebContents,
  channel: string,
  timeoutMs: number,
  accepts: (value: unknown) => boolean,
  start?: () => void,
): Promise<void> {
  let listener: ((event: Electron.IpcMainEvent, value: unknown) => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve) => {
      listener = (event, value) => {
        if (event.senderFrame === contents.mainFrame && accepts(value)) resolve();
      };
      timer = setTimeout(resolve, timeoutMs);
      contents.ipc.on(channel, listener);
      start?.();
    });
  } finally {
    clearTimeout(timer);
    if (listener) contents.ipc.removeListener(channel, listener);
  }
}

function layoutFor(win: BrowserWindow): WorkspaceLayout {
  return consoleBounds.get(win)?.sidebar ? "inline" : "attached";
}

export function hidePimiWorkspace(win?: BrowserWindow): void {
  if (!win || requestedOwner === win) requestedOwner = undefined;
  const surface = workspace;
  if (!surface?.host) return;
  if (win && surface.host !== win) return;
  const host = surface.host;
  surface.releaseHost?.();
  if (!host.isDestroyed()) host.webContents.focus();
  sendLayout(surface, "hidden");
}

function reveal(win: BrowserWindow, view?: WebContentsView): void {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  (view?.webContents ?? win.webContents).focus();
}

function sendLayout(surface: WorkspaceSurface, layout: WorkspaceLayout): void {
  surface.layout = layout;
  if (!surface.view.webContents.isDestroyed())
    surface.view.webContents.send("pimi:workspace:layout", layout);
}

function closeIfUnhosted(surface: WorkspaceSurface): void {
  if (surface.host || BrowserWindow.getAllWindows().length > 0) return;
  if (!surface.view.webContents.isDestroyed()) surface.view.webContents.close();
}

function attach(
  surface: WorkspaceSurface,
  win: BrowserWindow,
  destinationSection?: PimiWorkspaceSection,
): void {
  if (surface.host === win) return;
  surface.releaseHost?.();
  surface.host = win;
  const sendSection = () => {
    win.webContents.send("pimi:workspace:section", surface.section);
  };
  const notifyWorkspaceClick = () => {
    if (!win.isDestroyed()) win.webContents.send("pimi:workspace:click");
  };
  // The window hears about the section before the view goes on top: under a clear view (backdrop
  // themes) the window hides the content it covers, and should start doing so first.
  if (destinationSection) {
    win.webContents.send("pimi:workspace:section", destinationSection);
  } else {
    sendSection();
  }
  win.contentView.addChildView(surface.view);
  surface.view.webContents.send("pimi:voice:state", voiceBubbleStates.get(win) ?? VOICE_OFF);
  win.webContents.on("did-finish-load", sendSection);
  surface.view.webContents.ipc.on("pimi:workspace:click", notifyWorkspaceClick);
  const resize = () => {
    const [width, height] = win.getContentSize();
    const top = process.platform !== "darwin" ? 38 : 0;
    const content = consoleBounds.get(win);
    const zoom = win.webContents.getZoomFactor();
    const x = Math.min(width, Math.max(0, Math.round((content?.x ?? 0) * zoom)));
    const y = Math.min(height, Math.max(top, Math.round((content?.y ?? 0) * zoom)));
    const right = content ? Math.round((content.x + content.width) * zoom) : width;
    const bottom = content ? Math.round((content.y + content.height) * zoom) : height;
    surface.view.setBounds({
      x,
      y,
      width: Math.max(0, Math.min(right, width) - x),
      height: Math.max(0, Math.min(bottom, height) - y),
    });
    const layout = layoutFor(win);
    if (surface.layout !== layout) sendLayout(surface, layout);
  };
  const closed = () => {
    if (surface.owner === win) surface.owner = undefined;
    surface.releaseHost?.();
    sendLayout(surface, "hidden");
    closeIfUnhosted(surface);
  };
  surface.releaseHost = () => {
    win.removeListener("resize", resize);
    win.removeListener("closed", closed);
    surface.view.webContents.ipc.removeListener("pimi:workspace:click", notifyWorkspaceClick);
    if (!win.isDestroyed()) {
      win.contentView.removeChildView(surface.view);
      win.webContents.removeListener("did-finish-load", sendSection);
      win.webContents.send("pimi:workspace:section", null);
    }
    surface.host = undefined;
    surface.releaseHost = undefined;
    surface.resizeHost = undefined;
  };
  surface.resizeHost = resize;
  win.on("resize", resize);
  win.once("closed", closed);
  resize();
}

async function createWorkspaceRuntime(runtimeDir: string): Promise<PimiRuntimeResult> {
  const entry = pathToFileURL(path.join(runtimeDir, "pimi", "server.mjs")).href;
  const { startPimi } = (await import(entry)) as PimiRuntime;
  const runtime = await startPimi({
    native: true,
    dataHome: app.getPath("userData"),
    getAppearance: getPimiAppearance,
    connection: connectToDesktopDaemon,
    onActivity: (section) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send("pimi:workspace:activity", section);
      }
    },
  });
  app.once("will-quit", () => {
    void runtime.close().catch(console.error);
  });
  return runtime;
}

export function initializePimiWorkspace(runtimeDir: string): Promise<PimiRuntimeResult> {
  workspaceRuntime ??= createWorkspaceRuntime(runtimeDir).catch((error) => {
    workspaceRuntime = undefined;
    throw error;
  });
  return workspaceRuntime;
}

async function createWorkspaceSurface(options: PimiWindowOptions): Promise<WorkspaceSurface> {
  const runtime = await initializePimiWorkspace(options.runtimeDir);
  const view = new WebContentsView({
    webPreferences: {
      preload: options.workspacePreload,
      session: createPimiWorkspaceSession(runtime.origin),
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      sandbox: true,
      plugins: true,
    },
  });
  view.setBackgroundColor(workspaceViewBackground(getPimiAppearance()));
  const surface: WorkspaceSurface = {
    view,
    options,
    layout: "hidden",
    section: "memory",
    dialogOpen: false,
  };
  const contents = view.webContents;
  const cleanupUnhosted = () => {
    closeIfUnhosted(surface);
  };
  const syncSystemTheme = () => {
    if (customTheme || getPimiAppearance() !== "system" || contents.isDestroyed()) return;
    surface.view.setBackgroundColor(workspaceViewBackground("system"));
    contents.send("pimi:appearance:change", "system");
  };
  app.on("window-all-closed", cleanupUnhosted);
  nativeTheme.on("updated", syncSystemTheme);
  contents.once("destroyed", () => {
    app.removeListener("window-all-closed", cleanupUnhosted);
    nativeTheme.removeListener("updated", syncSystemTheme);
    surface.releaseHost?.();
    if (workspace === surface) workspace = undefined;
  });
  contents.ipc.on("pimi:workspace:section", (event, section: unknown) => {
    if (event.senderFrame !== contents.mainFrame) return;
    if (section !== "memory" && section !== "spaces") return;
    if (section === surface.section) return;
    surface.section = section;
    surface.host?.webContents.send("pimi:workspace:section", section);
  });
  contents.ipc.on("pimi:workspace:dialog", (event, open: unknown) => {
    if (event.senderFrame === contents.mainFrame) surface.dialogOpen = open === true;
  });
  contents.ipc.on("pimi:voice:toggle", (event) => {
    if (
      event.senderFrame !== contents.mainFrame ||
      new URL(event.senderFrame.url).origin !== runtime.origin ||
      !surface.host ||
      surface.host.isDestroyed()
    )
      return;
    surface.host.webContents.send("pimi:voice:toggle");
  });
  contents.ipc.on("pimi:voice:dismiss-receipt", (event) => {
    if (
      event.senderFrame !== contents.mainFrame ||
      URL.parse(event.senderFrame.url)?.origin !== runtime.origin ||
      !surface.host ||
      surface.host.isDestroyed()
    )
      return;
    surface.host.webContents.send("pimi:voice:dismiss-receipt");
  });
  contents.on("did-finish-load", () => {
    if (surface.host) sendLayout(surface, surface.layout);
    if (surface.host) {
      contents.send("pimi:voice:state", voiceBubbleStates.get(surface.host) ?? VOICE_OFF);
    }
    contents.send("pimi:appearance:change", getPimiAppearance());
    if (customTheme) contents.send("pimi:appearance:custom", customTheme);
  });
  contents.ipc.on("pimi:workspace:space-link", (event, value: unknown) => {
    if (
      event.senderFrame !== contents.mainFrame ||
      URL.parse(event.senderFrame.url)?.origin !== runtime.origin ||
      surface.section !== "spaces"
    )
      return;
    const url = parsePimiSpaceUrl(value);
    if (url)
      void shell.openExternal(url.href).catch(() => {
        if (!contents.isDestroyed()) contents.send("pimi:workspace:space-link-error");
      });
  });
  contents.ipc.on("pimi:workspace:ask-agent", (event, value: unknown) => {
    if (
      event.senderFrame !== contents.mainFrame ||
      URL.parse(event.senderFrame.url)?.origin !== runtime.origin ||
      typeof value !== "string"
    )
      return;
    const prompt = value.trim().slice(0, 8000);
    if (!prompt) return;
    hidePimiWorkspace(surface.host);
    void options
      .resolveConsoleWindow(surface.owner)
      .then((win) => {
        reveal(win);
        if (!win.isDestroyed()) win.webContents.send("pimi:workspace:ask-agent", prompt);
        return undefined;
      })
      .catch(console.error);
  });
  contents.on("will-frame-navigate", (event) => {
    if (event.isMainFrame) return;
    const url = URL.parse(event.url);
    const currentUrl = URL.parse(event.frame?.url ?? "");
    if (!url || !isPimiSpaceEmbed(url) || (currentUrl && isPimiArxivEmbed(currentUrl))) {
      event.preventDefault();
    }
  });
  contents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== runtime.origin) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    const agent = parseAgentDeepLink(url);
    if (url === AGENT_CONSOLE_URL) {
      hidePimiWorkspace();
      void options.resolveConsoleWindow(surface.owner).then((win) => reveal(win), console.error);
    } else if (agent) {
      hidePimiWorkspace(surface.host);
      options.openAgentChat(agent);
    } else {
      const target = new URL(url);
      if (
        target.protocol === "http:" &&
        target.hostname === "127.0.0.1" &&
        target.port &&
        !target.username &&
        !target.password
      ) {
        void shell.openExternal(target.href);
      }
    }
    return { action: "deny" };
  });
  // The page reports once Memory and Spaces have their first data, so the first open does not
  // show an empty list that fills in a moment later.
  const loaded = waitForPage(contents, "pimi:workspace:ready", PAGE_READY_TIMEOUT_MS, () => true);
  try {
    await contents.loadURL(runtime.origin);
    await loaded;
    return surface;
  } catch (error) {
    contents.close();
    throw error;
  }
}

/** Titlebar back closes a card open in the workspace before it leaves the section. */
export function closePimiWorkspaceDialog(): boolean {
  if (!workspace?.dialogOpen || workspace.view.webContents.isDestroyed()) return false;
  workspace.view.webContents.send("pimi:workspace:close-dialog");
  return true;
}
