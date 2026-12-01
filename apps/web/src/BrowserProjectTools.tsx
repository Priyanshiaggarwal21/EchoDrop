import React, { useEffect, useState } from 'react';
import { browserWorkspace as store } from './browser-workspace.mjs';
import { BrowserIntentGuard } from './BrowserIntentGuard';
import { BrowserEnvironment } from './BrowserEnvironment';
import { BrowserContracts } from './BrowserContracts';
import { BrowserLivePreview } from './BrowserLivePreview';
import { BrowserTestingLab } from './BrowserTestingLab';
import { SyncChanges } from './SyncChanges';
import type { Project } from '../../../packages/core/projects.mjs';
import type { Context } from '../../../packages/core/collaboration.mjs';

const message = (error: unknown) => error instanceof Error ? error.message : 'Browser storage unavailable.';
const field = (data: FormData, key: string) => String(data.get(key) ?? '');

export function WorkspaceProject({ project, refresh }: { project: Project; refresh: () => void }) {
  const [contexts, setContexts] = useState<Context[]>([]);
  const [selected, select] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const context = contexts.find(item => item.id === selected);
  useEffect(() => {
    let active = true;
    if (!project.archivedAt) store.contexts(project.id).then(rows => { if (active) setContexts(rows); },
      reason => { if (active) setError(message(reason)); });
    return () => { active = false; };
  }, [project]);
  async function save(action: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await action(); refresh(); } catch (reason) { setError(message(reason)); }
    finally { setBusy(false); }
  }
  return <section className="project-create"><h2>{project.name}</h2>
    {error && <p role="alert">{error} <button onClick={refresh}>Reload</button></p>}
    <SyncChanges projectId={project.id} refresh={refresh}/>
    {!project.archivedAt && <BrowserIntentGuard key={'intents'+project.id+selected} projectId={project.id} contextId={selected||undefined} scopeName={context?.name??project.name}/>}
    {!project.archivedAt && <BrowserEnvironment key={'environment'+project.id+selected} projectId={project.id} contextId={selected||undefined} scopeName={context?.name??project.name}/>}
    {!project.archivedAt && <BrowserContracts key={'contracts'+project.id+selected} projectId={project.id} contextId={selected||undefined} scopeName={context?.name??project.name}/>}
    {!project.archivedAt && <BrowserLivePreview key={project.id+selected} projectId={project.id} contextId={selected||undefined}/>}
    {!project.archivedAt && <BrowserTestingLab projectId={project.id} contexts={contexts}/>}
    <fieldset disabled={busy}>
      {!project.archivedAt && <form key={project.updatedAt} onSubmit={event => {
        event.preventDefault(); const data = new FormData(event.currentTarget);
        void save(() => store.update(project.id, { name: field(data,'name'), description: field(data,'description') }, project.updatedAt));
      }}>
        <label>Project name<input required name="name" maxLength={120} defaultValue={project.name}/></label>
        <label>Description<textarea name="description" maxLength={2000} defaultValue={project.description}/></label>
        <button className="button">Save project</button>
      </form>}
      <button className="button secondary" onClick={() => void save(() => store.lifecycle(project.id, project.archivedAt ? 'restore' : 'archive', project.updatedAt))}>{project.archivedAt ? 'Restore project' : 'Archive project'}</button>
      {!project.archivedAt && <section><h3>Contexts</h3>
        <label>Context<select value={selected} onChange={e => select(e.target.value)}><option value="">New context</option>{contexts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <form key={context?.updatedAt + selected} onSubmit={event => {
          event.preventDefault(); const data = new FormData(event.currentTarget);
          void save(async () => {
            const saved = await store.saveContext(project.id, field(data,'name'), field(data,'purpose'), context?.id, context?.updatedAt);
            setContexts(rows => [...rows.filter(row => row.id !== saved.id), saved]); select(saved.id);
          });
        }}>
          <label>Context name<input required name="name" maxLength={120} defaultValue={context?.name}/></label>
          <label>Purpose<textarea name="purpose" maxLength={1000} defaultValue={context?.purpose}/></label>
          <button className="button">{context ? 'Save context' : 'Create context'}</button>
        </form></section>}
    </fieldset></section>;
}
