#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Command, InvalidArgumentError } from "commander";
import {
  DEFAULT_TRACKER_DIR,
  TRACKER_DIR_ENV,
  TrackerError,
  activeStories,
  archiveDone,
  archiveItem,
  assignTask,
  createStory,
  createTask,
  filterTasks,
  findItem,
  findTrackerRoot,
  initTracker,
  loadWorkspace,
  normalizeTags,
  renameItem,
  setStatus,
  unarchiveItem,
  type TaskFilter,
  type Workspace,
} from "../core/index.ts";
import { canRunInteractiveBoard, printBoard, runInteractiveBoard } from "./board/app.ts";
import { openInEditor } from "./editor.ts";
import { describeItem, renderIssueHint, renderIssues, renderTaskList } from "./render.ts";

interface GlobalOptions {
  dir: string;
}

function parseId(value: string): number {
  const id = Number(value.replace(/^#/, ""));
  if (!Number.isInteger(id) || id < 1) {
    throw new InvalidArgumentError(`'${value}' is not a valid id`);
  }
  return id;
}

function parseStoryReference(value: string): number | "none" {
  return value === "none" ? "none" : parseId(value);
}

function collect(value: string, previous: string[] = []): string[] {
  return [...previous, ...value.split(",")];
}

const program = new Command()
  .name("tt")
  .description("File-based task tracker: markdown tasks with YAML front-matter, stories as folders")
  .version("0.1.0")
  .option("-C, --dir <path>", "directory to start searching for the tracker from", ".");

async function openWorkspace(options: { warnOnIssues?: boolean } = {}): Promise<Workspace> {
  const { dir } = program.opts<GlobalOptions>();
  const workspace = await loadWorkspace(await findTrackerRoot(dir, process.env[TRACKER_DIR_ENV]));
  if ((options.warnOnIssues ?? true) && workspace.issues.length > 0) {
    console.error(renderIssueHint(workspace.issues.length));
  }
  return workspace;
}

program
  .command("init")
  .description(`create a tracker (default: $${TRACKER_DIR_ENV} or ./${DEFAULT_TRACKER_DIR})`)
  .argument("[directory]", "tracker directory")
  .action(async (directory: string | undefined) => {
    const { dir } = program.opts<GlobalOptions>();
    const trackerDirectory = directory ?? (process.env[TRACKER_DIR_ENV]?.trim() || DEFAULT_TRACKER_DIR);
    const root = await initTracker(resolve(dir, trackerDirectory));
    console.log(`Initialized tracker in ${root}`);
  });

program
  .command("new")
  .alias("add")
  .description("create a task")
  .argument("<title...>", "task title")
  .option("-s, --story <id>", "story to put the task into", parseId)
  .option("-t, --tag <tags>", "tag (repeatable, comma-separated)", collect)
  .option("--status <status>", "initial status (default: first column)")
  .option("-m, --message <text>", "task description")
  .option("-e, --edit", "open the created file in the editor")
  .action(
    async (
      titleWords: string[],
      options: { story?: number; tag?: string[]; status?: string; message?: string; edit?: boolean },
    ) => {
      const workspace = await openWorkspace();
      const task = await createTask(workspace, {
        title: titleWords.join(" "),
        storyId: options.story ?? null,
        tags: options.tag ?? [],
        ...(options.status ? { status: options.status } : {}),
        ...(options.message ? { body: options.message } : {}),
      });
      console.log(`Created ${describeItem(task)}`);
      if (options.edit) {
        await openInEditor(task.path);
      }
    },
  );

program
  .command("story")
  .description("create a user story (folder with readme.md)")
  .argument("<title...>", "story title")
  .option("-t, --tag <tags>", "tag (repeatable, comma-separated)", collect)
  .option("-m, --message <text>", "story description")
  .option("-e, --edit", "open the created readme.md in the editor")
  .action(async (titleWords: string[], options: { tag?: string[]; message?: string; edit?: boolean }) => {
    const workspace = await openWorkspace();
    const story = await createStory(workspace, {
      title: titleWords.join(" "),
      tags: options.tag ?? [],
      ...(options.message ? { body: options.message } : {}),
    });
    console.log(`Created ${describeItem(story)}`);
    if (options.edit) {
      await openInEditor(story.path);
    }
  });

program
  .command("mv")
  .alias("move")
  .description("change status of a task or story")
  .argument("<id>", "task or story id", parseId)
  .argument("<status>", "target column")
  .action(async (id: number, status: string) => {
    const workspace = await openWorkspace();
    const item = await setStatus(workspace, id, status);
    console.log(`Moved ${describeItem(item)} → ${item.status}`);
  });

for (const [command, status, description] of [
  ["start", 1, "move to the second column"],
  ["done", -1, "move to the last column"],
] as const) {
  program
    .command(command)
    .description(description)
    .argument("<ids...>", "task or story ids", (value: string, previous: number[] = []) => [...previous, parseId(value)])
    .action(async (ids: number[]) => {
      const workspace = await openWorkspace();
      const column = workspace.config.columns.at(status);
      if (column === undefined) {
        throw new TrackerError("tracker has no columns");
      }
      for (const id of ids) {
        const item = await setStatus(workspace, id, column);
        console.log(`Moved ${describeItem(item)} → ${item.status}`);
      }
    });
}

program
  .command("rename")
  .description("change the title of a task or story and rename its file or folder")
  .argument("<id>", "task or story id", parseId)
  .argument("<title...>", "new title")
  .action(async (id: number, titleWords: string[]) => {
    const workspace = await openWorkspace();
    const item = await renameItem(workspace, id, titleWords.join(" "));
    console.log(`Renamed ${describeItem(item)}`);
  });

program
  .command("assign")
  .description("move a task into a story, or out of any story when no story id is given")
  .argument("<id>", "task id", parseId)
  .argument("[story]", "story id", parseId)
  .action(async (id: number, storyId: number | undefined) => {
    const workspace = await openWorkspace();
    const task = await assignTask(workspace, id, storyId ?? null);
    console.log(task.storyId === null ? `Unassigned ${describeItem(task)}` : `Assigned ${describeItem(task)} → #${task.storyId}`);
  });

program
  .command("archive")
  .description("move finished stories (whole folder) or tasks without a story to the archive folder")
  .argument("[ids...]", "story or task ids", (value: string, previous: number[] = []) => [...previous, parseId(value)])
  .option("-d, --done", "archive every story whose tasks are all done and every done task without a story")
  .action(async (ids: number[] | undefined, options: { done?: boolean }) => {
    const workspace = await openWorkspace();
    if (!options.done && (!ids || ids.length === 0)) {
      throw new TrackerError("pass ids to archive or use --done");
    }
    const archived = options.done ? await archiveDone(workspace) : [];
    for (const id of ids ?? []) {
      archived.push(await archiveItem(workspace, id));
    }
    if (archived.length === 0) {
      console.log("Nothing to archive.");
    }
    for (const item of archived) {
      console.log(`Archived ${describeItem(item)}`);
    }
  });

program
  .command("unarchive")
  .description("bring archived stories or tasks back from the archive folder")
  .argument("<ids...>", "story or task ids", (value: string, previous: number[] = []) => [...previous, parseId(value)])
  .action(async (ids: number[]) => {
    const workspace = await openWorkspace();
    for (const id of ids) {
      console.log(`Restored ${describeItem(await unarchiveItem(workspace, id))}`);
    }
  });

program
  .command("ls")
  .alias("list")
  .description("list tasks grouped by story")
  .option("-s, --status <statuses>", "filter by status (repeatable, comma-separated)", collect)
  .option("--story <id>", "filter by story id, or 'none' for tasks without a story", parseStoryReference)
  .option("-t, --tag <tags>", "require tag (repeatable, comma-separated)", collect)
  .option("-q, --query <text>", "search in title and description")
  .option("-o, --open", "hide tasks in the last column")
  .option("-a, --archived", "list archived stories and tasks instead of active ones")
  .action(
    async (options: {
      status?: string[];
      story?: number | "none";
      tag?: string[];
      query?: string;
      open?: boolean;
      archived?: boolean;
    }) => {
      const workspace = await openWorkspace();
      const doneColumn = workspace.config.columns.at(-1);
      const statuses =
        options.status ?? (options.open ? workspace.config.columns.filter((column) => column !== doneColumn) : undefined);
      const filter: TaskFilter = {
        ...(statuses ? { statuses } : {}),
        ...(options.story !== undefined ? { storyId: options.story } : {}),
        ...(options.tag ? { tags: normalizeTags(options.tag) } : {}),
        ...(options.query ? { text: options.query } : {}),
      };
      const isFiltered = Object.keys(filter).length > 0;
      const tasks = filterTasks(workspace.tasks, { ...filter, archived: options.archived ? "only" : "exclude" });
      const scopedStories = options.archived ? workspace.stories.filter((story) => story.isArchived) : activeStories(workspace);
      const stories =
        typeof options.story === "number" ? scopedStories.filter((story) => story.id === options.story) : scopedStories;
      const showEmptyStories = !isFiltered || typeof options.story === "number";
      console.log(renderTaskList({ workspace, tasks, stories, showEmptyStories }));
    },
  );

program
  .command("board")
  .alias("b")
  .description("interactive kanban board in the terminal")
  .option("-p, --print", "print the board once instead of running interactively")
  .addHelpText(
    "after",
    [
      "",
      "Keys:",
      "  ←↓↑→ / hjkl        move cursor",
      "  < > / Shift+←→     move card to previous / next column",
      "  Enter / o          open task in editor",
      "  n                  new task (inside filtered story, if any)",
      "  /                  live search in titles and descriptions",
      "  s                  cycle story filter: all → each story → none",
      "  c                  clear filters",
      "  A                  archive all finished stories and done tasks",
      "  r                  reload",
      "  q / Ctrl+C         quit",
    ].join("\n"),
  )
  .action(async (options: { print?: boolean }) => {
    const workspace = await openWorkspace();
    if (options.print || !canRunInteractiveBoard()) {
      printBoard(workspace);
      return;
    }
    await runInteractiveBoard(workspace);
  });

program
  .command("show")
  .alias("cat")
  .description("print a task or story file")
  .argument("<id>", "task or story id", parseId)
  .action(async (id: number) => {
    const workspace = await openWorkspace();
    const item = findItem(workspace, id);
    console.log(describeItem(item));
    console.log();
    process.stdout.write(await readFile(item.path, "utf8"));
  });

program
  .command("open")
  .alias("edit")
  .description("open a task or story in the editor ($TT_EDITOR, $VISUAL, $EDITOR, or 'code')")
  .argument("<id>", "task or story id", parseId)
  .action(async (id: number) => {
    const workspace = await openWorkspace();
    await openInEditor(findItem(workspace, id).path);
  });

program
  .command("path")
  .description("print the file path of a task or story")
  .argument("<id>", "task or story id", parseId)
  .action(async (id: number) => {
    const workspace = await openWorkspace({ warnOnIssues: false });
    console.log(findItem(workspace, id).path);
  });

program
  .command("check")
  .description("validate tracker files: front-matter, duplicate ids, unknown statuses")
  .action(async () => {
    const workspace = await openWorkspace({ warnOnIssues: false });
    if (workspace.issues.length === 0) {
      const archivedCount = [...workspace.stories, ...workspace.tasks].filter((item) => item.isArchived).length;
      const archivedNote = archivedCount > 0 ? ` (${archivedCount} archived)` : "";
      console.log(`OK: ${workspace.stories.length} stories, ${workspace.tasks.length} tasks${archivedNote}`);
      return;
    }
    console.log(renderIssues(workspace.issues));
    process.exitCode = 1;
  });

try {
  await program.parseAsync();
} catch (error) {
  if (error instanceof TrackerError) {
    console.error(`tt: ${error.message}`);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
}
