import { relative } from "node:path";
import { styleText } from "node:util";
import type { Item, Story, Task, Workspace, WorkspaceIssue } from "../core/index.ts";

type Style = Parameters<typeof styleText>[0];

const paint = (style: Style, text: string): string => styleText(style, text, { stream: process.stdout });

function statusStyle(workspace: Workspace, status: string): Style {
  const { columns } = workspace.config;
  if (status === columns[columns.length - 1]) {
    return "green";
  }
  if (status === columns[0]) {
    return "gray";
  }
  return columns.includes(status) ? "yellow" : "red";
}

function formatTags(tags: string[]): string {
  return tags.length > 0 ? paint("cyan", tags.map((tag) => `#${tag}`).join(" ")) : "";
}

function formatTaskLine(workspace: Workspace, task: Task, idWidth: number, statusWidth: number): string {
  const id = paint("bold", `#${task.id}`.padEnd(idWidth));
  const status = paint(statusStyle(workspace, task.status), task.status.padEnd(statusWidth));
  return ["  ", id, " ", status, " ", task.title, task.tags.length > 0 ? ` ${formatTags(task.tags)}` : ""].join("");
}

function formatStoryHeader(workspace: Workspace, story: Story, allStoryTasks: Task[]): string {
  const doneColumn = workspace.config.columns[workspace.config.columns.length - 1];
  const doneCount = allStoryTasks.filter((task) => task.status === doneColumn).length;
  const progress = paint("dim", `${doneCount}/${allStoryTasks.length}`);
  const status = paint(statusStyle(workspace, story.status), `[${story.status}]`);
  const tags = story.tags.length > 0 ? ` ${formatTags(story.tags)}` : "";
  return `${paint(["bold", "magenta"], `#${story.id} ${story.title}`)} ${status} ${progress}${tags}`;
}

export interface TaskListView {
  workspace: Workspace;
  tasks: Task[];
  stories: Story[];
  showEmptyStories: boolean;
}

export function renderTaskList({ workspace, tasks, stories, showEmptyStories }: TaskListView): string {
  const idWidth = Math.max(2, ...tasks.map((task) => `#${task.id}`.length));
  const statusWidth = Math.max(...workspace.config.columns.map((column) => column.length), ...tasks.map((task) => task.status.length));
  const lines: string[] = [];
  for (const story of stories) {
    const storyTasks = tasks.filter((task) => task.storyId === story.id);
    if (storyTasks.length === 0 && !showEmptyStories) {
      continue;
    }
    const allStoryTasks = workspace.tasks.filter((task) => task.storyId === story.id);
    lines.push(formatStoryHeader(workspace, story, allStoryTasks));
    lines.push(...storyTasks.map((task) => formatTaskLine(workspace, task, idWidth, statusWidth)));
    lines.push("");
  }
  const looseTasks = tasks.filter((task) => task.storyId === null);
  if (looseTasks.length > 0) {
    lines.push(paint(["bold", "dim"], "No story"));
    lines.push(...looseTasks.map((task) => formatTaskLine(workspace, task, idWidth, statusWidth)));
    lines.push("");
  }
  return lines.length > 0 ? lines.join("\n").trimEnd() : paint("dim", "No tasks match.");
}

export function describeItem(item: Item): string {
  const kind = item.kind === "story" ? "story" : "task";
  return `${kind} ${paint("bold", `#${item.id}`)} ${item.title} ${paint("dim", `(${relative(process.cwd(), item.path)})`)}`;
}

export function renderIssues(issues: WorkspaceIssue[]): string {
  return issues.map((issue) => `${paint("red", "✗")} ${issue.path}: ${issue.message}`).join("\n");
}

export function renderIssueHint(count: number): string {
  return styleText("yellow", `⚠ ${count} problem(s) in tracker files; run "tt check"`, { stream: process.stderr });
}
