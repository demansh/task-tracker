import * as vscode from "vscode";
import type { Story, Task, Workspace } from "../../src/core/index.ts";
import { excerptOf } from "./boardData.ts";
import type { TrackerService } from "./trackerService.ts";

export type TreeNode =
  | { kind: "story"; story: Story }
  | { kind: "loose" }
  | { kind: "archive" }
  | { kind: "task"; task: Task };

function statusIcon(workspace: Workspace, status: string): vscode.ThemeIcon {
  const { columns } = workspace.config;
  if (status === columns.at(-1)) {
    return new vscode.ThemeIcon("pass-filled", new vscode.ThemeColor("testing.iconPassed"));
  }
  if (status === columns[0]) {
    return new vscode.ThemeIcon("circle-large-outline");
  }
  if (columns.includes(status)) {
    return new vscode.ThemeIcon("play-circle", new vscode.ThemeColor("charts.yellow"));
  }
  return new vscode.ThemeIcon("warning", new vscode.ThemeColor("problemsWarningIcon.foreground"));
}

function describeTags(tags: string[]): string {
  return tags.map((tag) => `#${tag}`).join(" ");
}

function taskContextValue(task: Task): string {
  if (!task.isArchived) {
    return task.storyId === null ? "task-loose" : "task";
  }
  return task.storyId === null ? "archived-task" : "archived-child";
}

export class StoriesTreeProvider implements vscode.TreeDataProvider<TreeNode>, vscode.Disposable {
  private readonly changeEmitter = new vscode.EventEmitter<TreeNode | undefined>();
  private readonly subscription: vscode.Disposable;
  private readonly service: TrackerService;

  readonly onDidChangeTreeData = this.changeEmitter.event;

  constructor(service: TrackerService) {
    this.service = service;
    this.subscription = service.onDidChange(() => this.changeEmitter.fire(undefined));
  }

  getChildren(node?: TreeNode): TreeNode[] {
    const workspace = this.service.current;
    if (!workspace) {
      return [];
    }
    if (!node) {
      return this.rootChildren(workspace);
    }
    switch (node.kind) {
      case "task":
        return [];
      case "story":
        return this.taskNodes(workspace.tasks.filter((task) => task.storyId === node.story.id));
      case "loose":
        return this.taskNodes(workspace.tasks.filter((task) => !task.isArchived && task.storyId === null));
      case "archive":
        return [
          ...workspace.stories.filter((story) => story.isArchived).map((story): TreeNode => ({ kind: "story", story })),
          ...this.taskNodes(workspace.tasks.filter((task) => task.isArchived && task.storyId === null)),
        ];
    }
  }

  getTreeItem(node: TreeNode): vscode.TreeItem {
    const workspace = this.service.current;
    if (!workspace) {
      return new vscode.TreeItem("");
    }
    switch (node.kind) {
      case "story":
        return this.storyItem(workspace, node.story);
      case "loose": {
        const item = new vscode.TreeItem("No story", vscode.TreeItemCollapsibleState.Expanded);
        item.id = "loose";
        item.contextValue = "loose";
        item.iconPath = new vscode.ThemeIcon("inbox");
        return item;
      }
      case "archive": {
        const count = [...workspace.stories, ...workspace.tasks].filter(
          (item) => item.isArchived && (item.kind === "story" || item.storyId === null),
        ).length;
        const item = new vscode.TreeItem("Archive", vscode.TreeItemCollapsibleState.Collapsed);
        item.id = "archive";
        item.contextValue = "archive";
        item.description = String(count);
        item.iconPath = new vscode.ThemeIcon("archive");
        return item;
      }
      case "task":
        return this.taskItem(workspace, node.task);
    }
  }

  dispose(): void {
    this.subscription.dispose();
    this.changeEmitter.dispose();
  }

  private rootChildren(workspace: Workspace): TreeNode[] {
    const nodes: TreeNode[] = workspace.stories
      .filter((story) => !story.isArchived)
      .map((story) => ({ kind: "story", story }));
    if (workspace.tasks.some((task) => !task.isArchived && task.storyId === null)) {
      nodes.push({ kind: "loose" });
    }
    if ([...workspace.stories, ...workspace.tasks].some((item) => item.isArchived)) {
      nodes.push({ kind: "archive" });
    }
    return nodes;
  }

  private taskNodes(tasks: Task[]): TreeNode[] {
    return tasks.map((task) => ({ kind: "task", task }));
  }

  private storyItem(workspace: Workspace, story: Story): vscode.TreeItem {
    const tasks = workspace.tasks.filter((task) => task.storyId === story.id);
    const doneCount = tasks.filter((task) => task.status === workspace.config.columns.at(-1)).length;
    const state = story.isArchived ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.Expanded;
    const item = new vscode.TreeItem(`#${story.id} ${story.title}`, state);
    item.id = `story-${story.id}`;
    item.contextValue = story.isArchived ? "archived-story" : "story";
    item.description = [`${doneCount}/${tasks.length}`, story.status, describeTags(story.tags)].filter(Boolean).join(" · ");
    item.iconPath = new vscode.ThemeIcon(doneCount > 0 && doneCount === tasks.length ? "folder-active" : "folder");
    item.resourceUri = vscode.Uri.file(story.path);
    item.tooltip = new vscode.MarkdownString(`**#${story.id} ${story.title}**\n\n${excerptOf(story.document.body)}`);
    item.command = { command: "tt.openItem", title: "Open", arguments: [story.id] };
    return item;
  }

  private taskItem(workspace: Workspace, task: Task): vscode.TreeItem {
    const item = new vscode.TreeItem(`#${task.id} ${task.title}`, vscode.TreeItemCollapsibleState.None);
    item.id = `task-${task.id}`;
    item.contextValue = taskContextValue(task);
    item.description = [task.status, describeTags(task.tags)].filter(Boolean).join(" · ");
    item.iconPath = statusIcon(workspace, task.status);
    item.resourceUri = vscode.Uri.file(task.path);
    item.tooltip = new vscode.MarkdownString(`**#${task.id} ${task.title}** — ${task.status}\n\n${excerptOf(task.document.body)}`);
    item.command = { command: "tt.openItem", title: "Open", arguments: [task.id] };
    return item;
  }
}
