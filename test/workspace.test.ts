import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  TrackerError,
  archiveDone,
  archiveItem,
  assignTask,
  findArchivable,
  unarchiveItem,
  createStory,
  createTask,
  filterTasks,
  findTrackerRoot,
  initTracker,
  loadConfig,
  loadWorkspace,
  parseMarkdown,
  parseTagInput,
  renameItem,
  setStatus,
  setTags,
} from "../src/core/index.ts";

let sandbox: string;
let root: string;

beforeEach(async () => {
  sandbox = await mkdtemp(join(tmpdir(), "tt-test-"));
  root = await initTracker(join(sandbox, "tasks"));
});

afterEach(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

const writeItem = (path: string, frontMatter: string, body = ""): Promise<void> =>
  writeFile(join(root, path), `---\n${frontMatter}\n---\n${body}`, "utf8");

describe("initTracker / findTrackerRoot", () => {
  it("finds tracker from project root and from nested folders", async () => {
    // GIVEN
    await mkdir(join(root, "nested"), { recursive: true });

    // WHEN / THEN
    expect(await findTrackerRoot(sandbox)).toBe(root);
    expect(await findTrackerRoot(join(root, "nested"))).toBe(root);
  });

  it("finds tracker in docs/tasks from project root", async () => {
    // GIVEN
    const project = await mkdtemp(join(tmpdir(), "tt-docs-"));
    const docsRoot = await initTracker(join(project, "docs", "tasks"));
    await mkdir(join(project, "src"), { recursive: true });

    // WHEN / THEN
    expect(await findTrackerRoot(project)).toBe(docsRoot);
    expect(await findTrackerRoot(join(project, "src"))).toBe(docsRoot);
    await rm(project, { recursive: true });
  });

  it("uses explicit directory instead of searching", async () => {
    // GIVEN
    const customRoot = await initTracker(join(sandbox, "planning", "board"));

    // WHEN / THEN
    expect(await findTrackerRoot(sandbox, "planning/board")).toBe(customRoot);
    expect(await findTrackerRoot(join(root, "nested"), customRoot)).toBe(customRoot);
    expect(await findTrackerRoot(sandbox, "  ")).toBe(root);
  });

  it("fails when explicit directory has no tracker", async () => {
    // WHEN / THEN
    await expect(findTrackerRoot(sandbox, "missing")).rejects.toThrow(/TT_DIR/);
  });

  it("refuses to initialize twice", async () => {
    // WHEN / THEN
    await expect(initTracker(root)).rejects.toThrow(TrackerError);
  });

  it("fails with a hint when no tracker exists", async () => {
    // GIVEN
    const elsewhere = await mkdtemp(join(tmpdir(), "tt-none-"));

    // WHEN / THEN
    await expect(findTrackerRoot(elsewhere)).rejects.toThrow(/tt init/);
    await rm(elsewhere, { recursive: true });
  });
});

describe("creating items", () => {
  it("assigns sequential ids shared by stories and tasks", async () => {
    // GIVEN
    const workspace = await loadWorkspace(root);

    // WHEN
    const story = await createStory(workspace, { title: "Login", tags: ["auth"] });
    const inStory = await createTask(workspace, { title: "Form", storyId: story.id, tags: ["#ui", "ui", " "] });
    const loose = await createTask(workspace, { title: "Fix footer", body: "Details" });

    // THEN
    expect([story.id, inStory.id, loose.id]).toEqual([1, 2, 3]);
    expect(await readdir(join(root, "001-login"))).toEqual(["002-form.md", "readme.md"]);
    expect(inStory.tags).toEqual(["ui"]);
    expect((await loadConfig(root)).nextId).toBe(4);
    const reloaded = await loadWorkspace(root);
    expect(reloaded.issues).toEqual([]);
    expect(reloaded.stories.map((item) => item.id)).toEqual([1]);
    expect(reloaded.tasks.map((item) => [item.id, item.storyId])).toEqual([
      [2, 1],
      [3, null],
    ]);
    expect(parseMarkdown(await readFile(loose.path, "utf8"))).toMatchObject({
      data: { id: 3, title: "Fix footer", status: "todo" },
      body: "Details\n",
    });
  });

  it("never reuses ids of manually created files", async () => {
    // GIVEN
    await writeItem("manual.md", "id: 41\ntitle: Manual\nstatus: todo");
    const workspace = await loadWorkspace(root);

    // WHEN
    const task = await createTask(workspace, { title: "Next" });

    // THEN
    expect(task.id).toBe(42);
  });

  it("rejects unknown status, empty title and non-story parent", async () => {
    // GIVEN
    const workspace = await loadWorkspace(root);
    const task = await createTask(workspace, { title: "Plain" });

    // WHEN / THEN
    await expect(createTask(workspace, { title: "X", status: "wip" })).rejects.toThrow(/unknown status/);
    await expect(createTask(workspace, { title: "   " })).rejects.toThrow(/title/);
    await expect(createTask(workspace, { title: "X", storyId: task.id })).rejects.toThrow(/not a story/);
    await expect(createTask(workspace, { title: "X", storyId: 99 })).rejects.toThrow(/not found/);
  });
});

describe("updating items", () => {
  it("changes status preserving unknown fields and body", async () => {
    // GIVEN
    await writeItem("005-custom.md", "id: 5\ntitle: Custom\nstatus: todo\nestimate: 3", "\nKeep me\n");
    const workspace = await loadWorkspace(root);

    // WHEN
    await setStatus(workspace, 5, "doing");

    // THEN
    const document = parseMarkdown(await readFile(join(root, "005-custom.md"), "utf8"));
    expect(document.data).toEqual({ id: 5, title: "Custom", status: "doing", estimate: 3 });
    expect(document.body).toBe("Keep me\n");
  });

  it("moves tasks into and out of stories", async () => {
    // GIVEN
    const workspace = await loadWorkspace(root);
    const story = await createStory(workspace, { title: "Story" });
    const task = await createTask(workspace, { title: "Task" });

    // WHEN
    await assignTask(workspace, task.id, story.id);
    const afterAssign = await loadWorkspace(root);
    const storyIdAfterAssign = afterAssign.tasks[0]?.storyId;
    await assignTask(afterAssign, task.id, null);
    const afterUnassign = await loadWorkspace(root);

    // THEN
    expect(storyIdAfterAssign).toBe(story.id);
    expect(afterUnassign.tasks[0]?.storyId).toBeNull();
    await expect(assignTask(afterUnassign, story.id, null)).rejects.toThrow(/only tasks/);
  });

  it("renames a task: title in front-matter and file name, keeping other fields and body", async () => {
    // GIVEN
    await writeItem("005-custom.md", "id: 5\ntitle: Custom\nstatus: todo\nestimate: 3", "\nKeep me\n");
    const workspace = await loadWorkspace(root);

    // WHEN
    const renamed = await renameItem(workspace, 5, "  Better   name ");

    // THEN
    const document = parseMarkdown(await readFile(join(root, "005-better-name.md"), "utf8"));
    expect(document.data).toEqual({ id: 5, title: "Better name", status: "todo", estimate: 3 });
    expect(document.body).toBe("Keep me\n");
    expect(renamed.path).toBe(join(root, "005-better-name.md"));
    expect(await readdir(root)).not.toContain("005-custom.md");
  });

  it("renames a story folder and keeps its tasks inside", async () => {
    // GIVEN
    const workspace = await loadWorkspace(root);
    const story = await createStory(workspace, { title: "Old story" });
    await createTask(workspace, { title: "Child", storyId: story.id });

    // WHEN
    await renameItem(workspace, story.id, "New story");
    const reloaded = await loadWorkspace(root);

    // THEN
    expect(reloaded.stories[0]?.title).toBe("New story");
    expect(reloaded.stories[0]?.directory).toBe(join(root, "001-new-story"));
    expect(reloaded.tasks[0]?.storyId).toBe(story.id);
    expect(workspace.tasks[0]?.path).toBe(join(root, "001-new-story", "002-child.md"));
    expect(reloaded.issues).toEqual([]);
  });

  it("renames an archived item in place inside the archive", async () => {
    // GIVEN
    const workspace = await loadWorkspace(root);
    const task = await createTask(workspace, { title: "Old" });
    await archiveItem(workspace, task.id);

    // WHEN
    await renameItem(workspace, task.id, "New");
    const reloaded = await loadWorkspace(root);

    // THEN
    expect(reloaded.tasks[0]?.isArchived).toBe(true);
    expect(reloaded.tasks[0]?.path).toBe(join(root, "archive", "001-new.md"));
  });

  it("refuses an empty title or a taken file name without changing anything", async () => {
    // GIVEN
    await writeItem("001-first.md", "id: 1\ntitle: First\nstatus: todo");
    await writeItem("001-second.md", "id: 7\ntitle: Second\nstatus: todo");
    const workspace = await loadWorkspace(root);

    // WHEN / THEN
    await expect(renameItem(workspace, 1, "   ")).rejects.toThrow(/must not be empty/);
    await expect(renameItem(workspace, 1, "Second")).rejects.toThrow(/already exists/);
    const document = parseMarkdown(await readFile(join(root, "001-first.md"), "utf8"));
    expect(document.data.title).toBe("First");
  });
});

describe("archive", () => {
  const prepare = async () => {
    const workspace = await loadWorkspace(root);
    const finished = await createStory(workspace, { title: "Finished" });
    await createTask(workspace, { title: "A", storyId: finished.id, status: "done" });
    await createTask(workspace, { title: "B", storyId: finished.id, status: "done" });
    const active = await createStory(workspace, { title: "Active" });
    await createTask(workspace, { title: "C", storyId: active.id });
    await createTask(workspace, { title: "Loose done", status: "done" });
    await createTask(workspace, { title: "Loose open" });
    return loadWorkspace(root);
  };

  it("moves finished stories with their tasks and done loose tasks into archive/", async () => {
    // GIVEN
    const workspace = await prepare();

    // WHEN
    const archived = await archiveDone(workspace);
    const reloaded = await loadWorkspace(root);

    // THEN
    expect(archived.map((item) => item.id)).toEqual([1, 6]);
    expect((await readdir(join(root, "archive"))).sort()).toEqual(["001-finished", "006-loose-done.md"]);
    expect(await readdir(join(root, "archive", "001-finished"))).toEqual(["002-a.md", "003-b.md", "readme.md"]);
    expect(reloaded.issues).toEqual([]);
    expect(reloaded.stories.map((item) => [item.id, item.isArchived])).toEqual([
      [1, true],
      [4, false],
    ]);
    expect(reloaded.tasks.filter((item) => item.isArchived).map((item) => item.id)).toEqual([2, 3, 6]);
    expect(filterTasks(reloaded.tasks, {}).map((item) => item.id)).toEqual([5, 7]);
    expect(filterTasks(reloaded.tasks, { archived: "only" }).map((item) => item.id)).toEqual([2, 3, 6]);
    expect(findArchivable(reloaded)).toEqual([]);
  });

  it("keeps ids unique and restores items back", async () => {
    // GIVEN
    const workspace = await prepare();
    await archiveDone(workspace);
    const archivedWorkspace = await loadWorkspace(root);

    // WHEN
    const next = await createTask(archivedWorkspace, { title: "After archive" });
    await unarchiveItem(archivedWorkspace, 1);
    await unarchiveItem(archivedWorkspace, 6);
    const restored = await loadWorkspace(root);

    // THEN
    expect(next.id).toBe(8);
    expect(restored.stories.every((item) => !item.isArchived)).toBe(true);
    expect(restored.tasks.every((item) => !item.isArchived)).toBe(true);
    expect(await readdir(join(root, "archive"))).toEqual([]);
  });

  it("guards invalid archive operations", async () => {
    // GIVEN
    const workspace = await prepare();
    await archiveItem(workspace, 1);

    // WHEN / THEN
    await expect(archiveItem(workspace, 5)).rejects.toThrow(/belongs to story #4/);
    await expect(archiveItem(workspace, 1)).rejects.toThrow(/already archived/);
    await expect(unarchiveItem(workspace, 2)).rejects.toThrow(/unarchive the story/);
    await expect(unarchiveItem(workspace, 7)).rejects.toThrow(/not archived/);
    await expect(createTask(workspace, { title: "X", storyId: 1 })).rejects.toThrow(/archived/);
    await expect(assignTask(workspace, 7, 1)).rejects.toThrow(/archived/);
    await expect(assignTask(workspace, 2, null)).rejects.toThrow(/archived/);
  });

  it("archives a story without tasks only when the story itself is done", async () => {
    // GIVEN
    const workspace = await loadWorkspace(root);
    await createStory(workspace, { title: "Empty open" });
    await createStory(workspace, { title: "Empty done", status: "done" });

    // WHEN
    const archivable = findArchivable(await loadWorkspace(root));

    // THEN
    expect(archivable.map((item) => item.id)).toEqual([2]);
  });
});

describe("tags", () => {
  it("always writes a tags field so users see where to put tags", async () => {
    // GIVEN
    const workspace = await loadWorkspace(root);

    // WHEN
    const task = await createTask(workspace, { title: "No tags yet" });
    const story = await createStory(workspace, { title: "Story without tags" });

    // THEN
    expect(await readFile(task.path, "utf8")).toContain("tags: []");
    expect(await readFile(story.path, "utf8")).toContain("tags: []");
  });

  it("replaces tags preserving other fields and body", async () => {
    // GIVEN
    await writeItem("006-tagged.md", "id: 6\ntitle: Tagged\nstatus: todo\ntags: [old]\nestimate: 2", "\nBody\n");
    const workspace = await loadWorkspace(root);

    // WHEN
    await setTags(workspace, 6, ["#ui", "api", "ui", " "]);

    // THEN
    const document = parseMarkdown(await readFile(join(root, "006-tagged.md"), "utf8"));
    expect(document.data).toEqual({ id: 6, title: "Tagged", status: "todo", tags: ["ui", "api"], estimate: 2 });
    expect(document.body).toBe("Body\n");
  });

  it("parses free-form tag input", () => {
    // WHEN / THEN
    expect(parseTagInput("ui, #auth  backend,,ui")).toEqual(["ui", "auth", "backend"]);
    expect(parseTagInput("   ")).toEqual([]);
  });
});

describe("validation", () => {
  it("reports broken files, duplicates, unknown statuses and folders without readme", async () => {
    // GIVEN
    await writeItem("a.md", "id: 1\ntitle: A\nstatus: todo");
    await writeItem("b.md", "id: 1\ntitle: B\nstatus: wip");
    await writeItem("c.md", "id: two\ntitle: C\nstatus: todo");
    await writeFile(join(root, "d.md"), "no front matter", "utf8");
    await mkdir(join(root, "orphan"));

    // WHEN
    const workspace = await loadWorkspace(root);

    // THEN
    const messages = workspace.issues.map((issue) => `${issue.path}: ${issue.message}`);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^orphan: .*readme/),
        expect.stringMatching(/^b\.md: unknown status 'wip'/),
        expect.stringMatching(/^c\.md: .*'id'/),
        expect.stringMatching(/^d\.md: missing YAML front-matter/),
        expect.stringMatching(/duplicate id 1/),
      ]),
    );
    expect(workspace.issues).toHaveLength(5);
    await expect(setStatus(workspace, 1, "done")).rejects.toThrow(/ambiguous/);
  });

  it("rejects invalid config", async () => {
    // GIVEN
    await writeFile(join(root, ".tracker.yml"), "nextId: 1\ncolumns: [todo, todo]\n", "utf8");

    // WHEN / THEN
    await expect(loadWorkspace(root)).rejects.toThrow(/unique/);
  });
});

describe("filterTasks", () => {
  it("filters by status, story, tags and text", async () => {
    // GIVEN
    const workspace = await loadWorkspace(root);
    const story = await createStory(workspace, { title: "S" });
    await createTask(workspace, { title: "Login form", storyId: story.id, tags: ["ui", "auth"] });
    await createTask(workspace, { title: "Footer", tags: ["ui"], status: "done", body: "Broken padding" });
    const { tasks } = await loadWorkspace(root);
    const titles = (filter: Parameters<typeof filterTasks>[1]): string[] =>
      filterTasks(tasks, filter).map((task) => task.title);

    // WHEN / THEN
    expect(titles({ statuses: ["done"] })).toEqual(["Footer"]);
    expect(titles({ storyId: story.id })).toEqual(["Login form"]);
    expect(titles({ storyId: "none" })).toEqual(["Footer"]);
    expect(titles({ tags: ["ui", "auth"] })).toEqual(["Login form"]);
    expect(titles({ text: "PADDING" })).toEqual(["Footer"]);
    expect(titles({})).toEqual(["Login form", "Footer"]);
  });
});
