import { describe, expect, it } from "vitest";
import { excerptOf, toBoardData } from "../src/boardData.ts";
import { isWebviewMessage } from "../src/protocol.ts";
import {
  DEFAULT_FILTER,
  buildLanes,
  collectTags,
  isFilterActive,
  isLaneArchivable,
  resolveDrop,
  type BoardCard,
  type BoardData,
  type BoardViewFilter,
} from "../src/webview/model.ts";
import type { Workspace } from "../../src/core/index.ts";

const card = (id: number, status: string, storyId: number | null, tags: string[] = [], excerpt = ""): BoardCard => ({
  id,
  title: `Task ${id}`,
  status,
  tags,
  storyId,
  excerpt,
});

const data: BoardData = {
  trackerName: "demo",
  columns: ["todo", "doing", "done"],
  stories: [
    { id: 1, title: "Login", status: "doing", tags: [] },
    { id: 2, title: "Empty story", status: "todo", tags: [] },
  ],
  tasks: [
    card(3, "todo", 1, ["ui"]),
    card(4, "done", 1, [], "OAuth via Google"),
    card(5, "doing", null, ["bug", "ui"]),
  ],
  issueCount: 0,
  archivableCount: 0,
  archivedCount: 0,
};

const filterWith = (patch: Partial<BoardViewFilter>): BoardViewFilter => ({ ...DEFAULT_FILTER, ...patch });
const laneSummary = (filter: BoardViewFilter): string[][] =>
  buildLanes(data, filter).map((lane) => [lane.key, ...lane.cells.map((cell) => cell.map((item) => item.id).join(","))]);

describe("buildLanes", () => {
  it("groups by story including empty stories and a loose lane", () => {
    // WHEN
    const lanes = buildLanes(data, DEFAULT_FILTER);

    // THEN
    expect(laneSummary(DEFAULT_FILTER)).toEqual([
      ["story-1", "3", "", "4"],
      ["story-2", "", "", ""],
      ["loose", "", "5", ""],
    ]);
    expect(lanes[0]).toMatchObject({ totalCount: 2, doneCount: 1 });
  });

  it("renders a single lane when grouping is off", () => {
    // WHEN / THEN
    expect(laneSummary(filterWith({ groupByStory: false }))).toEqual([["all", "3", "5", "4"]]);
  });

  it("hides lanes without matches when filtering by content", () => {
    // WHEN / THEN
    expect(laneSummary(filterWith({ tag: "ui" }))).toEqual([
      ["story-1", "3", "", ""],
      ["loose", "", "5", ""],
    ]);
    expect(laneSummary(filterWith({ text: "google" }))).toEqual([["story-1", "", "", "4"]]);
    expect(laneSummary(filterWith({ text: "#5" }))).toEqual([["loose", "", "5", ""]]);
  });

  it("limits lanes to the selected story or to loose tasks", () => {
    // WHEN / THEN
    expect(laneSummary(filterWith({ story: 2 }))).toEqual([["story-2", "", "", ""]]);
    expect(laneSummary(filterWith({ story: "none" }))).toEqual([["loose", "", "5", ""]]);
    expect(laneSummary(filterWith({ story: 1, groupByStory: false }))).toEqual([["all", "3", "", "4"]]);
  });
});

describe("resolveDrop", () => {
  it("changes only status within the same lane", () => {
    // WHEN / THEN
    expect(resolveDrop(card(3, "todo", 1), "doing", { kind: "story", storyId: 1 })).toEqual({ status: "doing" });
    expect(resolveDrop(card(3, "todo", 1), "doing", { kind: "any" })).toEqual({ status: "doing" });
  });

  it("reassigns story when dropped into another lane", () => {
    // WHEN / THEN
    expect(resolveDrop(card(3, "todo", 1), "todo", { kind: "story", storyId: 2 })).toEqual({ status: "todo", storyId: 2 });
    expect(resolveDrop(card(3, "todo", 1), "done", { kind: "loose" })).toEqual({ status: "done", storyId: null });
  });

  it("ignores drops onto the original cell", () => {
    // WHEN / THEN
    expect(resolveDrop(card(5, "doing", null), "doing", { kind: "loose" })).toBeNull();
  });
});

describe("isLaneArchivable", () => {
  it("offers archiving only for story lanes where every task is done", () => {
    // GIVEN
    const finished: BoardData = { ...data, tasks: [card(3, "done", 1), card(4, "done", 1), card(5, "todo", null)] };

    // WHEN
    const lanes = buildLanes(finished, DEFAULT_FILTER).map((lane) => [lane.key, isLaneArchivable(lane)]);

    // THEN
    expect(lanes).toEqual([
      ["story-1", true],
      ["story-2", false],
      ["loose", false],
    ]);
  });
});

describe("filter helpers", () => {
  it("collects sorted unique tags and detects active filters", () => {
    // WHEN / THEN
    expect(collectTags(data)).toEqual(["bug", "ui"]);
    expect(isFilterActive(DEFAULT_FILTER)).toBe(false);
    expect(isFilterActive(filterWith({ groupByStory: false }))).toBe(false);
    expect(isFilterActive(filterWith({ text: "  " }))).toBe(false);
    expect(isFilterActive(filterWith({ tag: "ui" }))).toBe(true);
  });
});

describe("isWebviewMessage", () => {
  it.each([
    [{ type: "ready" }, true],
    [{ type: "open", id: 3 }, true],
    [{ type: "move", id: 3, status: "done" }, true],
    [{ type: "move", id: 3, status: "done", storyId: null }, true],
    [{ type: "create", status: "todo", storyId: 2 }, true],
    [{ type: "archive", id: 1 }, true],
    [{ type: "archiveDone" }, true],
    [{ type: "archive" }, false],
    [{ type: "open", id: "3" }, false],
    [{ type: "open", id: 0 }, false],
    [{ type: "move", id: 3, status: "done", storyId: "x" }, false],
    [{ type: "create", status: "todo" }, false],
    [{ type: "rm -rf" }, false],
    [null, false],
  ])("validates %j", (message, expected) => {
    // WHEN / THEN
    expect(isWebviewMessage(message)).toBe(expected);
  });
});

describe("toBoardData", () => {
  it("serializes workspace with excerpts and tracker name", () => {
    // GIVEN
    const workspace: Workspace = {
      root: "/projects/my-app/tasks",
      config: { nextId: 3, columns: ["todo", "done"] },
      stories: [],
      tasks: [
        {
          kind: "task",
          id: 1,
          title: "A",
          status: "todo",
          tags: ["x"],
          storyId: null,
          path: "/projects/my-app/tasks/001-a.md",
          document: { data: {}, body: "\n## Context\n\nMore" },
          isArchived: false,
        },
        {
          kind: "task",
          id: 2,
          title: "Old",
          status: "done",
          tags: [],
          storyId: null,
          path: "/projects/my-app/tasks/archive/002-old.md",
          document: { data: {}, body: "" },
          isArchived: true,
        },
        {
          kind: "task",
          id: 3,
          title: "Finished",
          status: "done",
          tags: [],
          storyId: null,
          path: "/projects/my-app/tasks/003-finished.md",
          document: { data: {}, body: "" },
          isArchived: false,
        },
      ],
      issues: [{ path: "b.md", message: "broken" }],
    };

    // WHEN
    const board = toBoardData(workspace);

    // THEN
    expect(board).toEqual({
      trackerName: "my-app",
      columns: ["todo", "done"],
      stories: [],
      tasks: [
        { id: 1, title: "A", status: "todo", tags: ["x"], storyId: null, excerpt: "Context" },
        { id: 3, title: "Finished", status: "done", tags: [], storyId: null, excerpt: "" },
      ],
      issueCount: 1,
      archivableCount: 1,
      archivedCount: 1,
    });
  });

  it("builds excerpts from the first meaningful line", () => {
    // WHEN / THEN
    expect(excerptOf("")).toBe("");
    expect(excerptOf("- [ ] item")).toBe("[ ] item");
    expect(excerptOf("x".repeat(200))).toHaveLength(140);
  });
});
