import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Moves a file or folder into the host's trash. Rejects when the host has no usable trash. */
export function moveToTrash(target: string): Promise<void> {
  // One move at a time: rename replaces an existing entry, so two same-named items trashed
  // together must not both see the name as free.
  const move = queue.then(() => moveNow(target));
  queue = move.catch(() => {});
  return move;
}

let queue: Promise<void> = Promise.resolve();

async function moveNow(target: string): Promise<void> {
  if (process.platform === "darwin") return moveToMacTrash(target);
  if (process.platform === "win32") return moveToRecycleBin(target);
  return moveToFreedesktopTrash(target);
}

function two(value: number): string {
  return String(value).padStart(2, "0");
}

/** Finder's naming for a name already in the trash: "name HH.MM.SS.ext". */
function uniqueName(name: string, attempt: number): string {
  if (attempt === 0) return name;
  const now = new Date();
  const stamp = `${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`;
  const dot = name.lastIndexOf(".");
  const suffix = attempt > 1 ? ` ${attempt}` : "";
  return dot > 0
    ? `${name.slice(0, dot)} ${stamp}${suffix}${name.slice(dot)}`
    : `${name} ${stamp}${suffix}`;
}

/** Only a missing entry counts as free; any other failure rejects rather than risk an overwrite. */
async function pathExists(candidate: string): Promise<boolean> {
  try {
    await fs.lstat(candidate);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function relocate(source: string, destination: string): Promise<void> {
  try {
    await fs.rename(source, destination);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    // The trash is on another volume: copy, then remove the original.
    await fs.cp(source, destination, { recursive: true, errorOnExist: true, force: false });
    await fs.rm(source, { recursive: true, force: false });
  }
}

async function moveToMacTrash(target: string): Promise<void> {
  const trash = path.join(homedir(), ".Trash");
  await fs.mkdir(trash, { recursive: true });
  const name = path.basename(target);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const destination = path.join(trash, uniqueName(name, attempt));
    if (await pathExists(destination)) continue;
    await relocate(target, destination);
    return;
  }
  throw new Error("Could not find a free name in the Trash");
}

/** The freedesktop.org trash spec: files/ holds the entry, info/ holds its original path. */
async function moveToFreedesktopTrash(target: string): Promise<void> {
  const dataHome = process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share");
  const files = path.join(dataHome, "Trash", "files");
  const info = path.join(dataHome, "Trash", "info");
  await fs.mkdir(files, { recursive: true });
  await fs.mkdir(info, { recursive: true });
  const name = path.basename(target);
  const original = path.resolve(target);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = attempt === 0 ? name : `${name}.${attempt}`;
    const destination = path.join(files, candidate);
    const infoPath = path.join(info, `${candidate}.trashinfo`);
    if ((await pathExists(destination)) || (await pathExists(infoPath))) continue;
    const now = new Date();
    const deleted = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}T${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`;
    const encoded = original.split("/").map(encodeURIComponent).join("/");
    await fs.writeFile(infoPath, `[Trash Info]\nPath=${encoded}\nDeletionDate=${deleted}\n`, {
      flag: "wx",
    });
    try {
      await relocate(target, destination);
    } catch (error) {
      await fs.rm(infoPath, { force: true });
      throw error;
    }
    return;
  }
  throw new Error("Could not find a free name in the trash");
}

async function moveToRecycleBin(target: string): Promise<void> {
  const isDirectory = (await fs.lstat(target)).isDirectory();
  const method = isDirectory ? "DeleteDirectory" : "DeleteFile";
  const script = [
    "Add-Type -AssemblyName Microsoft.VisualBasic",
    `[Microsoft.VisualBasic.FileIO.FileSystem]::${method}($env:PIMI_TRASH_TARGET, 'OnlyErrorDialogs', 'SendToRecycleBin')`,
  ].join("; ");
  await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    env: { ...process.env, PIMI_TRASH_TARGET: path.resolve(target) },
    windowsHide: true,
  });
}
