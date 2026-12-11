# tt — file-based task tracker

A tiny kanban tracker that lives in your repository:

- every task is a Markdown file with YAML front-matter;
- every user story is a folder with a `readme.md` and its tasks inside;
- ids are sequential integers (`#1`, `#2`, …) shared by stories and tasks.

No server and no database. Use it from the terminal (`tt` CLI + interactive board),
from VS Code (board with drag & drop + sidebar tree), or just edit the files by hand.

```
your-project/
  src/ …
  tasks/
    .tracker.yml                  # tracker config
    001-login-via-oauth/          # story #1
      readme.md
      002-login-form.md           # task #2 in story #1
      003-oauth-google.md
    004-footer-fix.md             # task #4 without a story
    archive/                      # finished work, hidden from boards and lists
      005-onboarding/             # archived story with its tasks
```

## Contents

- [Requirements](#requirements)
- [Install the CLI](#install-the-cli)
- [Install the VS Code extension](#install-the-vs-code-extension)
- [Quick start](#quick-start)
- [File format](#file-format)
- [CLI reference](#cli-reference)
- [Archive](#archive)
- [Terminal board](#terminal-board)
- [VS Code extension](#vs-code-extension)
- [Working in a team](#working-in-a-team)
- [Development](#development)

## Requirements

- Node.js 22 or newer (`node -v`)
- VS Code 1.95 or newer, only for the extension

## Install the CLI

Clone and link (recommended if you also want the VS Code extension):

```sh
git clone https://github.com/demansh/task-tracker.git tt
cd tt
npm install          # also builds dist/ via the prepare script
npm link             # puts `tt` on your PATH
tt --help
```

Or install straight from GitHub without keeping a clone:

```sh
npm install -g github:demansh/task-tracker
```

To uninstall: `npm unlink -g tt-tracker` (or `npm uninstall -g tt-tracker`).

## Install the VS Code extension

From the cloned repository:

```sh
npm install                      # root dependencies are bundled into the extension
cd vscode
npm install
npm run install-extension        # builds tt-board.vsix and runs `code --install-extension`
```

If the `code` command is not found, run *Shell Command: Install 'code' command in PATH* from the
VS Code command palette, or install `vscode/tt-board.vsix` via *Extensions → … → Install from VSIX…*.

## Quick start

Inside the project where you want to track work:

```sh
cd ~/projects/my-app
tt init                                  # creates tasks/.tracker.yml (or: tt init docs/tasks)
tt story Login via OAuth -t auth         # story #1  → tasks/001-login-via-oauth/readme.md
tt new Login form --story 1 -t ui        # task #2   → inside story #1
tt new Fix footer padding                # task #3   → tasks/003-fix-footer-padding.md
tt start 2                               # #2 → doing
tt rename 2 Sign-in form                 # → tasks/001-login-via-oauth/002-sign-in-form.md
tt ls                                    # list grouped by story
tt board                                 # interactive board in the terminal
tt open 2                                # write the description in your editor
git add tasks && git commit -m "Plan login work"
```

In VS Code: open the project folder, click the **tt Tasks** icon in the activity bar,
then the board icon in its title bar.

## File format

### Task

```markdown
---
id: 2
title: Login form
status: doing
tags: [ui, auth]
created: 2026-12-05
---

Free-form description in Markdown: context, acceptance criteria, checklists, links.
```

| Field     | Required | Notes                                                        |
|-----------|----------|--------------------------------------------------------------|
| `id`      | yes      | positive integer, unique across all stories and tasks        |
| `title`   | yes      | non-empty string                                             |
| `status`  | yes      | one of `columns` from `.tracker.yml`                         |
| `tags`    | no       | list of strings; new files always get `tags: []`             |
| `created` | no       | set by `tt` on creation                                      |
| *other*   | no       | any extra fields (`estimate`, `assignee`, …) are preserved   |

### Story

A folder directly under `tasks/` containing `readme.md` with the same front-matter fields.
Every other `.md` file in that folder is a task of the story. Nested folders inside a story are ignored
(reported by `tt check`).

### `.tracker.yml`

```yaml
nextId: 5
columns:
  - todo
  - doing
  - done
```

- `columns` — board columns, in order. The first one is the default for new tasks, the last one means "done".
  You can rename or add columns (e.g. `[backlog, todo, doing, review, done]`).
- `nextId` — the counter. `tt` always uses `max(nextId, highest id in files + 1)`,
  so a file created by hand never causes id reuse.

### Rules worth knowing

- File and folder names (`002-login-form.md`) are generated from id and title for readability only;
  the id in front-matter is the source of truth. Renaming files is safe.
- `tt rename 2 Sign-in form` updates `title` and renames the file to `002-sign-in-form.md`
  (a story's folder is renamed with its tasks inside). Archived items stay in `archive/`.
  If the new name is already taken, nothing changes.
- Changing status edits front-matter only — files never move between folders because of status.
- Moving a task to another story (`tt assign`, or drag & drop between lanes in VS Code) moves the file.
- Titles may use any language; slugs keep Unicode letters (`001-логин-через-oauth`).

## CLI reference

Run `tt --help` or `tt <command> --help` for details.

| Command                                   | What it does                                             |
|-------------------------------------------|----------------------------------------------------------|
| `tt init [dir]`                           | create a tracker (default `./tasks`)                     |
| `tt new <title> [-s story] [-t tags] [-m text] [--status s] [-e]` | create a task (`-e` opens it in the editor) |
| `tt story <title> [-t tags] [-m text] [-e]` | create a story                                         |
| `tt mv <id> <status>`                     | change status of a task or story                         |
| `tt start <ids…>` / `tt done <ids…>`      | move to the second / last column                         |
| `tt rename <id> <title>`                  | change the title and rename the file (story: its folder) |
| `tt assign <id> [story]`                  | move a task into a story, or out of any story            |
| `tt ls [-s statuses] [--story id\|none] [-t tags] [-q text] [-o]` | list tasks grouped by story (`-o` hides done) |
| `tt archive <ids…>` / `tt archive --done` | move stories / loose tasks to `archive/`; `--done` = all finished |
| `tt unarchive <ids…>`                     | bring them back                                          |
| `tt ls --archived`                        | list the archive                                         |
| `tt board [-p]`                           | interactive board (`-p` prints it once)                  |
| `tt show <id>` / `tt open <id>` / `tt path <id>` | print / open in editor / print path               |
| `tt check`                                | validate files; exits with code 1 on problems            |

- Ids can be written as `3` or `#3`. Tags can be repeated (`-t ui -t auth`) or comma-separated (`-t ui,auth`).
- `tt` looks for `.tracker.yml` (or `tasks/.tracker.yml`, `docs/tasks/.tracker.yml`) from the current directory
  upwards, so it works from any subfolder of your project. Use `-C <dir>` to start the search elsewhere.
- Set `TT_DIR` to use a tracker folder with any other name (`export TT_DIR=planning/board`): `tt` skips the search
  and uses that folder (relative to the current directory or `-C`). `tt init` without an argument also creates it there.
- Editor for `tt open` / `-e`: `$TT_EDITOR`, then `$VISUAL`, `$EDITOR`, then `code`.

## Archive

Finished work goes to `tasks/archive/`, so boards, lists and the file explorer stay short.

- `tt archive 5` moves story #5 — the whole folder with its tasks — into `archive/`.
  A task without a story can be archived on its own; a task inside an active story moves only with its story.
- `tt archive --done` archives every story whose tasks are all in the last column (a story without tasks:
  when the story itself is done) and every done task without a story.
- Statuses do not change. Archived items keep their ids: `tt show 5` works, and ids are never reused.
- Archived items are hidden from `tt ls`, both boards and the VS Code tree (except its *Archive* group).
  New tasks cannot be added to an archived story — `tt unarchive 5` first.
- You can also archive by hand: move the folder or file into `tasks/archive/`.

## Terminal board

`tt board` shows the columns side by side and updates live when files change.

| Key                    | Action                                         |
|------------------------|------------------------------------------------|
| `←↓↑→` / `hjkl`        | move cursor                                    |
| `<` `>` / `Shift+←→`   | move the card to the previous / next column    |
| `Enter` / `o`          | open the task file in the editor               |
| `n`                    | new task (inside the filtered story, if any)   |
| `/`                    | live search in titles and descriptions         |
| `s`                    | cycle story filter: all → each story → none    |
| `c`                    | clear filters                                  |
| `A`                    | archive all finished stories and done tasks    |
| `r`                    | reload                                         |
| `q` / `Ctrl+C`         | quit                                           |

## VS Code extension

- **Board** (`tt: Open Board`): drag & drop cards between columns; with *Group by story* every story is a
  swimlane, and dropping a card into another lane moves it to that story. Filters by story, tag and text.
  Click a card to open its file in a new tab (same editor group); `+ Task` creates a task in that lane
  (or, with grouping off, in the toolbar — without a story).
- **Stories tree** in the *tt Tasks* sidebar with progress per story; right-click for
  *New Task*, *Change Status…*, *Move to Story…*, *Edit Tags…*.
- **Tags**: new files get an empty `tags: []` line; *Edit Tags…* picks existing tags or adds new ones.
- **Archive**: *Archive* button on the header of a story whose tasks are all done, *Archive All Done* in the
  tree toolbar, *Archive* / *Restore from Archive* in the tree context menu, and an *Archive* group in the tree.
  Each archive action shows a notification with *Undo*.
- **Status bar** shows open tasks and file problems.
- Setting `tt.trackerPath` selects the tracker folder when a workspace has several (default: auto-detect).
  *Initialize Tracker* creates the tracker there, or asks for a folder (default `tasks`) when the setting is empty.

Details: [vscode/README.md](vscode/README.md).

## Working in a team

Tasks are plain files, so they are reviewed, branched and merged like code. One caveat:
**ids are allocated locally**. If two people create a task on different branches, both get the same next id,
and after merging there is a duplicate. `tt check` reports it (and commands refuse to act on an ambiguous id).
To fix, change the `id` in one of the files to an unused number and bump `nextId` if needed.

Ways to avoid it: create tasks on the main branch and pull often, or let one person own planning.
Running `tt check` in CI catches duplicates before they land.

## Development

```
src/core/      parsing, scanning, id allocation, operations, filters (no UI, no VS Code)
src/cli/       `tt` commands (commander) and the terminal board (src/cli/board)
test/          vitest tests for core and the terminal board
vscode/        VS Code extension: tree, webview board, commands; bundles src/core with esbuild
vscode/test/   tests for the extension's pure logic
```

```sh
npm install
npm test               # vitest: core, CLI board, extension logic
npm run typecheck
npm run dev -- ls      # run the CLI from sources (Node strips TypeScript types natively)
cd vscode && npm run watch    # rebuild on change; open vscode/ in VS Code and press F5 to debug
```
