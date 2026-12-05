import { normalizeTags, parseTagInput, type Workspace } from "../../src/core/index.ts";

export interface TagUsage {
  tag: string;
  count: number;
}

export function tagUsage(workspace: Workspace): TagUsage[] {
  const counts = new Map<string, number>();
  for (const item of [...workspace.stories, ...workspace.tasks]) {
    for (const tag of item.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((left, right) => right.count - left.count || left.tag.localeCompare(right.tag));
}

export function newTagsFromInput(input: string, knownTags: string[]): string[] {
  return parseTagInput(input).filter((tag) => !knownTags.includes(tag));
}

export function mergeTagSelection(selectedTags: string[], typedInput: string): string[] {
  return normalizeTags([...selectedTags, ...parseTagInput(typedInput)]);
}
