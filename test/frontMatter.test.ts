import { describe, expect, it } from "vitest";
import { TrackerError, parseMarkdown, serializeMarkdown, slugify } from "../src/core/index.ts";

describe("parseMarkdown", () => {
  it("splits front-matter and body", () => {
    // GIVEN
    const text = "---\nid: 7\ntitle: Hello\ntags: [a, b]\n---\n\nBody line\n";

    // WHEN
    const document = parseMarkdown(text);

    // THEN
    expect(document.data).toEqual({ id: 7, title: "Hello", tags: ["a", "b"] });
    expect(document.body).toBe("Body line\n");
  });

  it("handles CRLF, BOM and empty body", () => {
    // GIVEN
    const text = "﻿---\r\nid: 1\r\n---";

    // WHEN
    const document = parseMarkdown(text);

    // THEN
    expect(document.data).toEqual({ id: 1 });
    expect(document.body).toBe("");
  });

  it.each([
    ["no front-matter", "just text"],
    ["unclosed front-matter", "---\nid: 1\n"],
    ["non-mapping front-matter", "---\n- a\n- b\n---\n"],
  ])("rejects %s", (_name, text) => {
    // WHEN / THEN
    expect(() => parseMarkdown(text)).toThrow(TrackerError);
  });
});

describe("serializeMarkdown", () => {
  it("round-trips data and body", () => {
    // GIVEN
    const document = { data: { id: 3, title: "Task", custom: { nested: true } }, body: "## Notes\n\ntext" };

    // WHEN
    const reparsed = parseMarkdown(serializeMarkdown(document));

    // THEN
    expect(reparsed.data).toEqual(document.data);
    expect(reparsed.body).toBe("## Notes\n\ntext\n");
  });
});

describe("slugify", () => {
  it.each([
    ["Fix login form!", "fix-login-form"],
    ["Логин через OAuth", "логин-через-oauth"],
    ["  ---  ", "untitled"],
    ["a".repeat(80), "a".repeat(50)],
  ])("slugifies %j", (title, expected) => {
    // WHEN / THEN
    expect(slugify(title)).toBe(expected);
  });
});
