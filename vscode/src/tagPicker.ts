import * as vscode from "vscode";
import { mergeTagSelection, newTagsFromInput, type TagUsage } from "./tags.ts";

interface TagItem extends vscode.QuickPickItem {
  tag: string;
}

export interface TagPickerOptions {
  title: string;
  usage: TagUsage[];
  selectedTags: string[];
}

const PLACEHOLDER = "Tick existing tags or type new ones separated by commas · Enter to confirm · Esc to skip";

export function pickTags({ title, usage, selectedTags }: TagPickerOptions): Promise<string[] | undefined> {
  const knownTags = [...new Set([...usage.map((entry) => entry.tag), ...selectedTags])];
  const usageByTag = new Map(usage.map((entry) => [entry.tag, entry.count]));
  const selected = new Set(selectedTags);

  const existingItems: TagItem[] = knownTags.map((tag) => {
    const count = usageByTag.get(tag) ?? 0;
    return { tag, label: `#${tag}`, description: count > 0 ? `used ${count}×` : "" };
  });
  const newItems = (input: string): TagItem[] =>
    newTagsFromInput(input, knownTags).map((tag) => ({
      tag,
      label: `$(add) #${tag}`,
      description: "new tag",
      alwaysShow: true,
    }));

  const picker = vscode.window.createQuickPick<TagItem>();
  picker.title = title;
  picker.placeholder = PLACEHOLDER;
  picker.canSelectMany = true;
  picker.ignoreFocusOut = true;
  picker.matchOnDescription = false;

  const refreshItems = (): void => {
    const items = [...newItems(picker.value), ...existingItems];
    picker.items = items;
    picker.selectedItems = items.filter((item) => selected.has(item.tag) || item.description === "new tag");
  };
  refreshItems();

  return new Promise((resolve) => {
    let isAccepted = false;
    picker.onDidChangeValue(() => refreshItems());
    picker.onDidChangeSelection((items) => {
      const visibleTags = new Set(picker.items.map((item) => item.tag));
      for (const tag of visibleTags) {
        selected.delete(tag);
      }
      for (const item of items) {
        if (item.description !== "new tag") {
          selected.add(item.tag);
        }
      }
    });
    picker.onDidAccept(() => {
      isAccepted = true;
      resolve(mergeTagSelection([...selected].filter((tag) => knownTags.includes(tag)), picker.value));
      picker.hide();
    });
    picker.onDidHide(() => {
      picker.dispose();
      if (!isAccepted) {
        resolve(undefined);
      }
    });
    picker.show();
  });
}
