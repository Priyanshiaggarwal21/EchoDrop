import {PROJECT_TOOLS, TOOL_GROUPS} from './project-tools.mjs';
import {isProjectId} from '../../../packages/core/projects.mjs';
/** Pure, permission-scoped command matching. Never receives access tokens. */
const ACTIONS = [
  {id:'action-home', title:'Home', group:'Navigation', area:'Home', terms:'dashboard continue working'},
  {id:'action-create', title:'Create project', group:'Projects', area:'Create Project', terms:'new project start'},
  {id:'action-team-create', title:'Create team', group:'Teams', area:'Create Team', terms:'new roster invite collaborators people'},
  {id:'action-teams', title:'Team directory', group:'Teams', area:'Teams', terms:'team switch linked projects membership'},
  {id:'action-join-work', title:'Join existing work', group:'Collaboration', area:'Join Work', terms:'invitation secure project team device'},
  {id:'action-connect', title:'Connect a device', group:'Devices', area:'Connect', terms:'pair join QR chirp manual'},
  {id:'action-share', title:'Share files', group:'Transfers', area:'Share', terms:'upload send transfer'},
  {id:'action-receive', title:'Receive files', group:'Transfers', area:'Receive', terms:'download incoming transfers'},
  {id:'action-workspace', title:'LivePreview workspace', group:'Build', area:'Workspace', terms:'preview build'},
  {id:'action-activity', title:'Transfer activity', group:'Activity', area:'Activity', terms:'progress interrupted resume'},
  {id:'action-settings', title:'Settings and appearance', group:'Settings', area:'Settings', terms:'theme dark light motion'},
];
export function searchCommands(query, projects = [], activeProjectId) {
  const term = String(query || '').trim().toLocaleLowerCase();
  const scoped = isProjectId(activeProjectId) && projects.some(p => p.id === activeProjectId);
  const sectionCommands = scoped ? PROJECT_TOOLS.map(([id,title]) => ({ id:`tool-${id}`,title,group:'Workspace tools',area:'Project',projectId:activeProjectId,projectSection:TOOL_GROUPS[id],terms:`project tools ${TOOL_GROUPS[id]} ${title}` })) : [];
  const commands = [...ACTIONS, ...sectionCommands, ...projects.filter(p => typeof p.id === 'string' && typeof p.name === 'string').map(p => ({id:`project-${p.id}`,title:p.name,group:'Projects',area:'Project',projectId:p.id,terms:'open project switch continue'}))];
  return commands.filter(item => `${item.title} ${item.group} ${item.terms}`.toLocaleLowerCase().includes(term)).slice(0, 16);
}
