import { styleText } from "node:util";
import { activeTasks, type Task } from "../../core/index.ts";
import { boardColumns, type BoardState } from "./state.ts";

type Style = Parameters<typeof styleText>[0];

export interface ViewOptions {
  width: number;
  height?: number;
  colors: boolean;
}

const CARD_HEIGHT = 2;
const CHROME_HEIGHT = 5;
const SEPARATOR = "│";
const HELP = "←↓↑→ move cursor  </> move card  ⏎ open  n new  / search  s story  c clear  A archive done  r reload  q quit";

function visibleLength(text: string): number {
  return [...text].length;
}

export function fitText(text: string, width: number): string {
  if (width <= 0) {
    return "";
  }
  const characters = [...text];
  if (characters.length <= width) {
    return text + " ".repeat(width - characters.length);
  }
  return `${characters.slice(0, width - 1).join("")}…`;
}

function storyTitles(state: BoardState): Map<number, string> {
  return new Map(state.workspace.stories.map((story) => [story.id, story.title]));
}

function describeStoryFilter(state: BoardState): string | null {
  const { storyId } = state.filter;
  if (storyId === null) {
    return null;
  }
  if (storyId === "none") {
    return "story: none";
  }
  return `story: #${storyId} ${storyTitles(state).get(storyId) ?? ""}`.trimEnd();
}

function scrollStart(selectedRow: number, cardCount: number, visibleCards: number): number {
  const centered = selectedRow - Math.floor(visibleCards / 2);
  return Math.max(0, Math.min(centered, cardCount - visibleCards));
}

export function renderBoard(state: BoardState, options: ViewOptions): string[] {
  const paint = (style: Style, text: string): string =>
    options.colors ? styleText(style, text, { validateStream: false }) : text;
  const isInteractive = options.height !== undefined;
  const columns = boardColumns(state);
  const columnNames = state.workspace.config.columns;
  const columnCount = Math.max(columnNames.length, 1);
  const columnWidth = Math.max(8, Math.floor((options.width - (columnCount - 1)) / columnCount));
  const titles = storyTitles(state);
  const lastColumnIndex = columnNames.length - 1;

  const renderCard = (task: Task, columnIndex: number, isSelected: boolean): [string, string] => {
    const storyTitle = task.storyId === null ? null : titles.get(task.storyId);
    const details = [
      storyTitle === undefined || storyTitle === null ? null : `◆ ${storyTitle}`,
      ...task.tags.map((tag) => `#${tag}`),
    ]
      .filter(Boolean)
      .join(" ");
    const titleLine = fitText(` #${task.id} ${task.title}`, columnWidth);
    const detailsLine = fitText(details ? `   ${details}` : "", columnWidth);
    if (isSelected) {
      return [paint(["inverse", "bold"], titleLine), paint("inverse", detailsLine)];
    }
    const titleStyle: Style = columnIndex === lastColumnIndex ? "dim" : "reset";
    return [paint(titleStyle, titleLine), paint("dim", detailsLine)];
  };

  const filterParts = [describeStoryFilter(state), state.filter.text ? `search: "${state.filter.text}"` : null].filter(
    (part): part is string => part !== null,
  );
  const visibleTaskCount = columns.reduce((sum, cards) => sum + cards.length, 0);
  const headerLeft = ["tt board", ...filterParts].join("  ·  ");
  const headerRight = `${visibleTaskCount}/${activeTasks(state.workspace).length} tasks`;
  const headerGap = Math.max(1, options.width - visibleLength(headerLeft) - visibleLength(headerRight));
  const lines: string[] = [paint("bold", headerLeft) + " ".repeat(headerGap) + paint("dim", headerRight)];

  lines.push(
    columnNames
      .map((name, index) => {
        const label = fitText(` ${name.toUpperCase()} (${columns[index]?.length ?? 0})`, columnWidth);
        const isActive = isInteractive && index === state.columnIndex;
        return paint(isActive ? ["bold", "cyan", "underline"] : "bold", label);
      })
      .join(paint("dim", SEPARATOR)),
  );
  lines.push(paint("dim", columnNames.map(() => "─".repeat(columnWidth)).join("┼")));

  const maxCards = Math.max(...columns.map((cards) => cards.length), 0);
  const visibleCards = isInteractive
    ? Math.max(1, Math.floor(((options.height ?? 0) - CHROME_HEIGHT) / CARD_HEIGHT))
    : maxCards;
  const cells = columns.map((cards, columnIndex) => {
    const selectedRow = state.rowIndexes[columnIndex] ?? 0;
    const start = isInteractive ? scrollStart(selectedRow, cards.length, visibleCards) : 0;
    const blank = " ".repeat(columnWidth);
    const columnLines: string[] = [];
    for (let offset = 0; offset < visibleCards; offset += 1) {
      const rowIndex = start + offset;
      const task = cards[rowIndex];
      if (task) {
        const isSelected = isInteractive && columnIndex === state.columnIndex && rowIndex === selectedRow;
        columnLines.push(...renderCard(task, columnIndex, isSelected));
      } else {
        columnLines.push(blank, blank);
      }
    }
    return columnLines;
  });
  for (let lineIndex = 0; lineIndex < visibleCards * CARD_HEIGHT; lineIndex += 1) {
    lines.push(cells.map((columnLines) => columnLines[lineIndex] ?? "").join(paint("dim", SEPARATOR)));
  }

  if (!isInteractive) {
    return lines;
  }
  const { message, mode } = state;
  lines.push(message ? paint(message.isError ? "red" : "green", fitText(message.text, options.width)) : "");
  if (mode.kind === "input") {
    const storyId = state.filter.storyId;
    const prompt =
      mode.purpose === "search"
        ? "Search: "
        : `New task${typeof storyId === "number" ? ` in #${storyId}` : ""}: `;
    lines.push(`${paint("bold", prompt)}${mode.value}${paint("inverse", " ")}  ${paint("dim", "⏎ confirm  esc cancel")}`);
  } else {
    lines.push(paint("dim", fitText(HELP, options.width)));
  }
  return lines;
}
