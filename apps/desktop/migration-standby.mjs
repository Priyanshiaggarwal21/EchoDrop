import {contentAuthority} from './content-authorization.mjs';
import {validateCollaboration,contextAccess} from '../../packages/core/collaboration.mjs';
import {isProjectId,validateProjectPatch,PROJECT_TYPES} from '../../packages/core/projects.mjs';
import {validateOffer,signMigrationValue,verifyMigrationValue} from './host-migration.mjs';
import {createHash} from 'node:crypto';

export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const columns={
 principals:['displayName','kind'],scopes:['projectId'],projectMembers:['projectId','principalId','role'],
 contexts:['projectId','name','purpose'],contextMembers:['contextId','principalId','role']
};
const base=['version','id','status','createdAt','updatedAt'];
const exact=(value,keys)=>{if(!value||Object.keys(value).sort().join()!==[...keys].sort().join())throw Error('Invalid staged project fields.');};

function transferableMetadata(collection,row){
 const keys=Object.keys(row.metadata);
 if(!keys.length)return {};
 if(collection==='principals'&&keys.length===1&&row.metadata.continuityOrigin==='host-roster/v1')
  return {continuityOrigin:'host-roster/v1'};
 throw Error('Project contains metadata without a scoped migration schema.');
}

export function exportGraph(data,project,offer,identity){
 if(Object.keys(project.metadata??{}).length)throw Error('Unsupported project metadata requires an explicit migration schema.');
 const id=project.id,successor=offer.statement.successorId;
 const contexts=data.contexts.filter(c=>c.projectId===id);
 if(contexts.some(c=>![successor,data.localPrincipalId].every(p=>contextAccess(data,id,c.id,p).canManage)))
  throw Error('Independent administrative access to every protected context is required.');
 if(data.associations.some(a=>a.projectId===id))throw Error('Shared team authority cannot be staged as project-owned state.');
 for(const c of contexts)if(!contentAuthority(data,[project],offer.statement.newFingerprint,id,c.id).canWrite)throw Error('Accepted context access required.');
 const contextIds=new Set(contexts.map(c=>c.id));
 const projectMembers=data.projectMembers.filter(m=>m.projectId===id),contextMembers=data.contextMembers.filter(m=>contextIds.has(m.contextId));
 const people=new Set([...projectMembers,...contextMembers].map(m=>m.principalId));
 const source={scopes:data.scopes.filter(s=>s.projectId===id),principals:data.principals.filter(p=>people.has(p.id)),projectMembers,contexts,contextMembers};
 const graph={version:1,localPrincipalId:data.localPrincipalId,teams:[],teamMembers:[],associations:[]};
 for(const [collection,fields] of Object.entries(columns))graph[collection]=source[collection].map(row=>({
  ...Object.fromEntries([...base,...fields].map(k=>[k,row[k]])),metadata:transferableMetadata(collection,row)
 }));
 const body={offer,project:{name:project.name,description:project.description??'',...Object.fromEntries(['type','status','pinned'].filter(k=>k in project).map(k=>[k,project[k]]))},graph};
 return {...body,signature:signMigrationValue('standby-graph',body,identity.key)};
}
export function validateGraph(pkg,live){
 exact(pkg,['offer','project','graph','signature']);const {offer,graph,project,signature}=pkg,s=validateOffer(offer,Date.now(),live);
 verifyMigrationValue('standby-graph',{offer,project,graph},signature,offer.oldCertificate,live);
 const {type,...patch}=project;validateProjectPatch(patch);
 if(!('name' in patch&&'description' in patch)||type!==undefined&&!PROJECT_TYPES.includes(type))throw Error('Invalid staged project metadata.');
 exact(graph,['version','localPrincipalId','teams','teamMembers','associations',...Object.keys(columns)]);
 for(const [collection,fields] of Object.entries(columns))for(const row of graph[collection]){
  exact(row,[...base,...fields,'metadata']);transferableMetadata(collection,row);
 }
 validateCollaboration(graph);
 if(graph.scopes.length!==1||graph.scopes[0].projectId!==s.projectId||[...graph.teams,...graph.associations,...graph.teamMembers].length||
 !graph.projectMembers.some(m=>m.principalId===s.successorId&&m.status==='active'&&['owner','admin'].includes(m.role)))throw Error('Invalid staged membership scope.');
 return s;
}
export function validateStandby(entry){
 const stage=entry.standby;if(!stage)return;
 exact(stage,['package','receipt','signature']);const s=validateGraph(stage.package,false);
 if(digest(stage.package.offer)!==digest(entry.offer))throw Error('Standby offer mismatch.');
 const receipt=stage.receipt;
 exact(receipt,['transactionId','projectId','destinationId','epoch','packageDigest','successorFingerprint']);
 if(receipt.transactionId!==s.id||receipt.projectId!==s.projectId||receipt.destinationId!==entry.localProjectId||!isProjectId(receipt.destinationId)||receipt.epoch!==s.epoch||receipt.packageDigest!==digest(stage.package)||receipt.successorFingerprint!==s.newFingerprint)throw Error('Standby receipt binding mismatch.');
 verifyMigrationValue('standby-receipt',receipt,stage.signature,entry.offer.newCertificate,false);
}
