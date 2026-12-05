const ID_PAD_LENGTH = 3;
const MAX_SLUG_LENGTH = 50;

export const STORY_README = "readme.md";
export const ARCHIVE_DIR = "archive";

export function slugify(title: string): string {
  const slug = title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/, "");
  return slug || "untitled";
}

export function itemBaseName(id: number, title: string): string {
  return `${String(id).padStart(ID_PAD_LENGTH, "0")}-${slugify(title)}`;
}

export function isStoryReadme(fileName: string): boolean {
  return fileName.toLowerCase() === STORY_README;
}

export function isMarkdownFile(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(".md");
}
