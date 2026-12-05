import { describe, expect, it } from "vitest";
import {
  boardColumns,
  createBoardState,
  handleKey,
  selectedTask,
  withWorkspace,
  type BoardKey,
  type BoardState,
} from "../src/cli/board/state.ts";
import { fitText, renderBoard } from "../src/cli/board/view.ts";
import type { Story, Task, Workspace } from "../src/core/index.ts";

const story = (id: number, title: string): Story => ({
  kind: "story",
  id,
  title,
  status: "todo",
  tags: [],
  path: `/t/${id}/readme.md`,
  directory: `/t/${id}`,
  document: { data: {}, body: "" },
  isArchived: false,
});

const task = (id: number, title: string, status: string, storyId: number | null = null, tags: string[] = []): Task => ({
  kind: "task",
  id,
  title,
  status,
  tags,
  storyId,
  path: `/t/${id}.md`,
  document: { data: {}, body: "" },
  isArchived: false,
});

const workspaceOf = (tasks: Task[], stories: Story[] = []): Workspace => ({
  root: "/t",
  config: { nextId: 100, columns: ["todo", "doing", "done"] },
  stories,
  tasks,
  issues: [],
});

const press = (state: BoardState, ...keys: (string | BoardKey)[]): ReturnType<typeof handleKey> => {
  let result: ReturnType<typeof handleKey> = { state };
  for (const key of keys) {
    const boardKey = typeof key === "string" ? { name: key, sequence: [...key].length === 1 ? key : undefined } : key;
    result = handleKey(result.state, boardKey);
  }
  return result;
};

const sample = (): Workspace =>
  workspaceOf(
    [
      task(5, "Loose", "todo"),
      task(3, "Form", "todo", 1, ["ui"]),
      task(4, "OAuth", "doing", 1),
      task(7, "Other story", "todo", 2),
      task(8, "Shipped", "done"),
    ],
    [story(1, "Login"), story(2, "Profile")],
  );

describe("boardColumns", () => {
  it("splits tasks by status ordered by story then id, loose tasks last", () => {
    // GIVEN
    const state = createBoardState(sample());

    // WHEN
    const columns = boardColumns(state).map((cards) => cards.map((card) => card.id));

    // THEN
    expect(columns).toEqual([[3, 7, 5], [4], [8]]);
  });
});

describe("handleKey", () => {
  it("navigates with arrows and vim keys, clamping at edges and remembering rows per column", () => {
    // GIVEN
    const state = createBoardState(sample());

    // WHEN
    const afterDown = press(state, "down", "j", "j", "j").state;
    const afterRight = press(afterDown, "l", "right", "right").state;
    const afterOneLeft = press(afterRight, "h").state;
    const afterTwoLeft = press(afterOneLeft, "left", "left").state;

    // THEN
    expect(selectedTask(afterDown)?.id).toBe(5);
    expect(selectedTask(afterRight)?.id).toBe(8);
    expect(selectedTask(afterOneLeft)?.id).toBe(4);
    expect(afterTwoLeft.columnIndex).toBe(0);
    expect(selectedTask(afterTwoLeft)?.id).toBe(5);
  });

  it("emits move effects for < > and shift+arrows, none past the edges", () => {
    // GIVEN
    const state = createBoardState(sample());

    // WHEN
    const right = press(state, ">");
    const shiftRight = handleKey(state, { name: "right", shift: true });
    const left = press(state, "<");

    // THEN
    expect(right.effect).toEqual({ kind: "move", taskId: 3, status: "doing" });
    expect(shiftRight.effect).toEqual(right.effect);
    expect(left.effect).toBeUndefined();
  });

  it("emits open, reload and quit effects", () => {
    // GIVEN
    const state = createBoardState(sample());

    // WHEN / THEN
    expect(press(state, "return").effect).toEqual({ kind: "open", path: "/t/3.md" });
    expect(press(state, "r").effect).toEqual({ kind: "reload" });
    expect(press(state, "q").effect).toEqual({ kind: "quit" });
    expect(handleKey(state, { name: "c", ctrl: true }).effect).toEqual({ kind: "quit" });
  });

  it("cycles story filter through all stories, 'none' and back", () => {
    // GIVEN
    const state = createBoardState(sample());

    // WHEN
    const filters = [1, 2, 3, 4].map((count) => press(state, ...Array<string>(count).fill("s")).state.filter.storyId);

    // THEN
    expect(filters).toEqual([1, 2, "none", null]);
    expect(boardColumns(press(state, "s").state).flat().map((card) => card.id)).toEqual([3, 4]);
  });

  it("filters live while typing a search and restores on escape", () => {
    // GIVEN
    const state = press(createBoardState(sample()), "/").state;

    // WHEN
    const typed = press(state, "o", "a", "u").state;
    const corrected = press(typed, "backspace").state;
    const cancelled = press(corrected, "escape").state;

    // THEN
    expect(boardColumns(typed).flat().map((card) => card.id)).toEqual([4]);
    expect(corrected.filter.text).toBe("oa");
    expect(cancelled.mode.kind).toBe("browse");
    expect(cancelled.filter.text).toBe("");
  });

  it("creates a task in the filtered story and ignores blank titles", () => {
    // GIVEN
    const inStory = press(createBoardState(sample()), "s", "n").state;

    // WHEN
    const typed = press(inStory, ...[..."Новая"]);
    const confirmed = press(typed.state, "return");
    const blank = press(createBoardState(sample()), "n", " ", "return");

    // THEN
    expect(confirmed.effect).toEqual({ kind: "create", title: "Новая", storyId: 1 });
    expect(confirmed.state.mode.kind).toBe("browse");
    expect(blank.effect).toBeUndefined();
  });

  it("does not treat browse shortcuts as commands while typing", () => {
    // GIVEN
    const state = press(createBoardState(sample()), "n").state;

    // WHEN
    const result = press(state, "q");

    // THEN
    expect(result.effect).toBeUndefined();
    expect(result.state.mode).toMatchObject({ kind: "input", value: "q" });
  });
});

describe("archive", () => {
  it("hides archived tasks and stories from columns and story filter", () => {
    // GIVEN
    const workspace = sample();
    workspace.stories = workspace.stories.map((item) => (item.id === 2 ? { ...item, isArchived: true } : item));
    workspace.tasks = workspace.tasks.map((item) => (item.id === 7 || item.id === 8 ? { ...item, isArchived: true } : item));
    const state = createBoardState(workspace);

    // WHEN
    const columns = boardColumns(state).map((cards) => cards.map((item) => item.id));
    const filters = [1, 2, 3].map((count) => press(state, ...Array<string>(count).fill("s")).state.filter.storyId);

    // THEN
    expect(columns).toEqual([[3, 5], [4], []]);
    expect(filters).toEqual([1, "none", null]);
  });

  it("emits archiveDone on shift+a", () => {
    // WHEN / THEN
    expect(handleKey(createBoardState(sample()), { name: "a", sequence: "A", shift: true }).effect).toEqual({
      kind: "archiveDone",
    });
  });
});

describe("withWorkspace", () => {
  it("keeps the selected task focused after it changes column", () => {
    // GIVEN
    const state = press(createBoardState(sample()), "j").state;
    const moved = sample();
    moved.tasks = moved.tasks.map((item) => (item.id === 7 ? { ...item, status: "done" } : item));

    // WHEN
    const next = withWorkspace(state, moved);

    // THEN
    expect(next.columnIndex).toBe(2);
    expect(selectedTask(next)?.id).toBe(7);
  });

  it("resets a story filter whose story disappeared", () => {
    // GIVEN
    const state = press(createBoardState(sample()), "s", "s").state;

    // WHEN
    const next = withWorkspace(state, workspaceOf([task(1, "Only", "todo")], [story(9, "Other")]));

    // THEN
    expect(next.filter.storyId).toBeNull();
    expect(selectedTask(next)?.id).toBe(1);
  });
});

describe("renderBoard", () => {
  it("fits text by code points with an ellipsis", () => {
    // WHEN / THEN
    expect(fitText("Логин", 7)).toBe("Логин  ");
    expect(fitText("Очень длинное", 6)).toBe("Очень…");
  });

  it("renders every line within the terminal size", () => {
    // GIVEN
    const state = createBoardState(sample());

    // WHEN
    const lines = renderBoard(state, { width: 60, height: 12, colors: false });

    // THEN
    expect(lines.length).toBeLessThanOrEqual(12);
    expect(lines.every((line) => [...line].length <= 60)).toBe(true);
    expect(lines[1]).toContain("TODO (3)");
    expect(lines.join("\n")).toContain("#3 Form");
    expect(lines.join("\n")).toContain("◆ Login #ui");
  });

  it("prints all cards without help line in static mode", () => {
    // GIVEN
    const state = createBoardState(sample());

    // WHEN
    const output = renderBoard(state, { width: 90, colors: false }).join("\n");

    // THEN
    expect(output).toContain("#8 Shipped");
    expect(output).not.toContain("q quit");
  });
});
