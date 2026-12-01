export const PROJECT_TOOLS: readonly (readonly [string, string])[];
export function localScopeKey(scopes: {projectId:string;contextId?:string}[],projectId:string,contextId?:string):string;

export type ProjectGroup = 'overview'|'build'|'test'|'collaborate'|'continuity'|'delivery';
export const PROJECT_GROUPS: readonly ProjectGroup[];
export const TOOL_GROUPS: Readonly<Record<string,ProjectGroup>>;
export function pulseSourceTarget(source:string):{id:string;group:ProjectGroup}|null;
export function projectGroup(section:import('./navigation.mjs').ProjectSection):ProjectGroup;
export function toolsForGroup(group:ProjectGroup|'all'):typeof PROJECT_TOOLS;
