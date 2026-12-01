import React, { lazy, Suspense, useEffect, useState } from 'react';
import { browserWorkspace as store } from './browser-workspace.mjs';
import { BrowserPairing } from './BrowserPairing';
import { BrowserProtection } from './BrowserProtection';
import type { Project } from '../../../packages/core/projects.mjs';

const CreateProject = lazy(() => import('./ProjectHub').then(module => ({ default: module.CreateProject })));
const WorkspaceProject = lazy(() => import('./BrowserProjectTools').then(module => ({ default: module.WorkspaceProject })));
const message = (error: unknown) => error instanceof Error ? error.message : 'Browser storage unavailable.';

export function BrowserWorkspace() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [revision, reload] = useState(0);
  const [error, setError] = useState('');
  const [route, setRoute] = useState(() => location.hash.slice(1));
  useEffect(() => {
    const navigate = () => setRoute(location.hash.slice(1));
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => {
    let active = true;
    store.list().then(result => { if (active) { setProjects(result.projects); setError(''); } },
      reason => { if (active) { setProjects(null); setError(message(reason)); } });
    return () => { active = false; };
  }, [revision]);
  useEffect(()=>{
    const updated=()=>{ if(!route)reload(n=>n+1); };
    window.addEventListener('echodrop-sync-change',updated);
    return ()=>window.removeEventListener('echodrop-sync-change',updated);
  },[route]);
  const project = projects?.find(row => row.id === route);
  const refresh = () => reload(value => value + 1);
  return <main className="workspace-main"><section className="project-library">
    <h1>Browser workspace</h1>
    <BrowserProtection refresh={refresh} empty={projects?.length === 0} available={projects !== null}/>
    {error ? <p role="alert">{error} <button onClick={refresh}>Retry</button></p> : !projects ? <p>Opening workspace…</p> : <>
      <BrowserPairing key={route} projectId={project && !project.archivedAt ? project.id : undefined}/>
      <nav aria-label="Projects"><a href="#">All projects</a> · <a href="#create">Create project</a></nav>
      {route === 'create' ? <Suspense fallback={<p>Opening project creation…</p>}><CreateProject localBrowser bridge={store} back={() => {location.hash='';}} onCreated={p => {setProjects(rows => [...(rows ?? []), p]); location.hash=p.id;}}/></Suspense> :
       project ? <Suspense fallback={<section><h2>{project.name}</h2><p>Opening project tools…</p></section>}><WorkspaceProject key={project.id} project={project} refresh={refresh}/></Suspense> :
       <section><h2>Projects</h2>{route && <p role="alert">This project is unavailable in this browser profile.</p>}
         {projects.length ? <ul>{projects.map(p => <li key={p.id}><a href={'#'+p.id}>{p.name}</a>{p.archivedAt && ' (archived)'}</li>)}</ul> : <p>No projects yet.</p>}
       </section>}
    </>}
  </section></main>;
}
