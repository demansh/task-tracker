import * as vscode from "vscode";
import { BoardPanel } from "./boardPanel.ts";
import { TrackerCommands, type ItemReference } from "./commands.ts";
import { StoriesTreeProvider } from "./storiesTree.ts";
import { TrackerService } from "./trackerService.ts";

function createStatusBar(service: TrackerService): vscode.Disposable {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  item.command = "tt.openBoard";
  const subscription = service.onDidChange((workspace) => {
    if (!workspace) {
      item.hide();
      return;
    }
    const doneColumn = workspace.config.columns.at(-1);
    const openCount = workspace.tasks.filter((task) => !task.isArchived && task.status !== doneColumn).length;
    const issueSuffix = workspace.issues.length > 0 ? `  $(warning) ${workspace.issues.length}` : "";
    item.text = `$(project) ${openCount}${issueSuffix}`;
    item.tooltip =
      workspace.issues.length > 0
        ? `tt: ${openCount} open tasks\n${workspace.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n")}`
        : `tt: ${openCount} open tasks — open board`;
    item.show();
  });
  return vscode.Disposable.from(item, subscription);
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const service = new TrackerService();
  const commands = new TrackerCommands(service);
  const tree = new StoriesTreeProvider(service);

  context.subscriptions.push(
    service,
    tree,
    createStatusBar(service),
    vscode.window.registerTreeDataProvider("tt.stories", tree),
    vscode.commands.registerCommand("tt.openBoard", () => BoardPanel.show(context.extensionUri, service, commands)),
    vscode.commands.registerCommand("tt.newTask", (reference?: ItemReference) => commands.newTask(reference)),
    vscode.commands.registerCommand("tt.newStory", () => commands.newStory()),
    vscode.commands.registerCommand("tt.moveTask", (reference?: ItemReference) => commands.changeStatus(reference)),
    vscode.commands.registerCommand("tt.archive", (reference?: ItemReference) => commands.archive(reference)),
    vscode.commands.registerCommand("tt.unarchive", (reference?: ItemReference) => commands.unarchive(reference)),
    vscode.commands.registerCommand("tt.archiveDone", () => commands.archiveAllDone()),
    vscode.commands.registerCommand("tt.editTags", (reference?: ItemReference) => commands.editTags(reference)),
    vscode.commands.registerCommand("tt.assignTask", (reference?: ItemReference) => commands.moveToStory(reference)),
    vscode.commands.registerCommand("tt.openItem", (id: number) => commands.openItem(id)),
    vscode.commands.registerCommand("tt.refresh", () => service.locate()),
    vscode.commands.registerCommand("tt.init", () => service.init()),
  );

  await service.locate();
}

export function deactivate(): void {}
