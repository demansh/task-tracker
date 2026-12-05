import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { toBoardData } from "./boardData.ts";
import type { TrackerCommands } from "./commands.ts";
import { isWebviewMessage, type ExtensionMessage, type WebviewMessage } from "./protocol.ts";
import type { TrackerService } from "./trackerService.ts";

const VIEW_TYPE = "tt.board";

export class BoardPanel implements vscode.Disposable {
  private static current: BoardPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private readonly service: TrackerService;
  private readonly commands: TrackerCommands;
  private readonly disposables: vscode.Disposable[] = [];

  static show(extensionUri: vscode.Uri, service: TrackerService, commands: TrackerCommands): void {
    if (BoardPanel.current) {
      BoardPanel.current.panel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, "tt Board", vscode.ViewColumn.Active, {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(extensionUri, "dist"), vscode.Uri.joinPath(extensionUri, "media")],
    });
    BoardPanel.current = new BoardPanel(panel, extensionUri, service, commands);
  }

  private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, service: TrackerService, commands: TrackerCommands) {
    this.panel = panel;
    this.service = service;
    this.commands = commands;
    panel.iconPath = vscode.Uri.joinPath(extensionUri, "media", "icon.svg");
    panel.webview.html = this.renderHtml(extensionUri);
    this.disposables.push(
      panel.onDidDispose(() => this.dispose()),
      panel.webview.onDidReceiveMessage((message: unknown) => void this.handleMessage(message)),
      service.onDidChange(() => this.postData()),
    );
  }

  dispose(): void {
    BoardPanel.current = undefined;
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.panel.dispose();
  }

  private post(message: ExtensionMessage): void {
    void this.panel.webview.postMessage(message);
  }

  private postData(): void {
    const workspace = this.service.current;
    if (workspace) {
      this.post({ type: "data", data: toBoardData(workspace) });
    } else {
      this.post({ type: "error", message: "No tracker found in this workspace. Run “tt: Initialize Tracker”." });
    }
  }

  private async handleMessage(raw: unknown): Promise<void> {
    if (!isWebviewMessage(raw)) {
      return;
    }
    const message: WebviewMessage = raw;
    switch (message.type) {
      case "ready":
        this.postData();
        return;
      case "refresh":
        await this.service.reload();
        return;
      case "open":
        await this.commands.openItem(message.id);
        return;
      case "move":
        await this.commands.moveCard(message.id, message.status, message.storyId);
        return;
      case "create":
        await this.commands.newTask(undefined, { storyId: message.storyId, status: message.status, openAfterCreate: false });
        return;
      case "newStory":
        await this.commands.newStory();
        return;
      case "archive":
        await this.commands.archive(message.id);
        return;
      case "archiveDone":
        await this.commands.archiveAllDone();
        return;
    }
  }

  private renderHtml(extensionUri: vscode.Uri): string {
    const { webview } = this.panel;
    const nonce = randomBytes(16).toString("base64");
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "dist", "webview.js"));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, "media", "board.css"));
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource}`,
      `img-src ${webview.cspSource}`,
      `font-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
    ].join("; ");
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${styleUri.toString()}">
  <title>tt Board</title>
</head>
<body>
  <div id="app"></div>
  <script nonce="${nonce}" src="${scriptUri.toString()}"></script>
</body>
</html>`;
  }
}
