import { stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import * as vscode from "vscode";
import { CONFIG_FILE, DEFAULT_TRACKER_DIR, initTracker, loadWorkspace, type Workspace } from "../../src/core/index.ts";

const RELOAD_DEBOUNCE_MS = 150;
const HAS_TRACKER_CONTEXT = "tt.hasTracker";

export const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function resolveTrackerPath(base: string, path: string): string {
  const absolutePath = isAbsolute(path) ? path : resolve(base, path);
  return basename(absolutePath) === CONFIG_FILE ? dirname(absolutePath) : absolutePath;
}

const configuredTrackerPath = (): string => vscode.workspace.getConfiguration("tt").get<string>("trackerPath", "").trim();

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

export class TrackerService implements vscode.Disposable {
  private snapshot: Workspace | null = null;
  private root: string | null = null;
  private rootWatcher: vscode.FileSystemWatcher | null = null;
  private reloadTimer: NodeJS.Timeout | null = null;
  private readonly changeEmitter = new vscode.EventEmitter<Workspace | null>();
  private readonly disposables: vscode.Disposable[] = [];

  readonly onDidChange = this.changeEmitter.event;

  constructor() {
    const configWatcher = vscode.workspace.createFileSystemWatcher(`**/${CONFIG_FILE}`, false, true, false);
    this.disposables.push(
      this.changeEmitter,
      configWatcher,
      configWatcher.onDidCreate(() => void this.locate()),
      configWatcher.onDidDelete(() => void this.locate()),
      vscode.workspace.onDidChangeWorkspaceFolders(() => void this.locate()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("tt.trackerPath")) {
          void this.locate();
        }
      }),
    );
  }

  get current(): Workspace | null {
    return this.snapshot;
  }

  async locate(): Promise<void> {
    const root = await this.findRoot();
    if (root !== this.root) {
      this.root = root;
      this.watchRoot(root);
    }
    await this.reload();
  }

  async reload(): Promise<void> {
    if (this.root === null) {
      this.publish(null);
      return;
    }
    try {
      this.publish(await loadWorkspace(this.root));
    } catch (error) {
      void vscode.window.showErrorMessage(`tt: ${errorMessage(error)}`);
      this.publish(null);
    }
  }

  async mutate<T>(action: (workspace: Workspace) => Promise<T>): Promise<T | undefined> {
    if (this.root === null) {
      void vscode.window.showWarningMessage("tt: no tracker found in this workspace");
      return undefined;
    }
    try {
      return await action(await loadWorkspace(this.root));
    } catch (error) {
      void vscode.window.showErrorMessage(`tt: ${errorMessage(error)}`);
      return undefined;
    } finally {
      await this.reload();
    }
  }

  async init(): Promise<void> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (folders.length === 0) {
      void vscode.window.showWarningMessage("tt: open a folder first");
      return;
    }
    const folder =
      folders.length === 1
        ? folders[0]
        : await vscode.window.showWorkspaceFolderPick({ placeHolder: "Folder to create the tracker in" });
    if (!folder) {
      return;
    }
    const trackerPath = configuredTrackerPath() || (await this.askTrackerDirectory());
    if (!trackerPath) {
      return;
    }
    try {
      const root = await initTracker(resolveTrackerPath(folder.uri.fsPath, trackerPath));
      void vscode.window.showInformationMessage(`tt: tracker initialized in ${root}`);
    } catch (error) {
      void vscode.window.showErrorMessage(`tt: ${errorMessage(error)}`);
    }
    await this.locate();
  }

  dispose(): void {
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
    }
    this.rootWatcher?.dispose();
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }

  private async askTrackerDirectory(): Promise<string | undefined> {
    const answer = await vscode.window.showInputBox({
      prompt: "Tracker folder, relative to the workspace folder",
      value: DEFAULT_TRACKER_DIR,
      validateInput: (value) => (value.trim() === "" ? "Folder must not be empty" : null),
    });
    return answer?.trim() || undefined;
  }

  private publish(workspace: Workspace | null): void {
    this.snapshot = workspace;
    void vscode.commands.executeCommand("setContext", HAS_TRACKER_CONTEXT, workspace !== null);
    this.changeEmitter.fire(workspace);
  }

  private watchRoot(root: string | null): void {
    this.rootWatcher?.dispose();
    this.rootWatcher = null;
    if (root === null) {
      return;
    }
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(root), "**/*"));
    const schedule = (): void => this.scheduleReload();
    watcher.onDidCreate(schedule);
    watcher.onDidChange(schedule);
    watcher.onDidDelete(schedule);
    this.rootWatcher = watcher;
  }

  private scheduleReload(): void {
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
    }
    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = null;
      void this.reload();
    }, RELOAD_DEBOUNCE_MS);
  }

  private async findRoot(): Promise<string | null> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const configured = configuredTrackerPath();
    if (configured) {
      return resolveTrackerPath(folders[0]?.uri.fsPath ?? process.cwd(), configured);
    }
    const candidates = await vscode.workspace.findFiles(`**/${CONFIG_FILE}`, "**/node_modules/**", 20);
    const roots = candidates
      .map((uri) => dirname(uri.fsPath))
      .sort((left, right) => left.split(/[\\/]/).length - right.split(/[\\/]/).length || left.localeCompare(right));
    for (const root of roots) {
      if (await isDirectory(root)) {
        return root;
      }
    }
    return null;
  }
}
