export type FrontMatter = Record<string, unknown>;

export interface MarkdownDocument {
  data: FrontMatter;
  body: string;
}

interface TrackedItem {
  id: number;
  title: string;
  status: string;
  tags: string[];
  path: string;
  document: MarkdownDocument;
  isArchived: boolean;
}

export interface Task extends TrackedItem {
  kind: "task";
  storyId: number | null;
}

export interface Story extends TrackedItem {
  kind: "story";
  directory: string;
}

export type Item = Task | Story;

export interface TrackerConfig {
  nextId: number;
  columns: string[];
}

export interface WorkspaceIssue {
  path: string;
  message: string;
}

export interface Workspace {
  root: string;
  config: TrackerConfig;
  stories: Story[];
  tasks: Task[];
  issues: WorkspaceIssue[];
}
