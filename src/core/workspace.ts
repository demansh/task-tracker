import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { loadConfig } from "./config.ts";
import { TrackerError } from "./errors.ts";
import { parseMarkdown } from "./frontMatter.ts";
import type { Item, MarkdownDocument, Story, Task, Workspace, WorkspaceIssue } from "./model.ts";
import { ARCHIVE_DIR, isMarkdownFile, isStoryReadme } from "./naming.ts";

interface ItemFields {
  id: number;
  title: string;
  status: string;
  tags: string[];
}

function readFields(document: MarkdownDocument): ItemFields {
  const { id, title, status, tags = [] } = document.data;
  if (typeof id !== "number" || !Number.isInteger(id) || id < 1) {
    throw new TrackerError("front-matter 'id' must be a positive integer");
  }
  if (typeof title !== "string" || title.trim() === "") {
    throw new TrackerError("front-matter 'title' must be a non-empty string");
  }
  if (typeof status !== "string" || status.trim() === "") {
    throw new TrackerError("front-matter 'status' must be a non-empty string");
  }
  if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === "string")) {
    throw new TrackerError("front-matter 'tags' must be a list of strings");
  }
  return { id, title, status, tags };
}

class WorkspaceScanner {
  readonly stories: Story[] = [];
  readonly tasks: Task[] = [];
  readonly issues: WorkspaceIssue[] = [];

  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  private report(path: string, message: string): void {
    this.issues.push({ path: relative(this.root, path) || ".", message });
  }

  private async readItem(path: string): Promise<{ document: MarkdownDocument; fields: ItemFields } | null> {
    try {
      const document = parseMarkdown(await readFile(path, "utf8"));
      return { document, fields: readFields(document) };
    } catch (error) {
      this.report(path, error instanceof Error ? error.message : String(error));
      return null;
    }
  }

  private async readTasks(directory: string, fileNames: string[], storyId: number | null, isArchived: boolean): Promise<void> {
    for (const fileName of fileNames) {
      const path = join(directory, fileName);
      const item = await this.readItem(path);
      if (item) {
        this.tasks.push({ kind: "task", ...item.fields, storyId, path, document: item.document, isArchived });
      }
    }
  }

  private async scanStory(directory: string, isArchived: boolean): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    const readme = entries.find((entry) => entry.isFile() && isStoryReadme(entry.name));
    if (!readme) {
      this.report(directory, "story folder has no readme.md; skipped");
      return;
    }
    const readmePath = join(directory, readme.name);
    const item = await this.readItem(readmePath);
    if (!item) {
      return;
    }
    this.stories.push({ kind: "story", ...item.fields, path: readmePath, directory, document: item.document, isArchived });
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith(".")) {
        this.report(join(directory, entry.name), "nested folders inside a story are not supported; skipped");
      }
    }
    const taskFiles = entries
      .filter((entry) => entry.isFile() && isMarkdownFile(entry.name) && !isStoryReadme(entry.name))
      .map((entry) => entry.name);
    await this.readTasks(directory, taskFiles, item.fields.id, isArchived);
  }

  private async scanContainer(directory: string, isArchived: boolean): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".") || !entry.isDirectory()) {
        continue;
      }
      const path = join(directory, entry.name);
      if (!isArchived && entry.name === ARCHIVE_DIR) {
        await this.scanContainer(path, true);
      } else {
        await this.scanStory(path, isArchived);
      }
    }
    const taskFiles = entries
      .filter((entry) => entry.isFile() && isMarkdownFile(entry.name) && !isStoryReadme(entry.name))
      .map((entry) => entry.name);
    await this.readTasks(directory, taskFiles, null, isArchived);
  }

  async scan(): Promise<void> {
    await this.scanContainer(this.root, false);
  }

  validate(columns: string[]): void {
    const itemsById = new Map<number, Item[]>();
    for (const item of [...this.stories, ...this.tasks]) {
      itemsById.set(item.id, [...(itemsById.get(item.id) ?? []), item]);
      if (!columns.includes(item.status)) {
        this.report(item.path, `unknown status '${item.status}'; expected one of: ${columns.join(", ")}`);
      }
    }
    for (const [id, items] of itemsById) {
      if (items.length > 1) {
        const paths = items.map((item) => relative(this.root, item.path)).join(", ");
        this.report(items[0]?.path ?? this.root, `duplicate id ${id}: ${paths}`);
      }
    }
  }
}

const byId = (left: Item, right: Item): number => left.id - right.id;

export async function loadWorkspace(root: string): Promise<Workspace> {
  const config = await loadConfig(root);
  const scanner = new WorkspaceScanner(root);
  await scanner.scan();
  scanner.validate(config.columns);
  return {
    root,
    config,
    stories: scanner.stories.sort(byId),
    tasks: scanner.tasks.sort(byId),
    issues: scanner.issues,
  };
}

export function findItem(workspace: Workspace, id: number): Item {
  const matches = [...workspace.stories, ...workspace.tasks].filter((item) => item.id === id);
  if (matches.length === 0) {
    throw new TrackerError(`#${id} not found`);
  }
  if (matches.length > 1) {
    throw new TrackerError(`#${id} is ambiguous: duplicate id, run "tt check"`);
  }
  return matches[0] as Item;
}

export function findStory(workspace: Workspace, id: number): Story {
  const item = findItem(workspace, id);
  if (item.kind !== "story") {
    throw new TrackerError(`#${id} is a task, not a story`);
  }
  return item;
}

export function archiveDirectory(workspace: Workspace): string {
  return join(workspace.root, ARCHIVE_DIR);
}

export function activeStories(workspace: Workspace): Story[] {
  return workspace.stories.filter((story) => !story.isArchived);
}

export function activeTasks(workspace: Workspace): Task[] {
  return workspace.tasks.filter((task) => !task.isArchived);
}

export function nextAvailableId(workspace: Workspace): number {
  const maxUsedId = [...workspace.stories, ...workspace.tasks].reduce((max, item) => Math.max(max, item.id), 0);
  return Math.max(workspace.config.nextId, maxUsedId + 1);
}
