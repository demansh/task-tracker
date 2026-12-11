# tt — Markdown Task Board for VS Code

Board and tree view for the `tt` file-based tracker (see the README in the repository root): tasks are Markdown files with YAML
front-matter, user stories are folders with a `readme.md`. Everything stays in plain files.

## Features

- **Board** (`tt: Open Board`, or the board icon in the *tt Tasks* sidebar):
  - columns from `.tracker.yml`, cards with id, title, first description line, story and tags;
  - drag & drop between columns changes `status`; with *Group by story* each story is a swimlane,
    and dropping a card into another lane moves the file into that story folder;
  - filters by story, tag and text; click a card to open its file in a new tab of the same editor group;
  - `+ Task` in a lane header creates a task in that story (or without a story) in the first column;
    with grouping off, `+ Task` in the toolbar creates a task without a story; `+ Story` creates a story.
- **Stories tree** in the activity bar: stories → tasks with status icons and progress;
  context menu: *New Task*, *Change Status…*, *Move to Story…*, *Edit Tags…*.
- **Tags**: new files always contain a `tags: []` line, so it is clear where tags go when editing by hand.
  *Edit Tags…* sets them from a list of existing tags or new ones typed comma-separated.
- **Archive**: finished stories (whole folder) and done tasks without a story move to `tasks/archive/` and disappear
  from the board. Use the *Archive* button on a fully done story lane, *Archive All Done* in the tree toolbar, or
  *Archive* / *Restore from Archive* in the tree, where archived items are listed under *Archive*.
  Every archive action offers *Undo*.
- **Status bar**: number of open tasks and tracker problems; click to open the board.
- Live updates: edits to the files (in VS Code, `tt` CLI, git) refresh the board and tree.

The tracker is found automatically (`**/.tracker.yml`); set `tt.trackerPath` to pick one explicitly.
*Initialize Tracker* uses `tt.trackerPath` if set, otherwise asks for a folder (e.g. `tasks` or `docs/tasks`).

## Install

```sh
npm install
npm run install-extension    # builds tt-board.vsix and installs it via `code --install-extension`
```
