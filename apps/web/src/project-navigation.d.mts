import type { Project } from '../../../packages/core/projects.mjs';
import type { ProjectSection } from './navigation.mjs';
export function readRecentProjects(raw: string | null | undefined): string[];
export function rememberRecentProject(raw: string | null | undefined, id: string): string;
export function readProjectSections(raw: string | null | undefined): Record<string, ProjectSection>;
export function rememberProjectSection(raw: string | null | undefined, id: string, section: ProjectSection): string;
export function sectionForProject(raw: string | null | undefined, id: string): ProjectSection;
export function rankedProjects<T extends Pick<Project, 'id' | 'name' | 'type' | 'archivedAt' | 'pinned'>>(projects: T[], recentIds: string[], query?: string): T[];
