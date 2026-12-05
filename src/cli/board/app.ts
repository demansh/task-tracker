import { watch, type FSWatcher } from "node:fs";
import { emitKeypressEvents } from "node:readline";
import { archiveDone, createTask, loadWorkspace, setStatus, type Workspace } from "../../core/index.ts";
import { openInEditor } from "../editor.ts";
import {
  createBoardState,
  focusTask,
  handleKey,
  withMessage,
  withWorkspace,
  type BoardEffect,
  type BoardKey,
  type BoardState,
} from "./state.ts";
import { renderBoard } from "./view.ts";

const ENTER_ALT_SCREEN = "\x1b[?1049h\x1b[?25l";
const LEAVE_ALT_SCREEN = "\x1b[?25h\x1b[?1049l";
const CURSOR_HOME = "\x1b[H";
const CLEAR_LINE_END = "\x1b[K";
const CLEAR_SCREEN_END = "\x1b[J";
const RELOAD_DEBOUNCE_MS = 150;
const DEFAULT_WIDTH = 120;

const terminalWidth = (): number => process.stdout.columns ?? (Number(process.env.COLUMNS) || DEFAULT_WIDTH);

const shouldUseColors = (): boolean => process.stdout.isTTY && !process.env.NO_COLOR;

export function printBoard(workspace: Workspace): void {
  const lines = renderBoard(createBoardState(workspace), {
    width: terminalWidth(),
    colors: shouldUseColors(),
  });
  console.log(lines.join("\n"));
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

class BoardApp {
  private state: BoardState;
  private watcher: FSWatcher | null = null;
  private reloadTimer: NodeJS.Timeout | null = null;
  private isBusy = false;
  private isSuspended = false;
  private isClosed = false;
  private finish: () => void = () => {};
  private readonly onKeypress = (_input: string | undefined, key: BoardKey | undefined): void => {
    void this.handleKeypress(key ?? { sequence: _input });
  };
  private readonly onResize = (): void => this.draw();
  private readonly restoreTerminal = (): void => this.leaveScreen();

  constructor(workspace: Workspace) {
    this.state = createBoardState(workspace);
  }

  run(): Promise<void> {
    return new Promise((resolve) => {
      this.finish = resolve;
      emitKeypressEvents(process.stdin);
      process.on("exit", this.restoreTerminal);
      process.stdout.on("resize", this.onResize);
      this.enterScreen();
      this.startWatching();
      this.draw();
    });
  }

  private enterScreen(): void {
    process.stdout.write(ENTER_ALT_SCREEN);
    process.stdin.setRawMode(true);
    process.stdin.on("keypress", this.onKeypress);
    process.stdin.resume();
  }

  private leaveScreen(): void {
    process.stdin.off("keypress", this.onKeypress);
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(false);
    }
    process.stdin.pause();
    process.stdout.write(LEAVE_ALT_SCREEN);
  }

  private startWatching(): void {
    try {
      this.watcher = watch(this.state.workspace.root, { recursive: true }, () => this.scheduleReload());
      this.watcher.on("error", () => this.stopWatching());
    } catch {
      this.watcher = null;
    }
  }

  private stopWatching(): void {
    this.watcher?.close();
    this.watcher = null;
  }

  private scheduleReload(): void {
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
    }
    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = null;
      if (!this.isBusy && !this.isSuspended && !this.isClosed) {
        void this.reload().then(() => this.draw());
      }
    }, RELOAD_DEBOUNCE_MS);
  }

  private async reload(): Promise<void> {
    try {
      const workspace = await loadWorkspace(this.state.workspace.root);
      this.state = withWorkspace(this.state, workspace);
      if (workspace.issues.length > 0 && !this.state.message) {
        this.state = withMessage(this.state, `${workspace.issues.length} problem(s) in files; run "tt check"`, true);
      }
    } catch (error) {
      this.state = withMessage(this.state, errorMessage(error), true);
    }
  }

  private draw(): void {
    if (this.isSuspended || this.isClosed) {
      return;
    }
    const lines = renderBoard(this.state, {
      width: terminalWidth(),
      height: process.stdout.rows ?? 30,
      colors: shouldUseColors(),
    });
    process.stdout.write(CURSOR_HOME + lines.map((line) => line + CLEAR_LINE_END).join("\n") + CLEAR_SCREEN_END);
  }

  private async handleKeypress(key: BoardKey): Promise<void> {
    if (this.isBusy) {
      return;
    }
    const result = handleKey(this.state, key);
    this.state = result.state;
    if (result.effect) {
      this.isBusy = true;
      try {
        await this.runEffect(result.effect);
      } catch (error) {
        this.state = withMessage(this.state, errorMessage(error), true);
      } finally {
        this.isBusy = false;
      }
    }
    this.draw();
  }

  private async runEffect(effect: BoardEffect): Promise<void> {
    switch (effect.kind) {
      case "quit":
        this.quit();
        return;
      case "reload":
        await this.reload();
        this.state = withMessage(this.state, "Reloaded");
        return;
      case "move": {
        const task = await setStatus(this.state.workspace, effect.taskId, effect.status);
        this.state = withMessage(focusTask(this.state, task.id), `#${task.id} → ${task.status}`);
        return;
      }
      case "create": {
        const task = await createTask(this.state.workspace, { title: effect.title, storyId: effect.storyId });
        this.state = withMessage(focusTask(this.state, task.id), `Created #${task.id} ${task.title}`);
        return;
      }
      case "open":
        await this.openSuspended(effect.path);
        return;
      case "archiveDone": {
        const archived = await archiveDone(this.state.workspace);
        await this.reload();
        const summary = archived.map((item) => `#${item.id}`).join(" ");
        this.state = withMessage(this.state, archived.length > 0 ? `Archived ${summary}` : "Nothing to archive");
        return;
      }
    }
  }

  private async openSuspended(path: string): Promise<void> {
    this.isSuspended = true;
    this.leaveScreen();
    try {
      await openInEditor(path);
    } finally {
      this.isSuspended = false;
      this.enterScreen();
      await this.reload();
    }
  }

  private quit(): void {
    this.isClosed = true;
    this.stopWatching();
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
    }
    process.stdout.off("resize", this.onResize);
    process.off("exit", this.restoreTerminal);
    this.leaveScreen();
    this.finish();
  }
}

export function runInteractiveBoard(workspace: Workspace): Promise<void> {
  return new BoardApp(workspace).run();
}

export function canRunInteractiveBoard(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}
