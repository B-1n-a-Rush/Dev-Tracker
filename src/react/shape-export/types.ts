export interface ExportLayer {
  readonly id: string;
  readonly title: string;
  readonly help: string;
  readonly available: boolean;
  readonly checked: boolean;
}

export interface ExportSnapshot {
  readonly layers: readonly ExportLayer[];
  readonly isAdmin: boolean;
  readonly includeDrafts: boolean;
  readonly includeFadedProjects: boolean;
  readonly hasFadedProjects: boolean;
  readonly scope: 'published' | 'analysis' | 'view';
  readonly toolLayer?: string;
  readonly busy: boolean;
  readonly message: string;
  readonly preview: string;
  readonly error: boolean;
}

export interface ExportActions {
  toggleLayer(id: string, checked: boolean): void;
  selectAll(): void;
  clearSelection(): void;
  refresh(): void;
  setIncludeDrafts(checked: boolean): void;
  setIncludeFadedProjects(checked: boolean): void;
  setScope(scope: ExportSnapshot['scope']): void;
  download(): void;
  close(): void;
  help(): void;
}

export interface ExportBridge {
  getSnapshot(): ExportSnapshot;
  subscribe(listener: () => void): () => void;
  readonly actions: ExportActions;
}
