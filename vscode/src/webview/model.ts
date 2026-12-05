export interface BoardCard {
  id: number;
  title: string;
  status: string;
  tags: string[];
  storyId: number | null;
  excerpt: string;
}

export interface BoardStory {
  id: number;
  title: string;
  status: string;
  tags: string[];
}

export interface BoardData {
  trackerName: string;
  columns: string[];
  stories: BoardStory[];
  tasks: BoardCard[];
  issueCount: number;
  archivableCount: number;
  archivedCount: number;
}

export type StorySelection = "all" | "none" | number;

export interface BoardViewFilter {
  story: StorySelection;
  tag: string | null;
  text: string;
  groupByStory: boolean;
}

export type LaneTarget = { kind: "any" } | { kind: "story"; storyId: number } | { kind: "loose" };

export interface BoardLane {
  key: string;
  target: LaneTarget;
  story: BoardStory | null;
  cells: BoardCard[][];
  totalCount: number;
  doneCount: number;
}

export const DEFAULT_FILTER: BoardViewFilter = { story: "all", tag: null, text: "", groupByStory: true };

export function isFilterActive(filter: BoardViewFilter): boolean {
  return filter.story !== "all" || filter.tag !== null || filter.text.trim() !== "";
}

export function collectTags(data: BoardData): string[] {
  return [...new Set(data.tasks.flatMap((task) => task.tags))].sort((left, right) => left.localeCompare(right));
}

export function matchesViewFilter(card: BoardCard, filter: BoardViewFilter): boolean {
  if (filter.story === "none" && card.storyId !== null) {
    return false;
  }
  if (typeof filter.story === "number" && card.storyId !== filter.story) {
    return false;
  }
  if (filter.tag !== null && !card.tags.includes(filter.tag)) {
    return false;
  }
  const needle = filter.text.trim().toLowerCase();
  if (needle && !`#${card.id} ${card.title}\n${card.excerpt}`.toLowerCase().includes(needle)) {
    return false;
  }
  return true;
}

function splitByColumn(columns: string[], cards: BoardCard[]): BoardCard[][] {
  return columns.map((column) => cards.filter((card) => card.status === column));
}

function buildLane(key: string, target: LaneTarget, story: BoardStory | null, data: BoardData, cards: BoardCard[], allCards: BoardCard[]): BoardLane {
  const doneColumn = data.columns.at(-1);
  return {
    key,
    target,
    story,
    cells: splitByColumn(data.columns, cards),
    totalCount: allCards.length,
    doneCount: allCards.filter((card) => card.status === doneColumn).length,
  };
}

export function buildLanes(data: BoardData, filter: BoardViewFilter): BoardLane[] {
  const visible = data.tasks.filter((card) => matchesViewFilter(card, filter)).sort((left, right) => left.id - right.id);
  if (!filter.groupByStory) {
    return [buildLane("all", { kind: "any" }, null, data, visible, data.tasks)];
  }
  const hasContentFilter = filter.tag !== null || filter.text.trim() !== "";
  const lanes: BoardLane[] = [];
  for (const story of data.stories) {
    if (typeof filter.story === "number" && filter.story !== story.id) {
      continue;
    }
    if (filter.story === "none") {
      continue;
    }
    const cards = visible.filter((card) => card.storyId === story.id);
    if (cards.length === 0 && hasContentFilter) {
      continue;
    }
    const allCards = data.tasks.filter((card) => card.storyId === story.id);
    lanes.push(buildLane(`story-${story.id}`, { kind: "story", storyId: story.id }, story, data, cards, allCards));
  }
  const looseCards = visible.filter((card) => card.storyId === null);
  const showLooseLane = filter.story === "all" || filter.story === "none";
  if (showLooseLane && (looseCards.length > 0 || !hasContentFilter)) {
    const allLoose = data.tasks.filter((card) => card.storyId === null);
    lanes.push(buildLane("loose", { kind: "loose" }, null, data, looseCards, allLoose));
  }
  return lanes;
}

export interface DropResult {
  status: string;
  storyId?: number | null;
}

export function resolveDrop(card: BoardCard, status: string, target: LaneTarget): DropResult | null {
  const targetStoryId = target.kind === "story" ? target.storyId : target.kind === "loose" ? null : card.storyId;
  const isStatusChanged = card.status !== status;
  const isStoryChanged = targetStoryId !== card.storyId;
  if (!isStatusChanged && !isStoryChanged) {
    return null;
  }
  return isStoryChanged ? { status, storyId: targetStoryId } : { status };
}

export function isLaneArchivable(lane: BoardLane): boolean {
  return lane.target.kind === "story" && lane.totalCount > 0 && lane.doneCount === lane.totalCount;
}

export function storyHue(storyId: number): number {
  return (storyId * 137) % 360;
}
