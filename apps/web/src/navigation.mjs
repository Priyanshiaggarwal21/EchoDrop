import { isProjectId } from '../../../packages/core/projects.mjs';
export const AREAS = ['Home', 'Share', 'Receive', 'Workspace', 'Connect', 'Activity', 'Settings', 'Create Project', 'Create Team', 'Teams', 'Join Work', 'Project'];
export const ENTRY = Object.freeze({ screen: 'Welcome', mode: 'files', depth: 0, previous: '' });
export const PROJECT_SECTIONS = ['overview', 'build', 'test', 'collaborate', 'continuity', 'delivery', 'teams', 'collaboration', 'tools'];
export function readNavigation(state) {
  const value = state?.echoNavigation;
  return value && ['Welcome', ...AREAS].includes(value.screen) && ['files', 'project'].includes(value.mode)
    && Number.isSafeInteger(value.depth) && value.depth >= 0 && typeof value.previous === 'string'
    && (value.activeProjectId === undefined || isProjectId(value.activeProjectId))
    && (value.activeContextId === undefined || (isProjectId(value.activeProjectId) && isProjectId(value.activeContextId)))
    && (value.screen !== 'Project' || isProjectId(value.projectId))
    && (value.projectSection === undefined || (value.screen === 'Project' && PROJECT_SECTIONS.includes(value.projectSection)))
    && (value.contextId === undefined || (['collaboration', 'tools', 'build', 'test', 'collaborate', 'continuity', 'delivery'].includes(value.projectSection) && isProjectId(value.contextId)))
    && (value.screen === 'Welcome' ? value.depth === 0 : value.depth > 0)
    ? value : ENTRY;
}
export function planNavigation(current, screen, mode = current.mode, projectId, replace = false, projectSection = 'overview', contextId) {
  if (!AREAS.includes(screen) || !['files', 'project'].includes(mode) || (screen === 'Project' && !isProjectId(projectId))) throw new Error('Invalid destination.');
  if (!PROJECT_SECTIONS.includes(projectSection) || (contextId !== undefined && (screen !== 'Project' || !['collaboration', 'tools', 'build', 'test', 'collaborate', 'continuity', 'delivery'].includes(projectSection) || !isProjectId(contextId)))) throw new Error('Invalid project section.');
  const activeProjectId=current.projectId??current.activeProjectId;
  if(activeProjectId && ['Connect','Share','Receive'].includes(screen)) {
    projectId=activeProjectId;projectSection=screen==='Connect'?'teams':'tools';contextId=screen==='Connect'?undefined:(current.contextId??current.activeContextId);screen='Project';
  }
  if (current.screen === screen && current.mode === mode && current.projectId === projectId && (current.projectSection ?? 'overview') === projectSection && current.contextId === contextId) return null;
  if (screen === 'Home' && current.depth > 1) return { delta: 1 - current.depth };
  return { route: { screen, mode, depth: current.depth + (replace ? 0 : 1), previous: replace ? current.previous : current.screen, ...(screen==='Project'?{activeProjectId:projectId,...((contextId??(projectSection==='teams'&&projectId===activeProjectId?current.contextId??current.activeContextId:undefined))?{activeContextId:contextId??current.contextId??current.activeContextId}:{})}:!['Home','Create Project'].includes(screen)&&activeProjectId?{activeProjectId,...((current.contextId??current.activeContextId)?{activeContextId:current.contextId??current.activeContextId}:{})}:{}), ...(screen === 'Project' ? { projectId, projectSection, ...(contextId ? { contextId } : {}) } : {}) }, replace };
}

// Persist only a validated project/context reference; never tokens or service endpoints.
export function persistedProjectRoute(n){
 const id=n.projectId??n.activeProjectId;if(!isProjectId(id)||['Home','Welcome','Create Project','Create Team','Teams','Join Work'].includes(n.screen))return null;
 const contextId=n.contextId??n.activeContextId;
 return {screen:'Project',mode:'files',depth:1,previous:'Welcome',projectId:id,projectSection:n.screen==='Project'&&n.projectSection!=='teams'?n.projectSection??'overview':contextId?'tools':n.screen==='Project'?'teams':'tools',...(contextId?{contextId}:{}),activeProjectId:id};
}
export function restoredProjectRoute(text){try{const n=readNavigation({echoNavigation:JSON.parse(text)});return n.screen==='Project'?persistedProjectRoute(n):null;}catch{return null;}}
