import React, { useEffect, useState } from 'react';
import { PROJECT_TYPES, PROJECT_STATUSES, validateProjectInput, type Project, type ProjectType, type ProjectInput, type ProjectPatch, type ProjectRegistryBridge, type RegistrySnapshot, type FolderSelection } from '../../../packages/core/projects.mjs';
import type { Area, ProjectSection } from './navigation.mjs';
import {PROJECT_GROUPS, projectGroup} from './project-tools.mjs';
import { restoredProjectRoute } from './navigation.mjs';
import { CollaborationPanel } from './CollaborationPanel';
import { ProjectTransfers } from './ProjectTransfers';
import type { ActivityRecord } from './OmniDrop';
import { bytes } from './transfer-api';
import { recordNavigationMetric } from './navigation-benchmark.mjs';

type Go = (area: Area, mode?: 'files' | 'project', projectId?: string, replace?: boolean, projectSection?: ProjectSection, contextId?: string) => void;
const typeDescriptions = ['A space for your own work.', 'Coursework, research and submissions.', 'A shared purpose, a focused workspace.', 'Keep an idea ready for its next chapter.', 'Shape a product or a client engagement.', 'Make room for a focused sprint.', 'Define a space on your own terms.'];
const date = (value: string) => new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please try again.';
const folderName = (value: string) => value.split(/[\\/]/).filter(Boolean).pop() || value;
const projectIdentity = (project: Project) => `${project.name} · ${project.type} · ${project.id.slice(0, 8)}`;

export function CreateProject({ bridge, onCreated, back, localBrowser = false }: { localBrowser?: boolean; bridge: ProjectRegistryBridge; onCreated: (project: Project) => void; back: () => void }) {
  const [type, setType] = useState<ProjectType>('Personal Project');
  const [origin, setOrigin] = useState<'new' | 'import'>('new');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [folder, setFolder] = useState<FolderSelection | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [beganAt] = useState(() => performance.now());
  useEffect(() => {
    const protect = (event: Event) => {
      if ((name.trim() || description.trim() || folder) && !window.confirm('Discard your unfinished project details and switch?')) event.preventDefault();
    };
    window.addEventListener('echodrop-before-context-change', protect);
    return () => window.removeEventListener('echodrop-before-context-change', protect);
  }, [name, description, folder]);
  async function chooseFolder() {
    setBusy(true); setError('');
    try { const selected = await bridge.selectFolder(); if (selected) setFolder(selected); }
    catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (busy) return;
    setError('');
    try {
      const input: ProjectInput = validateProjectInput({ name, description, type, origin });
      if (origin === 'import' && !folder) throw new Error('Choose the existing project folder before continuing.');
      setBusy(true);
      const created = await bridge.create(input, folder?.token);
      recordNavigationMetric('project_create', 'completed', performance.now() - beganAt);
      onCreated(created);
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  return <form className="project-create project-create-compact" onSubmit={submit} aria-label="Create project" aria-busy={busy}>
    <div className="project-intro"><p className="eyebrow">NEW PROJECT</p><h2>Start with an idea.</h2><p>{localBrowser ? 'Your project is saved in this browser profile.' : 'Only a name is required to begin. The project type helps organize your work; teams, devices and advanced details can wait.'}</p></div>
    {error && <p role="alert" className="project-error">{error}</p>}
    <div className="project-create-main">
      <label className="project-create-label">Project name <span aria-hidden="true">*</span><input autoFocus required maxLength={120} disabled={busy} value={name} onChange={event => setName(event.target.value)} placeholder="What are you working on?" /></label>
      <label className="project-create-label">Project type<select disabled={busy} value={type} onChange={event=>setType(event.target.value as ProjectType)}>{PROJECT_TYPES.map((value,index)=><option value={value} key={value}>{value}</option>)}</select><span className="fine">{typeDescriptions[PROJECT_TYPES.indexOf(type)]}</span></label>
      <details className="project-create-more" open={advanced} onToggle={event => setAdvanced(event.currentTarget.open)}><summary>More options <span className="fine">Optional</span></summary>
        <label>Short description<textarea disabled={busy} rows={3} maxLength={2000} value={description} onChange={event=>setDescription(event.target.value)} placeholder="A little context for future you…"/></label>
        {!localBrowser && <><fieldset disabled={busy}><legend>Starting point</legend><div className="project-origin"><label><input type="radio" name="origin" checked={origin==='new'} onChange={()=>setOrigin('new')}/>Create new</label><label><input type="radio" name="origin" checked={origin==='import'} onChange={()=>setOrigin('import')}/>Register an existing folder</label></div></fieldset>
        <div className="project-folder"><div><strong>{origin==='import'?'Folder required for import':'Local folder (optional)'}</strong><p>{folder?.label??'No folder selected'}</p></div><button disabled={busy} type="button" className="button secondary" onClick={()=>void chooseFolder()}>{folder?'Change folder':'Choose folder'}</button>{folder&&origin==='new'&&<button type="button" className="text-link" onClick={()=>setFolder(null)}>Remove</button>}</div>
        <p className="fine">A folder is registered locally; it is not copied, executed or shared automatically.</p></>}
      </details>
    </div>
    <div className="project-form-actions"><button type="button" className="text-link" disabled={busy} onClick={back}>Cancel</button><button className="button" disabled={busy||!name.trim()} type="submit">{busy?'Creating…':'Create & open project →'}</button></div>
  </form>;
}

function ProjectDetails({ project, projects, bridge, readOnly, onUpdate, go, section, contextId, onMetadataRestored }: { project: Project; projects: Project[]; bridge: ProjectRegistryBridge; readOnly: boolean; onUpdate: (project: Project) => void; go: Go; section: ProjectSection; contextId: string | undefined; onMetadataRestored: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [showFullPath, setShowFullPath] = useState(false);
  const [projectTeams, setProjectTeams] = useState<{ id: string; displayName: string }[]>([]);
  const [focusedTeamId, setFocusedTeamId] = useState('');
  useEffect(() => {
    const bridge = window.echoDesktop?.collaboration;
    if (!bridge) { setProjectTeams([]); return; }
    let live = true;
    void bridge.snapshot(project.id).then(snapshot => {
      if (live) setProjectTeams(snapshot.teams.filter(team => team.status === 'active').map(team => ({ id: team.id, displayName: team.displayName })));
    }).catch(() => { if (live) setProjectTeams([]); });
    return () => { live = false; };
  }, [project.id, section]);
  useEffect(() => { setName(project.name); setDescription(project.description); }, [project.name, project.description]);
  useEffect(() => {
    const guard = (event: Event) => {
      if ((name !== project.name || description !== project.description) && !window.confirm('Discard unsaved project edits and switch?')) event.preventDefault();
    };
    window.addEventListener('echodrop-before-context-change', guard);
    return () => window.removeEventListener('echodrop-before-context-change', guard);
  }, [name, description, project.name, project.description]);
  async function update(patch: ProjectPatch) {
    setBusy(true); setError(''); setSaved('');
    try { onUpdate(await bridge.update(project.id, patch, project.updatedAt)); setSaved('Project saved.'); }
    catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  async function openFolder() {
    setBusy(true); setError('');
    try { await bridge.openFolder(project.id); } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  async function lifecycle(action: 'archive'|'restore') {
    setBusy(true);setError('');try{onUpdate(await bridge.lifecycle(project.id,action,project.updatedAt));setSaved(action==='archive'?'Archived; project services are blocked.':'Restored; current permissions apply.');}catch(error){setError(message(error));}finally{setBusy(false);}
  }
  if(project.archivedAt)return <section className="project-detail"><h2>{project.name}</h2><p>Archived {date(project.archivedAt)}. Files and history remain on this desktop; project transfers, invitations, tests and evidence access are blocked. Restoring re-enables still-valid memberships.</p>{error&&<p role="alert">{error}</p>}<button disabled={busy||readOnly} onClick={()=>void lifecycle('restore')}>Restore archived project</button><button onClick={()=>go('Home')}>Return to projects</button></section>;
  return <section className="project-detail" aria-label={project.name}>
    <div className="project-detail-toolbar"><span className="project-badge">{project.type}</span><div className="project-team-context">
      {projectTeams.length > 1 ? <label>Team view<select aria-label="View team roster" value={focusedTeamId} onChange={event => { setFocusedTeamId(event.target.value); go('Project','files',project.id,false,'teams'); }}><option value="">All accessible teams</option>{projectTeams.map(team => <option key={team.id} value={team.id}>{team.displayName}</option>)}</select></label> : <span className="fine">{projectTeams.length ? `Team: ${projectTeams[0]?.displayName}` : 'Working solo'}</span>}
      <button className="text-link" onClick={() => { setFocusedTeamId(''); go('Project','files',project.id,false,'teams'); }}>Manage teams</button>
    </div></div>
    <div className="project-intro"><p className="eyebrow">YOUR PROJECT WORKSPACE</p><h2>{project.name}</h2><p className="project-description">{project.description || 'A little room for something great. Add a description when you’re ready.'}</p></div>
    <nav className="project-sections" aria-label="Project areas">{PROJECT_GROUPS.map(item=><button key={item} aria-current={projectGroup(section)===item?'page':undefined} onClick={()=>go('Project','files',project.id,false,item,item==='overview'?undefined:contextId)}>{item.charAt(0).toUpperCase()+item.slice(1)}</button>)}</nav>
    {projectGroup(section)==='build'&&<button className="button secondary" onClick={()=>go('Workspace')}>Open static LivePreview</button>}
    <div hidden={section==='overview'}><ProjectTransfers visible={section!=='overview'} group={section==='tools'?'all':projectGroup(section)} onToolGroup={group=>go('Project','files',project.id,false,group,contextId)} onOpenGit={()=>go('Workspace',undefined,project.id)} key={project.id} onConnect={()=>go('Project','files',project.id,false,'teams')} projectId={project.id} initialContextId={contextId} onMetadataRestored={onMetadataRestored} onLocalContext={id=>go('Project','files',project.id,true,section==='teams'?'collaborate':section==='overview'?'delivery':section,id)}/></div>

    {section === 'overview' ? <>
    {error && <p className="project-error" role="alert">{error}</p>}<p role="status" className="fine">{saved}</p>
    <div className="project-facts"><label>Status <select disabled={busy || readOnly} value={project.status} onChange={event => void update({ status: event.target.value as Project['status'] })}>{PROJECT_STATUSES.map(status => <option key={status}>{status}</option>)}</select></label><button className="button secondary" disabled={busy || readOnly} aria-pressed={project.pinned} onClick={() => void update({ pinned: !project.pinned })}>{project.pinned ? 'Unpin project' : 'Pin project'}</button><span>Created {date(project.createdAt)}<br/>Updated {date(project.updatedAt)}</span></div>
    <div className="project-tool-list"><div><h3>Local folder</h3><p className="project-path">{project.localRoot ? showFullPath ? project.localRoot : folderName(project.localRoot) : 'This project is organized in EchoDrop without a local folder association.'}</p>{project.localRoot && <button className="text-link project-path-toggle" aria-expanded={showFullPath} onClick={() => setShowFullPath(value => !value)}>{showFullPath ? 'Hide full path' : 'Show full path'}</button>}</div>{project.localRoot && <button className="button secondary" disabled={busy} onClick={() => void openFolder()}>Open folder ↗</button>}</div>
    <div className="project-tool-list"><div><h3>Share a project snapshot</h3><p>Open the existing inspection and Secret-Safe review flow. Choose the folder to package; this record is never sent.</p></div><button className="text-link" onClick={() => go('Share', 'project')}>Inspect & share →</button></div>
    <div className="project-tool-list"><div><h3>Static LivePreview</h3><p>Open the existing preview workspace and select a supported static project. The preview uses this project’s registered folder and current permission.</p></div><button className="text-link" onClick={() => go('Workspace')}>Open preview tools →</button></div>
    <div className="project-tool-list"><div><h3>Project tools</h3><p>Secure sharing &amp; delivery history, Project Pulse, Works-on-My-Machine Rescue, compatibility, Living Project DNA, Guardian, Testing Lab, metadata recovery and device evidence.</p></div><button className="button" onClick={() => go('Project', 'files', project.id, false, 'tools')}>Open project tools</button></div>
    <details className="project-edit"><summary>Edit project details</summary><form className="project-fields" onSubmit={event => { event.preventDefault(); void update({ name, description }); }}><label>Name<input required maxLength={120} value={name} onChange={event => setName(event.target.value)} disabled={busy || readOnly}/></label><label>Description<textarea maxLength={2000} rows={3} value={description} onChange={event => setDescription(event.target.value)} disabled={busy || readOnly}/></label><button className="button" disabled={busy || readOnly}>Save details</button></form></details>
    <details className="collab-disclosure"><summary>Archive this project</summary><p>Archive blocks project services and pauses access without deleting files, memberships or history. Previously downloaded copies remain. Restore explicitly to resume still-valid access.</p><button disabled={busy||readOnly} onClick={()=>void lifecycle('archive')}>Confirm project archive</button></details>
    <p className="fine project-boundary">Project identity, teams and collaboration access records stay on this computer. Use Teams &amp; people or Collaboration to administer them. Authenticated remote invitations and project tools are available in their respective sections. Shared editing and automatic environment repair are not implemented. Testing Lab is available under Project tools.</p>
    </> : projectGroup(section)!=='collaborate' ? null : <><nav aria-label="Collaboration destinations"><button onClick={()=>go('Project','files',project.id,false,'teams')}>Teams &amp; people</button><button onClick={()=>go('Project','files',project.id,false,'collaboration',contextId)}>Collaboration contexts</button></nav><button className="button secondary" onClick={() => go('Project', 'files', project.id, false, 'tools', section === 'collaboration' ? contextId : undefined)}>Open tools for {contextId ? 'this context' : 'this project'}</button><CollaborationPanel projectId={project.id} section={section==='collaboration'?'collaboration':'teams'} contextId={contextId} focusTeamId={focusedTeamId} onContext={id => { setFocusedTeamId(''); go('Project', 'files', project.id, false, 'collaboration', id); }}/></>}
  </section>;
}

export function ProjectHub({ screen, projectId, projectSection, contextId, go, back, records, active, phase, sessions, pendingApprovals }: { screen: Area; projectId: string | undefined; projectSection: ProjectSection; contextId: string | undefined; go: Go; back: () => void; records: ActivityRecord[]; active: boolean; phase: string; sessions: number; pendingApprovals: number }) {
  const bridge = window.echoDesktop?.registry;
  const [registry, setRegistry] = useState<RegistrySnapshot>({ projects: [], readOnly: false, warning: '' });
  const [loading, setLoading] = useState(Boolean(bridge));
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<{ projectId: string; text: string } | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  async function load() {
    if (!bridge) return;
    setLoading(true); setError('');
    try { setRegistry(await bridge.list()); } catch (error) { setError(message(error)); } finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [bridge]);
  async function refreshMetadata() {
    if (!bridge) return;
    try { setRegistry(await bridge.list()); } catch (error) { setError(message(error)); throw error; }
  }
  const update = (project: Project) => setRegistry(current => ({ ...current, projects: current.projects.map(item => item.id === project.id ? project : item) }));
  const projects = [...registry.projects].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  const shown = projects.filter(project => (filter==='archived'?Boolean(project.archivedAt):!project.archivedAt) && (filter !== 'pinned' || project.pinned) && (typeFilter === 'all' || project.type === typeFilter) && `${project.name} ${project.description}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const project = projects.find(item => item.id === projectId);
  const remembered = (() => { try { return restoredProjectRoute(localStorage.getItem('echodrop-active-project-v1')); } catch { return null; } })();
  const resumeProject = projects.find(item => !item.archivedAt && item.id === remembered?.projectId) || projects.find(item => !item.archivedAt);
  useEffect(() => {
    if (screen !== 'Project' || !projectId || confirmation?.projectId !== projectId) setConfirmation(null);
  }, [screen, projectId, confirmation?.projectId]);
  const transferIssues = records.filter(item => ['Interrupted', 'Resumable', 'Failed'].includes(item.phase));
  const needsAttention = pendingApprovals + transferIssues.length;
  return <div className="project-hub">
    {screen === 'Project' && confirmation && confirmation.projectId === projectId && <p className="project-confirmation" role="status">{confirmation.text}</p>}
    {registry.warning && <p className="project-error" role="alert">{registry.warning}</p>}
    {error && <div className="project-error" role="alert"><p>Couldn’t load your projects: {error}</p><button className="button secondary" disabled={loading} onClick={() => void load()}>Try again</button></div>}
    {screen === 'Home' && <>
      <div className="home-first-view">
        <div className="home-resume">
          <p className="eyebrow">CONTINUE WORKING</p>
          {resumeProject ? <>
            <p className="home-resume-context">{resumeProject.type} · {resumeProject.status}</p>
            <h2>{resumeProject.name}</h2>
            <p>{resumeProject.description || 'Pick up where you left off. Your project context is ready.'}</p>
            <div className="home-resume-actions"><button className="button" onClick={() => go('Project', 'files', resumeProject.id)}>Continue project <span aria-hidden="true">↗</span></button>{bridge && <button className="text-link" disabled={loading || registry.readOnly} onClick={() => go('Create Project')}>New project</button>}</div>
          </> : <>
            <h2>Make room for your next idea.</h2>
            <p>{bridge ? 'Create a project, or bring an existing folder into your workspace.' : 'Use the nearby-device tools or open the desktop app to manage local projects.'}</p>
            {bridge && <button className="button" disabled={loading || Boolean(error) || registry.readOnly} onClick={() => go('Create Project')}>Create project <span aria-hidden="true">↗</span></button>}
          </>}
        </div>
        <div className="home-attention">
          <div className="home-attention-header"><h3>Needs attention</h3><span className={`home-attention-count${transferIssues.some(r => r.phase === 'Failed') ? ' has-danger' : needsAttention > 0 ? ' has-warning' : ' clear'}`}>{needsAttention}</span></div>
          {needsAttention ? <details>
            <summary>{pendingApprovals ? `${pendingApprovals} device approval ${pendingApprovals === 1 ? 'request' : 'requests'}` : `${transferIssues.length} transfer ${transferIssues.length === 1 ? 'issue' : 'issues'}`} <span>View details</span></summary>
            <div className="home-attention-items">
              {pendingApprovals > 0 && <button onClick={() => go('Connect')}><strong><span className="home-attention-item-dot warning" aria-hidden="true"></span>Review device approvals</strong><span>Verify the request ID before granting access.</span></button>}
              {transferIssues.slice(0, 3).map(item => <button key={item.id} onClick={() => go('Activity')}><strong><span className={`home-attention-item-dot ${item.phase === 'Failed' ? 'danger' : 'warning'}`} aria-hidden="true"></span>{item.phase}: {item.name}</strong><span>Check the transfer status and available recovery action.</span></button>)}
              {transferIssues.length > 3 && <button onClick={() => go('Activity')}>View all transfer issues</button>}
            </div>
          </details> : <p>Nothing urgent right now. Your work stays in focus.</p>}
        </div>
      </div>
      <section className="home-quick-section" aria-label="Quick actions">
        <div className="project-library-heading"><h3>Quick actions</h3></div>
        <nav className="project-quick-tools" aria-label="Quick tools">
          {[
            { tool: 'Connect' as Area, label: 'Connect device', role: 'collaboration', symbol: '⌁' },
            { tool: 'Share' as Area, label: 'Share files', role: 'transfer', symbol: '↑' },
            { tool: 'Receive' as Area, label: 'Receive files', role: 'receive', symbol: '↓' },
            { tool: 'Workspace' as Area, label: 'LivePreview', role: 'testing', symbol: '◈' },
            { tool: 'Activity' as Area, label: 'Live activity', role: 'continuity', symbol: '◷' }
          ].map(action => (
            <button
              key={action.tool}
              className={`quick-action-btn quick-action-${action.role}`}
              onClick={() => go(action.tool)}
            >
              <span className="quick-action-symbol" aria-hidden="true">{action.symbol}</span>
              <span className="quick-action-text">{action.label}</span>
              <span className="quick-action-arrow" aria-hidden="true">↗</span>
            </button>
          ))}
        </nav>
      </section>
      {!bridge ? <section className="project-empty"><p className="eyebrow">CONNECTED TOOLS, LOCAL PROJECTS</p><h3>Your project library lives in the desktop app.</h3><p>This browser session can use the tools above. It does not store a project registry or receive the host’s project names and local folders. Create and manage projects in the EchoDrop desktop application.</p></section> : <section id="project-library" tabIndex={-1} className="project-library" aria-label="Project library" aria-busy={loading}>
        <div className="project-library-heading"><h3>Your library <span>{projects.length}</span></h3><button className="text-link" disabled={loading} onClick={() => void load()}>Refresh</button></div>
        {loading ? <p role="status">Opening your project library…</p> : !error && projects.length === 0 ? <div className="project-empty"><h3>A fresh page. A world of possibilities.</h3><p>Create your first project or register an existing folder. Nothing is shared until you explicitly choose a transfer workflow.</p><button className="text-link" disabled={registry.readOnly} onClick={() => go('Create Project')}>Start your first project →</button></div> : <>
          <div className="project-filters"><label><span className="fine">Search projects</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a name or description…"/></label><label><span className="fine">Show</span><select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All projects</option><option value="pinned">Pinned projects</option><option value="archived">Archived projects</option></select></label><label><span className="fine">Project type</span><select value={typeFilter} onChange={event => setTypeFilter(event.target.value)}><option value="all">All types</option>{PROJECT_TYPES.map(type => <option key={type}>{type}</option>)}</select></label></div>
          <ul className="project-rows">{shown.map(project => <li key={project.id}><button aria-label={`Open ${projectIdentity(project)}`} onClick={() => { setConfirmation(null); go('Project', 'files', project.id); }}><span className="project-initial" aria-hidden="true">{project.name.slice(0, 1).toLocaleUpperCase()}</span><span className="project-row-name"><strong>{project.name}</strong><small>{project.pinned ? 'Pinned · ' : ''}{project.type} · {project.origin === 'import' ? 'Imported' : 'Created here'} · ID {project.id.slice(0, 8)}</small></span><span className="project-badge">{project.archivedAt?'Archived':project.status}</span><time dateTime={project.updatedAt}>{date(project.updatedAt)}</time><span aria-hidden="true">→</span></button></li>)}</ul>
          {!shown.length && <p className="project-empty">No projects match these filters. <button className="text-link" onClick={() => { setQuery(''); setFilter('all'); setTypeFilter('all'); }}>Clear filters</button></p>}
        </>}
      </section>}
      {bridge&&<section className="home-start-section" aria-label="Start something"><div className="project-library-heading"><h3>Start something</h3></div>
        <div className="home-start-actions">
          <button onClick={()=>go('Create Project')}><strong>New project</strong><span>Begin with a name and type</span></button>
          <button onClick={()=>go('Create Team')}><strong>New team</strong><span>Create a roster, link projects later</span></button>
          <button onClick={()=>go('Join Work')}><strong>Join existing work</strong><span>Project, team or device invitation</span></button>
        </div></section>}      <section className="project-activity"><div className="project-library-heading"><h3>Live activity</h3><button className="text-link" onClick={() => go('Activity')}>View activity →</button></div>
        {active && <button className="activity-active-banner" onClick={() => go('Share')}><span className="activity-active-dot" aria-hidden="true"></span><span>{phase || 'Transfer in progress'} — view transfer →</span></button>}
        <p className="fine">{sessions ? `${sessions} approved session${sessions === 1 ? '' : 's'}. Approval does not indicate live presence.` : 'Connect a device when you’re ready to share.'}</p>
        {records.length ? records.slice(0, 3).map(record => {
          const phaseDotClass = ['Uploading','Verifying','Preparing'].includes(record.phase) ? 'transfer' : record.phase === 'Completed' ? 'success' : record.phase === 'Failed' ? 'danger' : ['Interrupted','Resumable'].includes(record.phase) ? 'warning' : 'transfer';
          return <div className="activity-record-row" key={record.id}><span className={`activity-phase-dot ${phaseDotClass}`} aria-hidden="true"></span><span className="activity-record-name">{record.name}</span><span className="activity-record-meta">{record.phase} · {bytes(record.size)}</span></div>;
        }) : <p className="fine">Transfer activity will appear here as you work.</p>}
      </section>
    </>}
    {screen === 'Create Project' && (bridge && !registry.readOnly && !error && !loading ? <CreateProject bridge={bridge} back={back} onCreated={project => { setRegistry(current => ({ ...current, projects: [...current.projects, project] })); setConfirmation({ projectId: project.id, text: `“${project.name}” was created and saved on this computer.` }); go('Project', 'files', project.id, true); }}/> : <p>{loading ? 'Loading project registry…' : 'Project creation requires a writable desktop registry.'}</p>)}
    {screen === 'Project' && (loading ? <p role="status">Opening project…</p> : project && bridge ? <ProjectDetails key={project.id} project={project} projects={projects} section={projectSection} contextId={contextId} bridge={bridge} readOnly={registry.readOnly} onUpdate={update} go={go} onMetadataRestored={refreshMetadata}/> : <div className="project-empty"><h3>This project isn’t available here.</h3><p>The project may belong to another desktop profile or its registry may need recovery.</p><button className="button secondary" onClick={() => go('Home')}>Return to Home</button></div>)}
  </div>;
}
