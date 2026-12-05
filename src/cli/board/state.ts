import { activeStories, filterTasks, type Task, type TaskFilter, type Workspace } from "../../core/index.ts";

export type StoryFilter = number | "none" | null;

export interface BoardFilter {
  storyId: StoryFilter;
  text: string;
}

export type InputPurpose = "search" | "create";

export type BoardMode =
  | { kind: "browse" }
  | { kind: "input"; purpose: InputPurpose; value: string; previousValue: string };

export interface BoardMessage {
  text: string;
  isError: boolean;
}

export interface BoardState {
  workspace: Workspace;
  filter: BoardFilter;
  mode: BoardMode;
  columnIndex: number;
  rowIndexes: number[];
  message: BoardMessage | null;
}

export interface BoardKey {
  name?: string | undefined;
  sequence?: string | undefined;
  ctrl?: boolean | undefined;
  meta?: boolean | undefined;
  shift?: boolean | undefined;
}

export type BoardEffect =
  | { kind: "move"; taskId: number; status: string }
  | { kind: "open"; path: string }
  | { kind: "create"; title: string; storyId: number | null }
  | { kind: "archiveDone" }
  | { kind: "reload" }
  | { kind: "quit" };

export interface KeyResult {
  state: BoardState;
  effect?: BoardEffect;
}

const LAST_RANK = Number.MAX_SAFE_INTEGER;

export function createBoardState(workspace: Workspace): BoardState {
  return {
    workspace,
    filter: { storyId: null, text: "" },
    mode: { kind: "browse" },
    columnIndex: 0,
    rowIndexes: workspace.config.columns.map(() => 0),
    message: null,
  };
}

export function boardColumns(state: BoardState): Task[][] {
  const { workspace, filter } = state;
  const taskFilter: TaskFilter = {
    ...(filter.storyId !== null ? { storyId: filter.storyId } : {}),
    ...(filter.text ? { text: filter.text } : {}),
  };
  const storyRank = new Map(workspace.stories.map((story, index) => [story.id, index]));
  const rank = (task: Task): number => (task.storyId === null ? LAST_RANK : (storyRank.get(task.storyId) ?? LAST_RANK));
  const visibleTasks = filterTasks(workspace.tasks, taskFilter).sort(
    (left, right) => rank(left) - rank(right) || left.id - right.id,
  );
  return workspace.config.columns.map((column) => visibleTasks.filter((task) => task.status === column));
}

function clampSelection(state: BoardState): BoardState {
  const columns = boardColumns(state);
  const columnIndex = Math.min(Math.max(state.columnIndex, 0), Math.max(columns.length - 1, 0));
  const rowIndexes = columns.map((cards, index) =>
    Math.min(Math.max(state.rowIndexes[index] ?? 0, 0), Math.max(cards.length - 1, 0)),
  );
  return { ...state, columnIndex, rowIndexes };
}

export function selectedTask(state: BoardState): Task | undefined {
  const columns = boardColumns(state);
  return columns[state.columnIndex]?.[state.rowIndexes[state.columnIndex] ?? 0];
}

export function focusTask(state: BoardState, taskId: number): BoardState {
  const columns = boardColumns(state);
  for (const [columnIndex, cards] of columns.entries()) {
    const rowIndex = cards.findIndex((task) => task.id === taskId);
    if (rowIndex >= 0) {
      const rowIndexes = [...state.rowIndexes];
      rowIndexes[columnIndex] = rowIndex;
      return clampSelection({ ...state, columnIndex, rowIndexes });
    }
  }
  return clampSelection(state);
}

export function withWorkspace(state: BoardState, workspace: Workspace): BoardState {
  const selectedId = selectedTask(state)?.id;
  const storyStillExists =
    typeof state.filter.storyId !== "number" ||
    activeStories(workspace).some((story) => story.id === state.filter.storyId);
  const next: BoardState = {
    ...state,
    workspace,
    filter: storyStillExists ? state.filter : { ...state.filter, storyId: null },
    rowIndexes: workspace.config.columns.map((_, index) => state.rowIndexes[index] ?? 0),
  };
  return selectedId === undefined ? clampSelection(next) : focusTask(next, selectedId);
}

export function withMessage(state: BoardState, text: string, isError = false): BoardState {
  return { ...state, message: { text, isError } };
}

function moveCursor(state: BoardState, columnDelta: number, rowDelta: number): BoardState {
  const rowIndexes = [...state.rowIndexes];
  const columnIndex = state.columnIndex + columnDelta;
  rowIndexes[columnIndex] = (rowIndexes[columnIndex] ?? 0) + rowDelta;
  return clampSelection({ ...state, columnIndex, rowIndexes });
}

function moveSelectedTask(state: BoardState, delta: number): KeyResult {
  const task = selectedTask(state);
  const status = state.workspace.config.columns[state.columnIndex + delta];
  if (!task || status === undefined) {
    return { state };
  }
  return { state, effect: { kind: "move", taskId: task.id, status } };
}

function cycleStoryFilter(state: BoardState): BoardState {
  const options: StoryFilter[] = [null, ...activeStories(state.workspace).map((story) => story.id), "none"];
  const nextIndex = (options.indexOf(state.filter.storyId) + 1) % options.length;
  return clampSelection({ ...state, filter: { ...state.filter, storyId: options[nextIndex] ?? null } });
}

function startInput(state: BoardState, purpose: InputPurpose): BoardState {
  const value = purpose === "search" ? state.filter.text : "";
  return { ...state, mode: { kind: "input", purpose, value, previousValue: value } };
}

function isPrintable(sequence: string): boolean {
  return sequence.length > 0 && !/[\u0000-\u001f\u007f]/.test(sequence);
}

function applySearch(state: BoardState, text: string): BoardState {
  return clampSelection({ ...state, filter: { ...state.filter, text } });
}

function handleInputKey(state: BoardState, mode: Extract<BoardMode, { kind: "input" }>, key: BoardKey): KeyResult {
  const browse: BoardState = { ...state, mode: { kind: "browse" } };
  if (key.name === "escape") {
    return { state: mode.purpose === "search" ? applySearch(browse, mode.previousValue) : browse };
  }
  if (key.name === "return" || key.name === "enter") {
    const title = mode.value.trim();
    if (mode.purpose === "create" && title) {
      const storyId = typeof state.filter.storyId === "number" ? state.filter.storyId : null;
      return { state: browse, effect: { kind: "create", title, storyId } };
    }
    return { state: browse };
  }
  let value = mode.value;
  if (key.name === "backspace") {
    value = [...value].slice(0, -1).join("");
  } else if (!key.ctrl && !key.meta && key.sequence && isPrintable(key.sequence)) {
    value += key.sequence;
  } else {
    return { state };
  }
  const next: BoardState = { ...state, mode: { ...mode, value } };
  return { state: mode.purpose === "search" ? applySearch(next, value) : next };
}

function handleBrowseKey(state: BoardState, key: BoardKey): KeyResult {
  const { name, sequence, shift } = key;
  if (sequence === "A" || (name === "a" && shift)) {
    return { state, effect: { kind: "archiveDone" } };
  }
  if (sequence === "<" || ((name === "left" || name === "h") && shift)) {
    return moveSelectedTask(state, -1);
  }
  if (sequence === ">" || ((name === "right" || name === "l") && shift)) {
    return moveSelectedTask(state, 1);
  }
  switch (name) {
    case "q":
      return { state, effect: { kind: "quit" } };
    case "left":
    case "h":
      return { state: moveCursor(state, -1, 0) };
    case "right":
    case "l":
      return { state: moveCursor(state, 1, 0) };
    case "up":
    case "k":
      return { state: moveCursor(state, 0, -1) };
    case "down":
    case "j":
      return { state: moveCursor(state, 0, 1) };
    case "return":
    case "enter":
    case "o":
    case "e": {
      const task = selectedTask(state);
      return task ? { state, effect: { kind: "open", path: task.path } } : { state };
    }
    case "n":
      return { state: startInput(state, "create") };
    case "s":
      return { state: cycleStoryFilter(state) };
    case "c":
      return { state: clampSelection({ ...state, filter: { storyId: null, text: "" } }) };
    case "r":
      return { state, effect: { kind: "reload" } };
    default:
      return sequence === "/" ? { state: startInput(state, "search") } : { state };
  }
}

export function handleKey(state: BoardState, key: BoardKey): KeyResult {
  if (key.ctrl && key.name === "c") {
    return { state, effect: { kind: "quit" } };
  }
  const cleared: BoardState = { ...state, message: null };
  return state.mode.kind === "input" ? handleInputKey(cleared, state.mode, key) : handleBrowseKey(cleared, key);
}
