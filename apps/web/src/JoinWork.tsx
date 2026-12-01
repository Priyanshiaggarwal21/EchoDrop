import React, {useEffect,useRef,useState} from 'react';
import {recordNavigationMetric} from './navigation-benchmark.mjs';
import type {Project} from '../../../packages/core/projects.mjs';

/** Distinguishes authenticated project invitations from device onboarding. */
export function JoinWork({onConnect,onOpenCollaboration}: {
  onConnect:()=>void;
  onOpenCollaboration:(projectId:string)=>void;
}) {
  const registry=window.echoDesktop?.registry;
  const [projects,setProjects]=useState<Project[]>([]);
  const [selected,setSelected]=useState('');
  const [error,setError]=useState('');
  const startedAt=useRef(performance.now());
  useEffect(()=>{
    if(!registry)return;
    let live=true;
    void registry.list().then(data=>{if(live)setProjects(data.projects.filter(p=>!p.archivedAt));})
      .catch(e=>{if(live)setError(e instanceof Error?e.message:'Could not open local project list.');});
    return ()=>{live=false;};
  },[registry]);
  return <section className="join-work" aria-label="Join existing work">
    <p className="eyebrow">JOIN EXISTING WORK</p><h2>Find the right connection.</h2>
    <p>A project invitation, a team invitation and a device pairing code grant different kinds of access. Choose the invitation you actually received.</p>
    <div className="join-work-options">
      <section><h3>Project or team invitation</h3><p>Accept an invitation from a verified desktop host. Host certificate verification, invitation scope and permissions are required.</p>
        {registry ? <form onSubmit={e=>{e.preventDefault();if(selected){recordNavigationMetric('join_navigation','completed',performance.now()-startedAt.current);onOpenCollaboration(selected);}}}><label>Local project used for the secure connection
          <select required value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Choose your local project</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name} · {p.id.slice(0,8)}</option>)}</select></label>
          {error&&<p role="alert" className="project-error">{error}</p>}
          <p className="fine">The existing certificate-authenticated invitation inbox opens in Collaborate. Acceptance does not automatically import another host's files or grant unrelated project access.</p>
          <button className="button" disabled={!selected}>Open secure invitations</button>
        </form>:<p className="fine">Project/team invitation acceptance requires the Windows app and an existing local project identity.</p>}
      </section>
      <section><h3>Nearby device invitation</h3><p>Join via ChirpPair, QR or manual code. The host must approve enrollment. Pairing alone never creates project or team membership.</p>
        <button type="button" className="button secondary" onClick={onConnect}>Open Connect Device</button>
        {!window.echoDesktop&&<p><a href="/join" className="text-link">Open secure browser join ↗</a></p>}
      </section>
    </div>
  </section>;
}
