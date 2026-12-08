import type { ExtensionMessage, WebviewMessage } from "../protocol.ts";
import {
  DEFAULT_FILTER,
  buildLanes,
  collectTags,
  isFilterActive,
  isLaneArchivable,
  resolveDrop,
  storyHue,
  type BoardCard,
  type BoardData,
  type BoardLane,
  type BoardStory,
  type BoardViewFilter,
  type StorySelection,
} from "./model.ts";

interface VsCodeApi {
  postMessage(message: WebviewMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

type Child = Node | string | null | undefined | false;

const vscodeApi = acquireVsCodeApi();
const DRAG_TYPE = "application/x-tt-task";

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined) {
      element.setAttribute(name, value);
    }
  }
  for (const child of children) {
    if (child !== null && child !== undefined && child !== false) {
      element.append(child);
    }
  }
  return element;
}

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

function archiveIcon(): SVGSVGElement {
  const icon = document.createElementNS(SVG_NAMESPACE, "svg");
  icon.setAttribute("viewBox", "0 0 16 16");
  icon.setAttribute("aria-hidden", "true");
  icon.classList.add("icon-svg");
  const shape = document.createElementNS(SVG_NAMESPACE, "path");
  shape.setAttribute("d", "M1.5 2.5h13v3h-13z M2.5 5.5v8h11v-8 M6 8.5h4");
  icon.append(shape);
  return icon;
}

function restoreFilter(): BoardViewFilter {
  const saved = vscodeApi.getState() as { filter?: Partial<BoardViewFilter> } | undefined;
  return { ...DEFAULT_FILTER, ...(saved?.filter ?? {}) };
}

class BoardView {
  private data: BoardData | null = null;
  private filter: BoardViewFilter = restoreFilter();
  private draggedCardId: number | null = null;

  private readonly storySelect = h("select", { title: "Filter by story" });
  private readonly tagSelect = h("select", { title: "Filter by tag" });
  private readonly searchInput = h("input", { type: "search", placeholder: "Search…", title: "Search in titles and descriptions" });
  private readonly groupCheckbox = h("input", { type: "checkbox", id: "group-by-story" });
  private readonly clearButton = h("button", { class: "secondary", title: "Clear filters" }, "Clear");
  private readonly issuesBadge = h("span", { class: "issues", title: "Run `tt check` in a terminal for details" });
  private readonly summary = h("span", { class: "summary" });
  private readonly newTaskButton = h("button", { title: "Create a task without a story" }, "+ Task");
  private readonly board = h("div", { class: "board" });

  mount(container: HTMLElement): void {
    const newStoryButton = h("button", { title: "Create a user story" }, "+ Story");
    const refreshButton = h("button", { class: "secondary icon refresh", title: "Reload from disk" }, "⟳");
    const toolbar = h(
      "header",
      { class: "toolbar" },
      this.storySelect,
      this.tagSelect,
      this.searchInput,
      h("label", { class: "toggle", for: "group-by-story" }, this.groupCheckbox, "Group by story"),
      this.clearButton,
      h("span", { class: "spacer" }),
      this.issuesBadge,
      this.summary,
      this.newTaskButton,
      newStoryButton,
      refreshButton,
    );
    container.append(toolbar, this.board);

    this.storySelect.addEventListener("change", () => this.updateFilter({ story: this.parseStory(this.storySelect.value) }));
    this.tagSelect.addEventListener("change", () => this.updateFilter({ tag: this.tagSelect.value || null }));
    this.searchInput.addEventListener("input", () => this.updateFilter({ text: this.searchInput.value }));
    this.groupCheckbox.addEventListener("change", () => this.updateFilter({ groupByStory: this.groupCheckbox.checked }));
    this.clearButton.addEventListener("click", () =>
      this.updateFilter({ story: "all", tag: null, text: "" }),
    );
    this.newTaskButton.addEventListener("click", () => {
      if (this.data) {
        vscodeApi.postMessage({ type: "create", status: this.data.columns[0] ?? "", storyId: null });
      }
    });
    newStoryButton.addEventListener("click", () => vscodeApi.postMessage({ type: "newStory" }));
    refreshButton.addEventListener("click", () => vscodeApi.postMessage({ type: "refresh" }));
    window.addEventListener("message", (event: MessageEvent<ExtensionMessage>) => this.receive(event.data));
    vscodeApi.postMessage({ type: "ready" });
  }

  private receive(message: ExtensionMessage): void {
    if (message.type === "error") {
      this.data = null;
      this.board.replaceChildren(h("p", { class: "empty" }, message.message));
      return;
    }
    this.data = message.data;
    this.sanitizeFilter();
    this.render();
  }

  private parseStory(value: string): StorySelection {
    return value === "all" || value === "none" ? value : Number(value);
  }

  private sanitizeFilter(): void {
    if (!this.data) {
      return;
    }
    const { story, tag } = this.filter;
    if (typeof story === "number" && !this.data.stories.some((item) => item.id === story)) {
      this.filter = { ...this.filter, story: "all" };
    }
    if (tag !== null && !collectTags(this.data).includes(tag)) {
      this.filter = { ...this.filter, tag: null };
    }
  }

  private updateFilter(patch: Partial<BoardViewFilter>): void {
    this.filter = { ...this.filter, ...patch };
    vscodeApi.setState({ filter: this.filter });
    this.render();
  }

  private render(): void {
    if (!this.data) {
      return;
    }
    this.syncToolbar(this.data);
    const lanes = buildLanes(this.data, this.filter);
    this.board.style.setProperty("--columns", String(this.data.columns.length));
    this.board.replaceChildren(this.renderColumnHeaders(this.data, lanes), ...lanes.map((lane) => this.renderLane(this.data as BoardData, lane)));
    if (this.data.tasks.length === 0 && this.data.stories.length === 0) {
      this.board.append(h("p", { class: "empty" }, "No tasks yet. Use “+ Task” or “+ Story” to start."));
    }
  }

  private syncToolbar(data: BoardData): void {
    const storyOptions = [
      h("option", { value: "all" }, "All stories"),
      ...data.stories.map((story) => h("option", { value: String(story.id) }, `#${story.id} ${story.title}`)),
      h("option", { value: "none" }, "No story"),
    ];
    this.storySelect.replaceChildren(...storyOptions);
    this.storySelect.value = String(this.filter.story);

    this.tagSelect.replaceChildren(
      h("option", { value: "" }, "All tags"),
      ...collectTags(data).map((tag) => h("option", { value: tag }, `#${tag}`)),
    );
    this.tagSelect.value = this.filter.tag ?? "";

    if (this.searchInput.value !== this.filter.text) {
      this.searchInput.value = this.filter.text;
    }
    this.groupCheckbox.checked = this.filter.groupByStory;
    this.newTaskButton.hidden = this.filter.groupByStory;
    this.clearButton.disabled = !isFilterActive(this.filter);

    const doneColumn = data.columns.at(-1);
    const openCount = data.tasks.filter((task) => task.status !== doneColumn).length;
    const archivedNote = data.archivedCount > 0 ? ` · ${data.archivedCount} archived` : "";
    this.summary.textContent = `${data.trackerName} · ${openCount} open / ${data.tasks.length}${archivedNote}`;
    this.issuesBadge.textContent = data.issueCount > 0 ? `⚠ ${data.issueCount} problem(s)` : "";
    this.issuesBadge.hidden = data.issueCount === 0;
  }

  private renderColumnHeaders(data: BoardData, lanes: BoardLane[]): HTMLElement {
    const headers = data.columns.map((column, index) => {
      const count = lanes.reduce((sum, lane) => sum + (lane.cells[index]?.length ?? 0), 0);
      return h("div", { class: "column-header" }, h("span", { class: "column-name" }, column), h("span", { class: "count" }, String(count)));
    });
    return h("div", { class: "row header-row" }, ...headers);
  }

  private renderLane(data: BoardData, lane: BoardLane): HTMLElement {
    const section = h("section", { class: "lane" });
    if (lane.target.kind !== "any") {
      section.append(this.renderLaneHeader(data, lane));
    }
    const cells = data.columns.map((status, index) => this.renderCell(data, lane, status, lane.cells[index] ?? []));
    section.append(h("div", { class: "row" }, ...cells));
    return section;
  }

  private renderLaneHeader(data: BoardData, lane: BoardLane): HTMLElement {
    const story = lane.story;
    const title = story ? h("button", { class: "lane-title link", title: "Open story readme.md" }, `#${story.id} ${story.title}`) : h("span", { class: "lane-title" }, "No story");
    if (story) {
      title.addEventListener("click", () => vscodeApi.postMessage({ type: "open", id: story.id }));
    }
    const progress = lane.totalCount > 0 ? Math.round((lane.doneCount / lane.totalCount) * 100) : 0;
    const bar = h("span", { class: "progress", title: `${lane.doneCount}/${lane.totalCount} done` }, h("span", { class: "progress-fill" }));
    (bar.firstChild as HTMLElement).style.setProperty("width", `${progress}%`);
    const addButton = h("button", { class: "secondary add", title: "New task in this lane" }, "+ Task");
    addButton.addEventListener("click", () =>
      vscodeApi.postMessage({ type: "create", status: data.columns[0] ?? "", storyId: story?.id ?? null }),
    );
    const archiveButton =
      story && isLaneArchivable(lane)
        ? h("button", { class: "secondary archive", title: "All tasks are done — move this story to tasks/archive" }, archiveIcon(), "Archive")
        : null;
    if (story && archiveButton) {
      archiveButton.addEventListener("click", () => vscodeApi.postMessage({ type: "archive", id: story.id }));
    }
    const header = h(
      "div",
      { class: "lane-header" },
      story ? this.storyDot(story) : null,
      title,
      addButton,
      story ? h("span", { class: "chip status" }, story.status) : null,
      ...(story?.tags ?? []).map((tag) => h("span", { class: "chip tag" }, `#${tag}`)),
      bar,
      h("span", { class: "count" }, `${lane.doneCount}/${lane.totalCount}`),
      archiveButton,
    );
    return header;
  }

  private storyDot(story: BoardStory): HTMLElement {
    const dot = h("span", { class: "story-dot" });
    dot.style.setProperty("--hue", String(storyHue(story.id)));
    return dot;
  }

  private renderCell(data: BoardData, lane: BoardLane, status: string, cards: BoardCard[]): HTMLElement {
    const cell = h("div", { class: "cell" }, ...cards.map((card) => this.renderCard(data, lane, card)));
    cell.addEventListener("dragover", (event) => {
      if (event.dataTransfer?.types.includes(DRAG_TYPE)) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        cell.classList.add("drop-target");
      }
    });
    cell.addEventListener("dragleave", (event) => {
      if (!cell.contains(event.relatedTarget as Node | null)) {
        cell.classList.remove("drop-target");
      }
    });
    cell.addEventListener("drop", (event) => {
      event.preventDefault();
      cell.classList.remove("drop-target");
      const id = Number(event.dataTransfer?.getData(DRAG_TYPE));
      this.dropCard(id, status, lane);
    });
    return cell;
  }

  private dropCard(id: number, status: string, lane: BoardLane): void {
    const card = this.data?.tasks.find((task) => task.id === id);
    if (!card) {
      return;
    }
    const result = resolveDrop(card, status, lane.target);
    if (!result) {
      return;
    }
    card.status = result.status;
    if (result.storyId !== undefined) {
      card.storyId = result.storyId;
    }
    this.render();
    vscodeApi.postMessage({ type: "move", id, ...result });
  }

  private renderCard(data: BoardData, lane: BoardLane, card: BoardCard): HTMLElement {
    const story = card.storyId === null ? undefined : data.stories.find((item) => item.id === card.storyId);
    const showStory = story !== undefined && lane.target.kind === "any";
    const isDone = card.status === data.columns.at(-1);
    const element = h(
      "article",
      { class: `card${isDone ? " done" : ""}`, draggable: "true", tabindex: "0", title: "Click to open · drag to move" },
      h("div", { class: "card-title" }, h("span", { class: "card-id" }, `#${card.id}`), card.title),
      card.excerpt ? h("div", { class: "card-excerpt" }, card.excerpt) : null,
      showStory || card.tags.length > 0
        ? h(
            "div",
            { class: "card-meta" },
            showStory ? h("span", { class: "chip story" }, this.storyDot(story), story.title) : null,
            ...card.tags.map((tag) => h("span", { class: "chip tag" }, `#${tag}`)),
          )
        : null,
    );
    if (this.draggedCardId === card.id) {
      element.classList.add("dragging");
    }
    const open = (): void => vscodeApi.postMessage({ type: "open", id: card.id });
    element.addEventListener("click", open);
    element.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        open();
      }
    });
    element.addEventListener("dragstart", (event) => {
      this.draggedCardId = card.id;
      event.dataTransfer?.setData(DRAG_TYPE, String(card.id));
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
      }
      element.classList.add("dragging");
    });
    element.addEventListener("dragend", () => {
      this.draggedCardId = null;
      element.classList.remove("dragging");
    });
    return element;
  }
}

const app = document.getElementById("app");
if (app) {
  new BoardView().mount(app);
}
