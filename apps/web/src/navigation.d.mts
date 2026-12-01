export type Area = 'Home' | 'Share' | 'Receive' | 'Workspace' | 'Connect' | 'Activity' | 'Settings' | 'Create Project' | 'Create Team' | 'Teams' | 'Join Work' | 'Project';
export type ProjectSection = 'overview' | 'build' | 'test' | 'collaborate' | 'continuity' | 'delivery' | 'teams' | 'collaboration' | 'tools';
export interface Navigation { screen: Area | 'Welcome'; mode: 'files' | 'project'; depth: number; previous: string; projectId?: string; projectSection?: ProjectSection; contextId?: string; activeProjectId?: string; activeContextId?: string }
export const PROJECT_SECTIONS: readonly ProjectSection[];
export const AREAS: readonly Area[];
export const ENTRY: Navigation;
export function readNavigation(state: unknown): Navigation;
export function planNavigation(current: Navigation, screen: Area, mode?: 'files' | 'project', projectId?: string, replace?: boolean, projectSection?: ProjectSection, contextId?: string): null | { delta: number } | { route: Navigation; replace: boolean };

export function persistedProjectRoute(n:Navigation):Navigation|null;
export function restoredProjectRoute(text:string|null):Navigation|null;
