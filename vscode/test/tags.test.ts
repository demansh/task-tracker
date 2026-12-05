import { describe, expect, it } from "vitest";
import { mergeTagSelection, newTagsFromInput, tagUsage } from "../src/tags.ts";
import type { Story, Task, Workspace } from "../../src/core/index.ts";

const task = (id: number, tags: string[]): Task => ({
  kind: "task",
  id,
  title: `T${id}`,
  status: "todo",
  tags,
  storyId: null,
  path: `/t/${id}.md`,
  document: { data: {}, body: "" },
  isArchived: false,
});

const story = (id: number, tags: string[]): Story => ({
  kind: "story",
  id,
  title: `S${id}`,
  status: "todo",
  tags,
  path: `/t/${id}/readme.md`,
  directory: `/t/${id}`,
  document: { data: {}, body: "" },
  isArchived: false,
});

describe("tagUsage", () => {
  it("counts tags across stories and tasks, most used first", () => {
    // GIVEN
    const workspace: Workspace = {
      root: "/t",
      config: { nextId: 10, columns: ["todo", "done"] },
      stories: [story(1, ["auth"])],
      tasks: [task(2, ["ui", "auth"]), task(3, ["ui"]), task(4, ["api"]), task(5, [])],
      issues: [],
    };

    // WHEN / THEN
    expect(tagUsage(workspace)).toEqual([
      { tag: "auth", count: 2 },
      { tag: "ui", count: 2 },
      { tag: "api", count: 1 },
    ]);
  });
});

describe("tag input", () => {
  it("offers only tags that do not exist yet", () => {
    // WHEN / THEN
    expect(newTagsFromInput("ui, Backend #infra", ["ui"])).toEqual(["Backend", "infra"]);
    expect(newTagsFromInput("", ["ui"])).toEqual([]);
  });

  it("merges ticked tags with typed ones without duplicates", () => {
    // WHEN / THEN
    expect(mergeTagSelection(["ui"], "api, ui")).toEqual(["ui", "api"]);
    expect(mergeTagSelection([], "")).toEqual([]);
  });
});
