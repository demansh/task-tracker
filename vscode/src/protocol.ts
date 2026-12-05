import type { BoardData } from "./webview/model.ts";

export type WebviewMessage =
  | { type: "ready" }
  | { type: "open"; id: number }
  | { type: "move"; id: number; status: string; storyId?: number | null }
  | { type: "create"; status: string; storyId: number | null }
  | { type: "archive"; id: number }
  | { type: "archiveDone" }
  | { type: "newStory" }
  | { type: "refresh" };

export type ExtensionMessage = { type: "data"; data: BoardData } | { type: "error"; message: string };

export function isWebviewMessage(value: unknown): value is WebviewMessage {
  if (value === null || typeof value !== "object") {
    return false;
  }
  const message = value as Record<string, unknown>;
  const isId = (candidate: unknown): boolean => typeof candidate === "number" && Number.isInteger(candidate) && candidate > 0;
  const isStoryRef = (candidate: unknown): boolean => candidate === null || isId(candidate);
  switch (message.type) {
    case "ready":
    case "archiveDone":
    case "newStory":
    case "refresh":
      return true;
    case "open":
    case "archive":
      return isId(message.id);
    case "move":
      return isId(message.id) && typeof message.status === "string" && (!("storyId" in message) || isStoryRef(message.storyId));
    case "create":
      return typeof message.status === "string" && isStoryRef(message.storyId);
    default:
      return false;
  }
}
