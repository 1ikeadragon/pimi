import { app, Menu, BrowserWindow, ipcMain } from "electron";
import { getActivePimiBrowserWebContentsForHostWindow } from "./browser-webviews/index.js";

interface ShowContextMenuInput {
  kind?: "terminal";
  hasSelection?: boolean;
}

interface ApplicationMenuOptions {
  onNewWindow: () => void;
  onOpenSettings?: () => void;
}

function withBrowserWindow(
  callback: (win: BrowserWindow) => void,
): (_item: Electron.MenuItem, baseWin: Electron.BaseWindow | undefined) => void {
  return (_item, baseWin) => {
    const win = baseWin instanceof BrowserWindow ? baseWin : BrowserWindow.getFocusedWindow();
    if (win) callback(win);
  };
}

interface ReloadableWebContents {
  isLoadingMainFrame(): boolean;
  stop(): void;
  reload(): void;
  reloadIgnoringCache(): void;
}

interface ReloadableWindow {
  webContents: ReloadableWebContents & { id: number };
}

interface ReloadActiveBrowserOrWindowInput {
  win: ReloadableWindow;
  getActiveBrowserContentsForHostWindow: (
    hostWebContentsId: number,
  ) => ReloadableWebContents | null;
  ignoreCache?: boolean;
}

export function reloadActiveBrowserOrWindow({
  win,
  getActiveBrowserContentsForHostWindow,
  ignoreCache = false,
}: ReloadActiveBrowserOrWindowInput): void {
  const browserContents = getActiveBrowserContentsForHostWindow(win.webContents.id);
  if (browserContents) {
    if (ignoreCache) {
      browserContents.reloadIgnoringCache();
      return;
    }
    if (browserContents.isLoadingMainFrame()) {
      browserContents.stop();
      return;
    }
    browserContents.reload();
    return;
  }

  if (ignoreCache) {
    win.webContents.reloadIgnoringCache();
    return;
  }
  win.webContents.reload();
}

/**
 * Menu items that run the app's own keyboard shortcut. The renderer owns those shortcuts (they
 * are rebindable and context-aware), so the item replays the key into the window instead of
 * duplicating the action, and its accelerator is shown but not registered.
 */
function replayShortcut(
  key: string,
): (item: Electron.MenuItem, baseWin?: Electron.BaseWindow) => void {
  return withBrowserWindow((win) => {
    const modifiers: ("meta" | "control")[] = [process.platform === "darwin" ? "meta" : "control"];
    win.webContents.sendInputEvent({ type: "keyDown", keyCode: key, modifiers });
    win.webContents.sendInputEvent({ type: "char", keyCode: key, modifiers });
    win.webContents.sendInputEvent({ type: "keyUp", keyCode: key, modifiers });
  });
}

export interface MenuRecentItem {
  /** Opaque to the menu: handed back to the window when the item is picked. */
  id: string;
  label: string;
  kind: "project" | "file";
}

let recentItems: MenuRecentItem[] = [];

function sendMenuCommand(payload: { command: string; id?: string }) {
  return withBrowserWindow((win) => {
    win.webContents.send("pimi:event:menu-command", { payload });
  });
}

function buildRecentSubmenu(): Electron.MenuItemConstructorOptions[] {
  if (recentItems.length === 0) return [{ label: "No Recent Items", enabled: false }];
  const entry = (item: MenuRecentItem): Electron.MenuItemConstructorOptions => ({
    label: item.label,
    click: sendMenuCommand({ command: "open-recent", id: item.id }),
  });
  const projects = recentItems.filter((item) => item.kind === "project").map(entry);
  const files = recentItems.filter((item) => item.kind === "file").map(entry);
  return [
    ...projects,
    ...(projects.length && files.length ? [{ type: "separator" as const }] : []),
    ...files,
  ];
}

function isRecentItem(value: unknown): value is MenuRecentItem {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.label === "string" &&
    (item.kind === "project" || item.kind === "file")
  );
}

function buildApplicationMenuTemplate(
  options: ApplicationMenuOptions,
  capturing: boolean,
): Electron.MenuItemConstructorOptions[] {
  const isMac = process.platform === "darwin";
  const zoomEnabled = !capturing;

  return [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" as const },
              ...(options.onOpenSettings
                ? [{ label: "Settings…", accelerator: "Cmd+,", click: options.onOpenSettings }]
                : []),
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        ...(!isMac && options.onOpenSettings
          ? [{ label: "Settings…", accelerator: "Ctrl+,", click: options.onOpenSettings }]
          : []),
        {
          label: "Open File…",
          click: sendMenuCommand({ command: "open-file" }),
        },
        {
          label: "Open Folder…",
          accelerator: "CmdOrCtrl+O",
          registerAccelerator: false,
          click: replayShortcut("O"),
        },
        {
          label: "Open Recent",
          submenu: buildRecentSubmenu(),
        },
        { type: "separator" },
        {
          label: "Go to File…",
          accelerator: "CmdOrCtrl+P",
          registerAccelerator: false,
          click: replayShortcut("P"),
        },
        { type: "separator" },
        {
          label: "New Window",
          accelerator: "CmdOrCtrl+Shift+N",
          click: () => {
            options.onNewWindow();
          },
        },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        {
          label: "Zoom In",
          accelerator: "CmdOrCtrl+=",
          enabled: zoomEnabled,
          click: withBrowserWindow((win) => {
            win.webContents.setZoomLevel(win.webContents.getZoomLevel() + 0.5);
          }),
        },
        {
          label: "Zoom Out",
          accelerator: "CmdOrCtrl+-",
          enabled: zoomEnabled,
          click: withBrowserWindow((win) => {
            win.webContents.setZoomLevel(win.webContents.getZoomLevel() - 0.5);
          }),
        },
        {
          label: "Actual Size",
          accelerator: "CmdOrCtrl+Alt+0",
          enabled: zoomEnabled,
          click: withBrowserWindow((win) => {
            win.webContents.setZoomLevel(0);
          }),
        },
        { type: "separator" },
        {
          label: "Reload",
          accelerator: "CmdOrCtrl+R",
          click: withBrowserWindow((win) => {
            reloadActiveBrowserOrWindow({
              win,
              getActiveBrowserContentsForHostWindow: getActivePimiBrowserWebContentsForHostWindow,
            });
          }),
        },
        {
          label: "Force Reload",
          accelerator: "CmdOrCtrl+Shift+R",
          click: withBrowserWindow((win) => {
            reloadActiveBrowserOrWindow({
              win,
              getActiveBrowserContentsForHostWindow: getActivePimiBrowserWebContentsForHostWindow,
              ignoreCache: true,
            });
          }),
        },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Window",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        ...(isMac
          ? [{ type: "separator" as const }, { role: "front" as const }]
          : [
              // Ctrl+W closes a tab in the app, so the menu shows Alt+F4 and
              // registers no key of its own. The system still handles Alt+F4.
              { role: "close" as const, accelerator: "Alt+F4", registerAccelerator: false },
            ]),
      ],
    },
  ];
}

let applicationMenuOptions: ApplicationMenuOptions | null = null;
let capturingShortcut = false;

function rebuildApplicationMenu(): void {
  if (!applicationMenuOptions) return;
  const menu = Menu.buildFromTemplate(
    buildApplicationMenuTemplate(applicationMenuOptions, capturingShortcut),
  );
  Menu.setApplicationMenu(menu);
}

export function setupApplicationMenu(options: ApplicationMenuOptions): void {
  applicationMenuOptions = options;
  rebuildApplicationMenu();

  ipcMain.handle("pimi:menu:showContextMenu", (event, input?: ShowContextMenuInput) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) {
      return;
    }

    if (input?.kind !== "terminal") {
      return;
    }

    const contextMenu = Menu.buildFromTemplate([
      {
        label: "Copy",
        role: "copy",
        enabled: input.hasSelection === true,
      },
      {
        label: "Paste",
        role: "paste",
      },
      {
        type: "separator",
      },
      {
        label: "Select All",
        role: "selectAll",
      },
    ]);

    contextMenu.popup({ window: win });
  });

  // Disable the zoom accelerators while capturing a shortcut so combos like
  // Cmd+- / Cmd+= reach the renderer instead of zooming the window.
  // The window owns the project registry and the files it opened, so it reports the recent list.
  ipcMain.handle("pimi:menu:set-recent", (_event, items: unknown) => {
    recentItems = Array.isArray(items) ? items.filter(isRecentItem).slice(0, 24) : [];
    rebuildApplicationMenu();
  });

  ipcMain.handle("pimi:menu:set-capturing-shortcut", (_event, capturing?: boolean) => {
    capturingShortcut = capturing === true;
    rebuildApplicationMenu();
  });

  // If the renderer reloads mid-capture (e.g. Cmd+R) the renderer-side effect
  // never gets to send `false`, so reset the flag from the main process when a
  // main window finishes loading. Workspace browser webviews are not
  // BrowserWindows, so they don't trigger this.
  app.on("browser-window-created", (_event, win) => {
    win.webContents.on("did-finish-load", () => {
      if (!capturingShortcut) return;
      capturingShortcut = false;
      rebuildApplicationMenu();
    });
  });
}
