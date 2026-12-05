import * as vscode from "vscode";
import {
  activeStories,
  archiveDone,
  archiveItem,
  assignTask,
  createStory,
  createTask,
  findItem,
  setStatus,
  setTags,
  unarchiveItem,
  type Item,
  type Workspace,
} from "../../src/core/index.ts";
import type { TreeNode } from "./storiesTree.ts";
import { pickTags } from "./tagPicker.ts";
import { tagUsage } from "./tags.ts";
import type { TrackerService } from "./trackerService.ts";

export type ItemReference = TreeNode | number | undefined;

export interface CreateTaskOptions {
  storyId?: number | null;
  status?: string;
  openAfterCreate?: boolean;
}

interface PickOption<T> extends vscode.QuickPickItem {
  value: T;
}

const NO_STORY = "No story";

function referencedId(reference: ItemReference): number | null {
  if (typeof reference === "number") {
    return reference;
  }
  if (reference?.kind === "task") {
    return reference.task.id;
  }
  if (reference?.kind === "story") {
    return reference.story.id;
  }
  return null;
}

async function askTitle(prompt: string): Promise<string | undefined> {
  const title = await vscode.window.showInputBox({
    prompt,
    placeHolder: "Title",
    validateInput: (value) => (value.trim() ? null : "Title must not be empty"),
  });
  return title?.trim();
}

async function pickStory(workspace: Workspace, placeHolder: string, currentStoryId?: number | null): Promise<number | null | undefined> {
  const items: PickOption<number | null>[] = [
    { label: NO_STORY, value: null, ...(currentStoryId === null ? { description: "current" } : {}) },
    ...activeStories(workspace).map((story) => ({
      label: `#${story.id} ${story.title}`,
      value: story.id,
      ...(currentStoryId === story.id ? { description: "current" } : {}),
    })),
  ];
  return (await vscode.window.showQuickPick(items, { placeHolder }))?.value;
}

async function pickItem(workspace: Workspace, placeHolder: string, kinds: Item["kind"][]): Promise<number | undefined> {
  const items: PickOption<number>[] = [...workspace.stories, ...workspace.tasks]
    .filter((item) => kinds.includes(item.kind) && !item.isArchived)
    .sort((left, right) => left.id - right.id)
    .map((item) => ({
      label: `#${item.id} ${item.title}`,
      description: item.kind === "story" ? `story · ${item.status}` : item.status,
      value: item.id,
    }));
  return (await vscode.window.showQuickPick(items, { placeHolder, matchOnDescription: true }))?.value;
}

export class TrackerCommands {
  private readonly service: TrackerService;

  constructor(service: TrackerService) {
    this.service = service;
  }

  private requireWorkspace(): Workspace | undefined {
    const workspace = this.service.current;
    if (!workspace) {
      void vscode.window.showWarningMessage("tt: no tracker found in this workspace");
    }
    return workspace ?? undefined;
  }

  async openItem(id: number, viewColumn: vscode.ViewColumn = vscode.ViewColumn.Active): Promise<void> {
    const workspace = this.requireWorkspace();
    if (!workspace) {
      return;
    }
    try {
      const item = findItem(workspace, id);
      await vscode.window.showTextDocument(vscode.Uri.file(item.path), { viewColumn, preview: true });
    } catch (error) {
      void vscode.window.showErrorMessage(`tt: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async newTask(reference?: ItemReference, options: CreateTaskOptions = {}): Promise<void> {
    const workspace = this.requireWorkspace();
    if (!workspace) {
      return;
    }
    let storyId: number | null | undefined = options.storyId;
    if (storyId === undefined) {
      const referenced = typeof reference === "object" && reference.kind === "story" ? reference.story.id : undefined;
      storyId = referenced ?? (workspace.stories.length > 0 ? await pickStory(workspace, "Story for the new task") : null);
      if (storyId === undefined) {
        return;
      }
    }
    const storyTitle = storyId === null ? null : workspace.stories.find((story) => story.id === storyId)?.title;
    const title = await askTitle(storyTitle ? `New task in #${storyId} ${storyTitle}` : "New task");
    if (!title) {
      return;
    }
    const task = await this.service.mutate((fresh) =>
      createTask(fresh, { title, storyId, ...(options.status ? { status: options.status } : {}) }),
    );
    if (task && (options.openAfterCreate ?? true)) {
      await vscode.window.showTextDocument(vscode.Uri.file(task.path), { preview: false });
    }
  }

  async newStory(): Promise<void> {
    if (!this.requireWorkspace()) {
      return;
    }
    const title = await askTitle("New user story");
    if (!title) {
      return;
    }
    const story = await this.service.mutate((fresh) => createStory(fresh, { title }));
    if (story) {
      await vscode.window.showTextDocument(vscode.Uri.file(story.path), { preview: false });
    }
  }

  async changeStatus(reference?: ItemReference): Promise<void> {
    const workspace = this.requireWorkspace();
    if (!workspace) {
      return;
    }
    const id = referencedId(reference) ?? (await pickItem(workspace, "Task or story to move", ["task", "story"]));
    if (id === undefined) {
      return;
    }
    const current = [...workspace.stories, ...workspace.tasks].find((item) => item.id === id)?.status;
    const status = await vscode.window.showQuickPick(
      workspace.config.columns.map((column) => ({ label: column, ...(column === current ? { description: "current" } : {}) })),
      { placeHolder: `Status for #${id}` },
    );
    if (status && status.label !== current) {
      await this.service.mutate((fresh) => setStatus(fresh, id, status.label));
    }
  }

  async editTags(reference?: ItemReference): Promise<void> {
    const workspace = this.requireWorkspace();
    if (!workspace) {
      return;
    }
    const id = referencedId(reference) ?? (await pickItem(workspace, "Task or story to tag", ["task", "story"]));
    if (id === undefined) {
      return;
    }
    const item = [...workspace.stories, ...workspace.tasks].find((candidate) => candidate.id === id);
    if (!item) {
      return;
    }
    const tags = await pickTags({ title: `Tags for #${id} ${item.title}`, usage: tagUsage(workspace), selectedTags: item.tags });
    if (tags !== undefined && tags.join(",") !== item.tags.join(",")) {
      await this.service.mutate((fresh) => setTags(fresh, id, tags));
    }
  }

  async moveToStory(reference?: ItemReference): Promise<void> {
    const workspace = this.requireWorkspace();
    if (!workspace) {
      return;
    }
    const id = referencedId(reference) ?? (await pickItem(workspace, "Task to move", ["task"]));
    if (id === undefined) {
      return;
    }
    const task = workspace.tasks.find((item) => item.id === id);
    const storyId = await pickStory(workspace, `Story for #${id}`, task?.storyId);
    if (storyId !== undefined && storyId !== task?.storyId) {
      await this.service.mutate((fresh) => assignTask(fresh, id, storyId));
    }
  }

  async archive(reference?: ItemReference): Promise<void> {
    const workspace = this.requireWorkspace();
    if (!workspace) {
      return;
    }
    const id = referencedId(reference) ?? (await this.pickArchivable(workspace));
    if (id === undefined) {
      return;
    }
    const item = await this.service.mutate((fresh) => archiveItem(fresh, id));
    if (item) {
      this.offerUndo(`Archived #${item.id} ${item.title}`, [item.id]);
    }
  }

  async unarchive(reference?: ItemReference): Promise<void> {
    const workspace = this.requireWorkspace();
    if (!workspace) {
      return;
    }
    const id = referencedId(reference) ?? (await this.pickArchived(workspace));
    if (id !== undefined) {
      await this.service.mutate((fresh) => unarchiveItem(fresh, id));
    }
  }

  async archiveAllDone(): Promise<void> {
    const archived = await this.service.mutate((fresh) => archiveDone(fresh));
    if (archived === undefined) {
      return;
    }
    if (archived.length === 0) {
      void vscode.window.showInformationMessage("tt: nothing to archive — no finished stories or done tasks without a story");
      return;
    }
    const summary = archived.map((item) => `#${item.id} ${item.title}`).join(", ");
    this.offerUndo(`Archived ${archived.length}: ${summary}`, archived.map((item) => item.id));
  }

  private offerUndo(message: string, ids: number[]): void {
    void vscode.window.showInformationMessage(`tt: ${message}`, "Undo").then(async (choice) => {
      if (choice === "Undo") {
        await this.service.mutate(async (fresh) => {
          for (const id of ids) {
            await unarchiveItem(fresh, id);
          }
        });
      }
    });
  }

  private async pickArchivable(workspace: Workspace): Promise<number | undefined> {
    const items: PickOption<number>[] = [
      ...activeStories(workspace).map((story) => ({ label: `#${story.id} ${story.title}`, description: "story", value: story.id })),
      ...workspace.tasks
        .filter((task) => !task.isArchived && task.storyId === null)
        .map((task) => ({ label: `#${task.id} ${task.title}`, description: task.status, value: task.id })),
    ];
    return (await vscode.window.showQuickPick(items, { placeHolder: "Story or task without a story to archive" }))?.value;
  }

  private async pickArchived(workspace: Workspace): Promise<number | undefined> {
    const items: PickOption<number>[] = [
      ...workspace.stories
        .filter((story) => story.isArchived)
        .map((story) => ({ label: `#${story.id} ${story.title}`, description: "story", value: story.id })),
      ...workspace.tasks
        .filter((task) => task.isArchived && task.storyId === null)
        .map((task) => ({ label: `#${task.id} ${task.title}`, description: task.status, value: task.id })),
    ];
    if (items.length === 0) {
      void vscode.window.showInformationMessage("tt: the archive is empty");
      return undefined;
    }
    return (await vscode.window.showQuickPick(items, { placeHolder: "Restore from archive" }))?.value;
  }

  async moveCard(id: number, status: string, storyId?: number | null): Promise<void> {
    await this.service.mutate(async (fresh) => {
      if (storyId !== undefined) {
        await assignTask(fresh, id, storyId);
      }
      if (findItem(fresh, id).status !== status) {
        await setStatus(fresh, id, status);
      }
    });
  }
}
