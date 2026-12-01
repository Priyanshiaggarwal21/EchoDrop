export type NavigationMetric = { action: 'project_switch' | 'project_create' | 'command_search' | 'team_create' | 'team_link' | 'join_navigation'; outcome: 'completed' | 'cancelled'; durationMs: number; at: number };
export function sanitizeNavigationMetrics(raw: string | null | undefined, now?: number): NavigationMetric[];
export function appendNavigationMetric(raw: string | null | undefined, metric: Pick<NavigationMetric,'action'|'outcome'|'durationMs'>, now?: number): string;
export function metricCsv(raw: string | null | undefined, now?: number): string;
export function recordNavigationMetric(action: NavigationMetric['action'], outcome: NavigationMetric['outcome'], durationMs: number): void;
