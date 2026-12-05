import { spawn } from "node:child_process";
import { TrackerError } from "../core/index.ts";

const DEFAULT_EDITOR = "code";

function resolveEditorCommand(): string[] {
  const configured = process.env.TT_EDITOR ?? process.env.VISUAL ?? process.env.EDITOR ?? DEFAULT_EDITOR;
  const parts = configured.trim().split(/\s+/).filter(Boolean);
  return parts.length > 0 ? parts : [DEFAULT_EDITOR];
}

export function openInEditor(path: string): Promise<void> {
  const [command, ...args] = resolveEditorCommand() as [string, ...string[]];
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args, path], { stdio: "inherit" });
    child.once("error", (error) => {
      reject(new TrackerError(`cannot start editor '${command}'; set TT_EDITOR`, { cause: error }));
    });
    child.once("exit", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new TrackerError(`editor '${command}' exited with code ${code}`));
      }
    });
  });
}
