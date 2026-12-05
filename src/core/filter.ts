import type { Task } from "./model.ts";

export interface TaskFilter {
  statuses?: string[];
  storyId?: number | "none";
  tags?: string[];
  text?: string;
  archived?: "exclude" | "only" | "include";
}

export function matchesFilter(task: Task, filter: TaskFilter): boolean {
  const archived = filter.archived ?? "exclude";
  if ((archived === "exclude" && task.isArchived) || (archived === "only" && !task.isArchived)) {
    return false;
  }
  if (filter.statuses?.length && !filter.statuses.includes(task.status)) {
    return false;
  }
  if (filter.storyId === "none" && task.storyId !== null) {
    return false;
  }
  if (typeof filter.storyId === "number" && task.storyId !== filter.storyId) {
    return false;
  }
  if (filter.tags?.length && !filter.tags.every((tag) => task.tags.includes(tag))) {
    return false;
  }
  if (filter.text) {
    const needle = filter.text.toLowerCase();
    const haystack = `${task.title}\n${task.document.body}`.toLowerCase();
    if (!haystack.includes(needle)) {
      return false;
    }
  }
  return true;
}

export function filterTasks(tasks: Task[], filter: TaskFilter): Task[] {
  return tasks.filter((task) => matchesFilter(task, filter));
}
