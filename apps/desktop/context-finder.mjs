import {guardianSourceRevision} from './guardian-authority.mjs';
// Collect through existing authorized services; no filesystem crawl or cached global index.
export async function findProjectContext(collaboration, projectId, contextId, text, sources) {
  if(typeof text!=='string'||!text.trim()||text.length>160)throw Error('Enter a search term of 1–160 characters.');
  const revision=a=>JSON.stringify([guardianSourceRevision(a),a.principalId,a.identityBinding]);
  const before=await collaboration.withGuardianAuthority(null,projectId,contextId,revision);
  const needle=text.trim().toLocaleLowerCase(),results=[],unavailable=[];let truncated=false;
  for(const [kind,collect] of Object.entries(sources)){
    try{const page=await collect();truncated ||= page.more===true;
      for(const item of page.items){if(typeof item.title!=='string'||typeof item.id!=='string')throw Error('Invalid source result.');
        if((item.title+' '+(item.summary??'')+' '+item.id).toLocaleLowerCase().includes(needle))results.push({kind,id:item.id,title:item.title.slice(0,240),summary:String(item.summary??'').slice(0,1000)});
      }
    }catch{unavailable.push(kind);}
  }
  return collaboration.withGuardianAuthority(null,projectId,contextId,a=>{
    if(revision(a)!==before)throw Error('Project or permissions changed during search. Search again.');
    return {projectId,contextId,results:results.slice(0,50),partial:truncated||results.length>50||unavailable.length>0,unavailable};
  });
}
