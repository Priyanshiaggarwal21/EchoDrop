import { isProjectId } from '../../../packages/core/projects.mjs';
import { PROJECT_GROUPS } from './project-tools.mjs';

// Local-only navigation preferences. Never persist credentials, paths or memberships.
const validProject = id => isProjectId(id);
export function readRecentProjects(raw) {
  try {
    const value = JSON.parse(raw ?? '[]');
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter(validProject))].slice(0, 12);
  } catch { return []; }
}
export function rememberRecentProject(raw, id) {
  if (!validProject(id)) return JSON.stringify(readRecentProjects(raw));
  return JSON.stringify([id, ...readRecentProjects(raw).filter(item => item !== id)].slice(0, 12));
}
export function readProjectSections(raw) {
  try {
    const value = JSON.parse(raw ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([id, section]) => validProject(id) && PROJECT_GROUPS.includes(section)).slice(-40));
  } catch { return {}; }
}
export function rememberProjectSection(raw, id, section) {
  const existing = readProjectSections(raw);
  if (!validProject(id) || !PROJECT_GROUPS.includes(section)) return JSON.stringify(existing);
  delete existing[id];
  return JSON.stringify(Object.fromEntries([...Object.entries(existing), [id, section]].slice(-40)));
}
export function sectionForProject(raw, id) {
  return readProjectSections(raw)[id] ?? 'overview';
}
export function rankedProjects(projects, recentIds, query = '') {
  const terms = String(query).trim().toLocaleLowerCase();
  const position = new Map(recentIds.map((id, index) => [id, index]));
  return projects.filter(item => validProject(item.id) && !item.archivedAt && `${item.name} ${item.type} ${item.id.slice(0, 8)}`.toLocaleLowerCase().includes(terms)).sort((a, b) =>
    Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || (position.get(a.id) ?? 1000) - (position.get(b.id) ?? 1000) || String(a.name).localeCompare(String(b.name))
  );
}
