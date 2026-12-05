import { basename, dirname } from "node:path";
import { activeStories, activeTasks, findArchivable, type Workspace } from "../../src/core/index.ts";
import type { BoardData } from "./webview/model.ts";

const EXCERPT_LENGTH = 140;

export function excerptOf(body: string): string {
  const firstLine = body
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(#+|[-*+]|\d+\.|>)\s*/, "").trim())
    .find((line) => line !== "");
  if (!firstLine) {
    return "";
  }
  return firstLine.length > EXCERPT_LENGTH ? `${firstLine.slice(0, EXCERPT_LENGTH - 1)}…` : firstLine;
}

export function toBoardData(workspace: Workspace): BoardData {
  const rootName = basename(workspace.root);
  return {
    trackerName: rootName === "tasks" ? basename(dirname(workspace.root)) : rootName,
    columns: [...workspace.config.columns],
    stories: activeStories(workspace).map(({ id, title, status, tags }) => ({ id, title, status, tags: [...tags] })),
    tasks: activeTasks(workspace).map(({ id, title, status, tags, storyId, document }) => ({
      id,
      title,
      status,
      tags: [...tags],
      storyId,
      excerpt: excerptOf(document.body),
    })),
    issueCount: workspace.issues.length,
    archivableCount: findArchivable(workspace).length,
    archivedCount: [...workspace.stories, ...workspace.tasks].filter(
      (item) => item.isArchived && (item.kind === "story" || item.storyId === null),
    ).length,
  };
}
