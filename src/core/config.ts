import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parse, stringify } from "yaml";
import { TrackerError } from "./errors.ts";
import type { TrackerConfig } from "./model.ts";

export const CONFIG_FILE = ".tracker.yml";
export const DEFAULT_TRACKER_DIR = "tasks";
export const TRACKER_DIR_CANDIDATES = [DEFAULT_TRACKER_DIR, join("docs", "tasks")];
export const TRACKER_DIR_ENV = "TT_DIR";
export const DEFAULT_COLUMNS = ["todo", "doing", "done"];

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function findExplicitTrackerRoot(startDirectory: string, explicitDirectory: string): Promise<string> {
  const root = resolve(startDirectory, explicitDirectory);
  if (await exists(join(root, CONFIG_FILE))) {
    return root;
  }
  throw new TrackerError(`no ${CONFIG_FILE} in ${root} (from ${TRACKER_DIR_ENV}); run "tt init"`);
}

export async function findTrackerRoot(startDirectory: string, explicitDirectory?: string): Promise<string> {
  const trimmedExplicitDirectory = explicitDirectory?.trim();
  if (trimmedExplicitDirectory) {
    return findExplicitTrackerRoot(startDirectory, trimmedExplicitDirectory);
  }
  let current = resolve(startDirectory);
  while (true) {
    for (const candidate of [current, ...TRACKER_DIR_CANDIDATES.map((directory) => join(current, directory))]) {
      if (await exists(join(candidate, CONFIG_FILE))) {
        return candidate;
      }
    }
    const parent = dirname(current);
    if (parent === current) {
      throw new TrackerError(`no ${CONFIG_FILE} found from ${startDirectory} upwards; run "tt init"`);
    }
    current = parent;
  }
}

function validateConfig(raw: unknown, path: string): TrackerConfig {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new TrackerError(`${path}: config must be a YAML mapping`);
  }
  const { nextId = 1, columns = DEFAULT_COLUMNS } = raw as Record<string, unknown>;
  if (typeof nextId !== "number" || !Number.isInteger(nextId) || nextId < 1) {
    throw new TrackerError(`${path}: nextId must be a positive integer`);
  }
  const areColumnsValid =
    Array.isArray(columns) &&
    columns.length > 0 &&
    columns.every((column) => typeof column === "string" && column.trim() !== "") &&
    new Set(columns).size === columns.length;
  if (!areColumnsValid) {
    throw new TrackerError(`${path}: columns must be a non-empty list of unique strings`);
  }
  return { nextId, columns: columns as string[] };
}

export async function loadConfig(root: string): Promise<TrackerConfig> {
  const path = join(root, CONFIG_FILE);
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    throw new TrackerError(`cannot read ${path}`, { cause: error });
  }
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (error) {
    throw new TrackerError(`${path}: invalid YAML`, { cause: error });
  }
  return validateConfig(raw, path);
}

export async function saveConfig(root: string, config: TrackerConfig): Promise<void> {
  await writeFile(join(root, CONFIG_FILE), stringify(config), "utf8");
}

export async function initTracker(directory: string): Promise<string> {
  const root = resolve(directory);
  const configPath = join(root, CONFIG_FILE);
  if (await exists(configPath)) {
    throw new TrackerError(`tracker already initialized at ${root}`);
  }
  await mkdir(root, { recursive: true });
  await writeFile(configPath, stringify({ nextId: 1, columns: DEFAULT_COLUMNS }), {
    encoding: "utf8",
    flag: "wx",
  });
  return root;
}
