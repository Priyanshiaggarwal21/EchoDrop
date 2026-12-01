import React, {useEffect, useRef, useState} from 'react';
import type {NativeTeamDirectory} from '../../../packages/core/collaboration.mjs';
import {recordNavigationMetric} from './navigation-benchmark.mjs';
import type {Project} from '../../../packages/core/projects.mjs';

/** Native team-first administration. A team roster does not confer project access. */
export function TeamDirectory({createImmediately = false, onOpenProject}: {
  createImmediately?: boolean;
  onOpenProject: (projectId: string) => void;
}) {
  const bridge = window.echoDesktop?.collaboration;
  const registry = window.echoDesktop?.registry;
  const [teams,setTeams] = useState<NativeTeamDirectory['teams']>([]);
  const [projects,setProjects] = useState<Project[]>([]);
  const [name,setName] = useState('');
  const [search,setSearch] = useState('');
  const [selectedTeam,setSelectedTeam] = useState('');
  const [selectedProject,setSelectedProject] = useState('');
  const [creating,setCreating] = useState(createImmediately);
  const [busy,setBusy] = useState(false);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const createId = useRef<string | null>(null);
  const startedAt = useRef(0);
  const linkStartedAt = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  async function refresh() {
    if (!bridge || !registry) return;
    const [directory,known] = await Promise.all([bridge.teams(),registry.list()]);
    setTeams(directory.teams);
    setProjects(known.projects.filter(project=>!project.archivedAt));
  }
  useEffect(()=>{
    let live=true;
    if (!bridge || !registry) {setLoading(false);return;}
    void Promise.all([bridge.teams(),registry.list()]).then(([directory,known])=>{
      if(live){setTeams(directory.teams);setProjects(known.projects.filter(project=>!project.archivedAt));}
    }).catch(e=>{if(live)setError(e instanceof Error?e.message:'Unable to load teams.');}).finally(()=>{if(live)setLoading(false);});
    return ()=>{live=false;};
  },[bridge,registry]);
  useEffect(()=>{if(creating)input.current?.focus();},[creating]);
  async function create(event: React.FormEvent){
    event.preventDefault(); if(!bridge || busy)return;
    setBusy(true);setError('');setNotice('');
    try {
      createId.current ??= crypto.randomUUID();
      const oldIds=new Set(teams.map(t=>t.id));
      const directory=await bridge.createStandaloneTeam({displayName:name.trim(),requestId:createId.current});
      setTeams(directory.teams);setSelectedTeam(directory.teams.find(t=>!oldIds.has(t.id))?.id??'');
      if(startedAt.current)recordNavigationMetric('team_create','completed',performance.now()-startedAt.current);
      setName('');setCreating(false);createId.current=null;
      setNotice('Team created. You can now link it to an authorized project. Creating a team does not share project access.');
    }catch(e){setError(e instanceof Error?e.message:'Unable to create the team.');}
    finally{setBusy(false);}
  }
  async function link(event: React.FormEvent) {
    event.preventDefault();if(!bridge||!selectedTeam||!selectedProject||busy)return;
    setBusy(true);setError('');setNotice('');
    try{
      await bridge.execute(selectedProject,{action:'associate-team',teamId:selectedTeam});
      await refresh();setSelectedProject('');
      if(linkStartedAt.current)recordNavigationMetric('team_link','completed',performance.now()-linkStartedAt.current);
      setNotice('Team linked to the project. People still need explicit project membership to access its content.');
    }catch(e){setError(e instanceof Error?e.message:'You cannot link this team to that project.');}
    finally{setBusy(false);}
  }
  const matches=teams.filter(t=>`${t.displayName} ${t.id}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  if(!bridge||!registry)return <section className="project-empty"><h2>Teams live on the host desktop</h2><p>Open the Windows app to create and manage local teams. Connecting a device does not create team membership.</p></section>;
  return <section className="team-directory" aria-busy={busy||loading} aria-label="Team directory">
    <div className="team-directory-intro"><p className="eyebrow">PEOPLE, WITHOUT EXTRA SETUP</p><h2>Your teams</h2><p>Create a team before or after creating projects. Team rosters are reusable and private; project permissions are separate.</p>
      <button className="button" type="button" onClick={()=>{startedAt.current=performance.now();setCreating(v=>!v);}} aria-expanded={creating}>{creating?'Close form':'+ New team'}</button>
    </div>
    {error&&<p className="project-error" role="alert">{error}</p>}
    {notice&&<p role="status" className="fine">{notice}</p>}
    {creating&&<form className="team-create-form" onSubmit={e=>void create(e)}>
      <label>Team name<input ref={input} required maxLength={120} value={name} disabled={busy} onChange={e=>{setName(e.target.value);createId.current=null;}} placeholder="e.g. Core Developers"/></label>
      <p className="fine">Members and projects can be added later. A new team begins invite-only, with you as its local owner.</p>
      <button className="button" disabled={busy||!name.trim()}>{busy?'Creating…':'Create team'}</button>
    </form>}
    {loading?<p role="status">Opening team directory…</p>:<>
      {teams.length>4&&<label className="team-directory-search">Search teams<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Team name…"/></label>}
      {!teams.length?<div className="project-empty"><h3>No teams yet</h3><p>A personal project works without a team. Create a reusable team whenever collaboration begins.</p></div>:
        <ul className="team-directory-list">{matches.map(team=><li key={team.id}>
          <div><strong>{team.displayName}</strong><p className="fine">{team.role} · {team.projects.length} linked project{team.projects.length===1?'':'s'}</p>
            {team.projects.length>0?<div className="team-directory-links">{team.projects.map(project=><button key={project.id} type="button" className="text-link" onClick={()=>onOpenProject(project.id)}>{project.name}{project.archived?' (archived)':''} ↗</button>)}</div>:<p className="fine">Not linked to a project yet.</p>}
          </div>
          {(team.role==='owner'||team.role==='admin')&&<button type="button" className="button secondary" onClick={()=>{linkStartedAt.current=performance.now();setSelectedTeam(team.id);setSelectedProject('');}}>Link to project</button>}
        </li>)}</ul>}
      {teams.length>0&&!matches.length&&<p>No teams match that search.</p>}
      {selectedTeam&&<form className="team-associate-form" onSubmit={e=>void link(e)}>
        <h3>Link {teams.find(t=>t.id===selectedTeam)?.displayName??'team'} to a project</h3>
        <p className="fine">Only project managers with ownership or admin rights over this team can associate it. Linking does not grant team members project permissions.</p>
        <label>Choose project<select required value={selectedProject} onChange={e=>setSelectedProject(e.target.value)} disabled={busy}>
          <option value="">Select a project</option>{projects.filter(project=>!teams.find(t=>t.id===selectedTeam)?.projects.some(t=>t.id===project.id)).map(project=><option key={project.id} value={project.id}>{project.name} · {project.id.slice(0,8)}</option>)}
        </select></label><div className="team-form-actions"><button type="button" className="button secondary" onClick={()=>setSelectedTeam('')}>Cancel</button><button className="button" disabled={busy||!selectedProject}>Link team</button></div>
      </form>}
    </>}
  </section>;
}
