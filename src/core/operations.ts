import { access, mkdir, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { saveConfig } from "./config.ts";
import { TrackerError } from "./errors.ts";
import { serializeMarkdown } from "./frontMatter.ts";
import type { FrontMatter, Item, MarkdownDocument, Story, Task, Workspace } from "./model.ts";
import { STORY_README, itemBaseName } from "./naming.ts";
import { archiveDirectory, findItem, findStory, nextAvailableId } from "./workspace.ts";

export interface NewItemInput {
  title: string;
  tags?: string[];
  status?: string;
  body?: string;
}

export interface NewTaskInput extends NewItemInput {
  storyId?: number | null;
}

function normalizeTitle(title: string): string {
  const normalized = title.replace(/\s+/g, " ").trim();
  if (!normalized) {
    throw new TrackerError("title must not be empty");
  }
  return normalized;
}

export function normalizeTags(tags: string[] = []): string[] {
  const cleaned = tags.map((tag) => tag.trim().replace(/^#+/, "")).filter(Boolean);
  return [...new Set(cleaned)];
}

function resolveStatus(workspace: Workspace, status: string | undefined): string {
  const resolved = status ?? workspace.config.columns[0];
  if (resolved === undefined || !workspace.config.columns.includes(resolved)) {
    throw new TrackerError(`unknown status '${status}'; expected one of: ${workspace.config.columns.join(", ")}`);
  }
  return resolved;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function buildDocument(id: number, input: NewItemInput, workspace: Workspace): MarkdownDocument {
  const tags = normalizeTags(input.tags);
  const data: FrontMatter = {
    id,
    title: normalizeTitle(input.title),
    status: resolveStatus(workspace, input.status),
    tags,
    created: today(),
  };
  return { data, body: input.body ?? "" };
}

async function writeNewFile(path: string, document: MarkdownDocument): Promise<void> {
  try {
    await writeFile(path, serializeMarkdown(document), { encoding: "utf8", flag: "wx" });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new TrackerError(code === "EEXIST" ? `file already exists: ${path}` : `cannot write ${path}`, {
      cause: error,
    });
  }
}

async function reserveId(workspace: Workspace): Promise<number> {
  const id = nextAvailableId(workspace);
  workspace.config.nextId = id + 1;
  await saveConfig(workspace.root, workspace.config);
  return id;
}

function itemFromDocument(document: MarkdownDocument, path: string): Omit<Item, "kind"> {
  const { id, title, status, tags = [] } = document.data as { id: number; title: string; status: string; tags?: string[] };
  return { id, title, status, tags, path, document, isArchived: false };
}

function findActiveStory(workspace: Workspace, id: number): Story {
  const story = findStory(workspace, id);
  if (story.isArchived) {
    throw new TrackerError(`story #${id} is archived; run "tt unarchive ${id}" first`);
  }
  return story;
}

export async function createTask(workspace: Workspace, input: NewTaskInput): Promise<Task> {
  const story = input.storyId == null ? null : findActiveStory(workspace, input.storyId);
  const directory = story?.directory ?? workspace.root;
  const id = nextAvailableId(workspace);
  const document = buildDocument(id, input, workspace);
  const path = join(directory, `${itemBaseName(id, String(document.data.title))}.md`);
  await reserveId(workspace);
  await writeNewFile(path, document);
  const task: Task = { kind: "task", ...itemFromDocument(document, path), storyId: story?.id ?? null };
  workspace.tasks.push(task);
  return task;
}

export async function createStory(workspace: Workspace, input: NewItemInput): Promise<Story> {
  const id = nextAvailableId(workspace);
  const document = buildDocument(id, input, workspace);
  const directory = join(workspace.root, itemBaseName(id, String(document.data.title)));
  await reserveId(workspace);
  try {
    await mkdir(directory);
  } catch (error) {
    throw new TrackerError(`cannot create story folder ${directory}`, { cause: error });
  }
  const path = join(directory, STORY_README);
  await writeNewFile(path, document);
  const story: Story = { kind: "story", ...itemFromDocument(document, path), directory };
  workspace.stories.push(story);
  return story;
}

export async function setStatus(workspace: Workspace, id: number, status: string): Promise<Item> {
  const item = findItem(workspace, id);
  const resolved = resolveStatus(workspace, status);
  item.document.data.status = resolved;
  item.status = resolved;
  await writeFile(item.path, serializeMarkdown(item.document), "utf8");
  return item;
}

export async function setTags(workspace: Workspace, id: number, tags: string[]): Promise<Item> {
  const item = findItem(workspace, id);
  const normalized = normalizeTags(tags);
  item.document.data.tags = normalized;
  item.tags = normalized;
  await writeFile(item.path, serializeMarkdown(item.document), "utf8");
  return item;
}

export function parseTagInput(input: string): string[] {
  return normalizeTags(input.split(/[\s,]+/));
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function assignTask(workspace: Workspace, taskId: number, storyId: number | null): Promise<Task> {
  const item = findItem(workspace, taskId);
  if (item.kind !== "task") {
    throw new TrackerError(`#${taskId} is a story; only tasks can be assigned`);
  }
  if (item.isArchived) {
    throw new TrackerError(`#${taskId} is archived; unarchive it first`);
  }
  const story = storyId === null ? null : findActiveStory(workspace, storyId);
  if (item.storyId === (story?.id ?? null)) {
    return item;
  }
  const target = join(story?.directory ?? workspace.root, basename(item.path));
  if (await pathExists(target)) {
    throw new TrackerError(`file already exists: ${target}`);
  }
  await rename(item.path, target);
  item.path = target;
  item.storyId = story?.id ?? null;
  return item;
}

async function moveEntry(source: string, target: string): Promise<void> {
  if (await pathExists(target)) {
    throw new TrackerError(`already exists: ${target}`);
  }
  await mkdir(dirname(target), { recursive: true });
  await rename(source, target);
}

async function relocateStory(workspace: Workspace, story: Story, targetDirectory: string, isArchived: boolean): Promise<void> {
  await moveEntry(story.directory, targetDirectory);
  story.directory = targetDirectory;
  story.path = join(targetDirectory, basename(story.path));
  story.isArchived = isArchived;
  for (const task of workspace.tasks.filter((candidate) => candidate.storyId === story.id)) {
    task.path = join(targetDirectory, basename(task.path));
    task.isArchived = isArchived;
  }
}

async function relocateTask(task: Task, targetDirectory: string, isArchived: boolean): Promise<void> {
  const target = join(targetDirectory, basename(task.path));
  await moveEntry(task.path, target);
  task.path = target;
  task.isArchived = isArchived;
}

export async function renameItem(workspace: Workspace, id: number, title: string): Promise<Item> {
  const item = findItem(workspace, id);
  const normalized = normalizeTitle(title);
  const baseName = itemBaseName(item.id, normalized);
  if (item.kind === "story") {
    const targetDirectory = join(dirname(item.directory), baseName);
    if (targetDirectory !== item.directory) {
      await relocateStory(workspace, item, targetDirectory, item.isArchived);
    }
  } else {
    const targetPath = join(dirname(item.path), `${baseName}.md`);
    if (targetPath !== item.path) {
      await moveEntry(item.path, targetPath);
      item.path = targetPath;
    }
  }
  item.document.data.title = normalized;
  item.title = normalized;
  await writeFile(item.path, serializeMarkdown(item.document), "utf8");
  return item;
}

export async function archiveItem(workspace: Workspace, id: number): Promise<Item> {
  const item = findItem(workspace, id);
  if (item.isArchived) {
    throw new TrackerError(`#${id} is already archived`);
  }
  if (item.kind === "story") {
    await relocateStory(workspace, item, join(archiveDirectory(workspace), basename(item.directory)), true);
    return item;
  }
  if (item.storyId !== null) {
    throw new TrackerError(`task #${id} belongs to story #${item.storyId}; archive the story or move the task out first`);
  }
  await relocateTask(item, archiveDirectory(workspace), true);
  return item;
}

export async function unarchiveItem(workspace: Workspace, id: number): Promise<Item> {
  const item = findItem(workspace, id);
  if (!item.isArchived) {
    throw new TrackerError(`#${id} is not archived`);
  }
  if (item.kind === "story") {
    await relocateStory(workspace, item, join(workspace.root, basename(item.directory)), false);
    return item;
  }
  if (item.storyId !== null) {
    throw new TrackerError(`task #${id} is part of archived story #${item.storyId}; unarchive the story instead`);
  }
  await relocateTask(item, workspace.root, false);
  return item;
}

export function findArchivable(workspace: Workspace): Item[] {
  const doneColumn = workspace.config.columns.at(-1);
  const isDone = (item: Item): boolean => item.status === doneColumn;
  const stories = workspace.stories.filter((story) => {
    if (story.isArchived) {
      return false;
    }
    const tasks = workspace.tasks.filter((task) => task.storyId === story.id);
    return tasks.length > 0 ? tasks.every(isDone) : isDone(story);
  });
  const looseTasks = workspace.tasks.filter((task) => !task.isArchived && task.storyId === null && isDone(task));
  return [...stories, ...looseTasks];
}

export async function archiveDone(workspace: Workspace): Promise<Item[]> {
  const archived: Item[] = [];
  for (const item of findArchivable(workspace)) {
    archived.push(await archiveItem(workspace, item.id));
  }
  return archived;
}
