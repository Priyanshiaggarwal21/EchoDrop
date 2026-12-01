export const PROJECT_TOOLS = [
  ['project-finder', 'Context Finder'],
  ['project-testing', 'Testing Lab'],
  ['project-content', 'Secure sharing & delivery history'],
  ['project-queue', 'Source delivery queue'],
  ['project-pulse', 'Project Pulse'],
  ['pulse-source-intent', 'Intent Guard'],
  ['pulse-source-contract', 'Contract & runtime compatibility'],
  ['pulse-source-environment', 'Works-on-My-Machine Rescue / dependencies'],
  ['project-dna', 'Living Project DNA'],
  ['pulse-source-guardian', 'Continuity Guardian'],
  ['project-recovery', 'Metadata snapshot / restore'],
  ['project-inventory', 'Known devices & settlement'],
];
export function localScopeKey(scopes, projectId, contextId) {
  const scope = scopes.find(s => s.projectId === projectId && s.contextId === contextId);
  return scope ? `${scope.projectId}:${scope.contextId ?? ''}` : '';
}

export const PROJECT_GROUPS = ['overview','build','test','collaborate','continuity','delivery'];
export function projectGroup(section){return section==='tools'?'delivery':['teams','collaboration'].includes(section)?'collaborate':section;}
export const TOOL_GROUPS = Object.freeze({
 'project-finder':'continuity','project-testing':'test','project-content':'delivery','project-queue':'delivery',
 'project-pulse':'continuity','pulse-source-intent':'collaborate','pulse-source-contract':'build',
 'pulse-source-environment':'build','pulse-source-content':'delivery','project-dna':'continuity','pulse-source-guardian':'continuity',
 'project-recovery':'continuity','project-inventory':'continuity'
});
const PULSE_SOURCE_TOOLS = Object.freeze({intent:'pulse-source-intent',contract:'pulse-source-contract',environment:'pulse-source-environment',content:'pulse-source-content',guardian:'pulse-source-guardian',testing:'project-testing'});
export function pulseSourceTarget(source){const id=PULSE_SOURCE_TOOLS[source];return id?{id,group:TOOL_GROUPS[id]}:null;}
export function toolsForGroup(group){return group==='all'?PROJECT_TOOLS:PROJECT_TOOLS.filter(([id])=>TOOL_GROUPS[id]===group);}
