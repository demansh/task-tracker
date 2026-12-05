import { Document, isSeq, parse, visit } from "yaml";
import { TrackerError } from "./errors.ts";
import type { FrontMatter, MarkdownDocument } from "./model.ts";

const FRONT_MATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

export function parseMarkdown(text: string): MarkdownDocument {
  const content = text.replace(/^﻿/, "");
  const match = FRONT_MATTER_PATTERN.exec(content);
  if (!match) {
    throw new TrackerError("missing YAML front-matter");
  }
  const parsed: unknown = parse(match[1] ?? "");
  if (parsed !== null && (typeof parsed !== "object" || Array.isArray(parsed))) {
    throw new TrackerError("front-matter must be a YAML mapping");
  }
  return {
    data: (parsed ?? {}) as FrontMatter,
    body: content.slice(match[0].length).replace(/^\r?\n/, ""),
  };
}

export function serializeMarkdown(document: MarkdownDocument): string {
  const yamlDocument = new Document(document.data);
  visit(yamlDocument, (_key, node) => {
    if (isSeq(node) && node.items.every((item) => !(item !== null && typeof item === "object" && "items" in item))) {
      node.flow = true;
    }
  });
  const header = yamlDocument.toString({ flowCollectionPadding: false }).trimEnd();
  const body = document.body.trim();
  return body ? `---\n${header}\n---\n\n${body}\n` : `---\n${header}\n---\n`;
}
