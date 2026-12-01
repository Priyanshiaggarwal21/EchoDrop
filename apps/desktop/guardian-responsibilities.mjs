// Internal projection from validated persisted Testing Lab state, never from a filtered UI list.
// Expired requests can still contain unfinished reviews/retests and are deliberately retained.
export function testingResponsibilities(scope) {
 const items=[];
 const add=(category,id,participants,state)=>items.push({category,id,participants:[...new Set(participants.filter(Boolean))].sort(),state});
 for(const r of scope.records){
  // An ordinary field edit cannot stand in for the next assignee's acceptance.
  if(['case','suite','mission','bug'].includes(r.kind)&&!['archived','verified','closed','duplicate'].includes(r.status)){
   const outstanding=new Set();
   for(const version of r.history??[]){
    if(version.action==='handoff-accept'){
     const accepted=version.handoffs?.find(h=>h.status==='accepted'&&h.offeredVersion===version.version-1&&h.decidedBy===version.actorId&&h.toId===version.fields.assignee);
     if(accepted)outstanding.delete(accepted.fromId);
    }
    if(version.fields.assignee)outstanding.add(version.fields.assignee);
   }
   outstanding.delete(r.fields.assignee);
   if(outstanding.size)add('testing-work',r.id,[...outstanding],'reassignment-unverified');
  }
  if(['case','suite','mission'].includes(r.kind)&&r.status!=='archived'&&r.fields.assignee)add('testing-work',r.id,[r.fields.assignee],r.status);
  if(r.kind==='bug'&&!['closed','verified','duplicate','archived'].includes(r.status))add('testing-work',r.id,[r.fields.assignee,r.fixerId,...(r.handoffs??[]).filter(h=>h.status==='pending').map(h=>h.toId)],r.status);
  if(r.kind==='room'&&r.status==='active')add('testing-session',r.id,[r.authorId,r.controllerId,...(r.participants??[]).filter(p=>p.joined).map(p=>p.id)],r.status);
  if(r.kind==='world'&&r.runtime?.state==='running')add('testing-session',r.id,[r.authorId],'running');
 }
 for(const artifact of scope.artifacts??[])if(!artifact.purged)add('testing-work',artifact.id,[artifact.actorId],'retained-artifact');
 for(const r of scope.runs)if(['running','pending'].includes(r.state))add('testing-work',r.id,[r.actorId],r.state);
 for(const x of scope.exchangeRequests??[])if(!['completed','cancelled','declined','revoked'].includes(x.status))add('testing-review',x.id,[x.requesterId,x.participantId,x.reviewerId],x.status);
 for(const g of scope.guestInvitations??[])if(g.status!=='revoked')add('testing-grant',g.id,[g.ownerId,g.principalId],g.status);
 return {projectId:scope.projectId,contextId:scope.contextId,revision:scope.revision,items:items.sort((a,b)=>a.category.localeCompare(b.category)||a.id.localeCompare(b.id))};
}
