import React, { useEffect, useRef, useState } from 'react';
import type { Project } from '../../../packages/core/projects.mjs';
import { rankedProjects, readRecentProjects } from './project-navigation.mjs';
import { recordNavigationMetric } from './navigation-benchmark.mjs';

/** Native-project-registry-only switcher. No remote project discovery or access expansion. */
export function ProjectSwitcher({ currentProjectId, onSwitch, onCreate }: {
  currentProjectId?: string | undefined;
  onSwitch: (projectId: string) => Promise<boolean>;
  onCreate: () => void;
}) {
  const bridge = window.echoDesktop?.registry;
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Project[]>([]);
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const openedAt = useRef(0);
  const name = items.find(p => p.id === currentProjectId)?.name ?? (currentProjectId ? 'Current project' : 'Choose project');
  useEffect(() => {
    if (!bridge) return;
    let active = true;
    void bridge.list().then(snapshot => {
      if (active) setItems(snapshot.projects.filter(item => !item.archivedAt));
    }).catch(() => { /* The switcher will show an actionable error when opened. */ });
    return () => { active = false; };
  }, [bridge, currentProjectId]);
  useEffect(() => {
    if (!open || !bridge) return;
    let active = true;
    setLoading(true); setError(''); setQuery('');
    try { setRecent(readRecentProjects(localStorage.getItem('echodrop-project-recents-v1'))); } catch { setRecent([]); }
    void bridge.list().then(snapshot => { if (active) setItems(snapshot.projects.filter(item => !item.archivedAt)); }).catch(() => {
      if (active) setError('Project list unavailable. Try again.');
    }).finally(() => { if (active) setLoading(false); });
    requestAnimationFrame(() => search.current?.focus());
    return () => { active = false; };
  }, [open, bridge]);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) { if (!root.current?.contains(event.target as Node)) setOpen(false); }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  async function choose(id: string) {
    setLoading(true); setError('');
    try { if (await onSwitch(id)) { recordNavigationMetric('project_switch','completed',performance.now()-openedAt.current); setOpen(false); trigger.current?.focus(); } }
    catch { setError('Could not open this project. Access may have changed.'); }
    finally { setLoading(false); }
  }
  if (!bridge) return null;
  const results = rankedProjects(items, recent, query);
  const recentResults = query ? [] : recent.slice(0, 5).map(id => results.find(item => item.id === id)).filter((item): item is Project => Boolean(item));
  const otherResults = (query ? results : results.filter(item => !recentResults.some(recentItem => recentItem.id === item.id))).slice(0, query ? 15 : 8);
  const renderProject = (item: Project) => <button key={item.id} type="button" className="project-switch-option" disabled={loading} aria-current={item.id === currentProjectId ? 'true' : undefined} onClick={() => void choose(item.id)}>
    <span className="project-switch-initial" aria-hidden="true">{item.name.slice(0,1).toLocaleUpperCase()}</span>
    <span className="project-switch-option-text"><strong title={item.name}>{item.name}</strong><small>{item.type} · {item.id.slice(0,8)}</small></span>
    {item.id === currentProjectId && <span className="project-switch-selected">Current ✓</span>}
  </button>;
  return <div className="project-switcher" ref={root}>
    <button ref={trigger} type="button" className="project-switch-trigger" aria-label={`Switch project. ${name}`} aria-haspopup="dialog" aria-expanded={open} aria-controls="project-switch-popover" onClick={() => setOpen(value => { if (!value) openedAt.current = performance.now(); return !value; })}><span className="project-switch-hint">PROJECT</span><span className="project-switch-name" title={name}>{name}</span><span aria-hidden="true">⌄</span></button>
    {open && <div id="project-switch-popover" className="project-switch-popover" role="dialog" aria-label="Switch project" onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const entries=Array.from(root.current?.querySelectorAll<HTMLButtonElement>('.project-switch-option:not([disabled])')??[]);
        if (!entries.length) return;
        event.preventDefault();
        const position=entries.indexOf(document.activeElement as HTMLButtonElement);
        const step=event.key==='ArrowDown'?1:-1;
        entries[position<0?(step>0?0:entries.length-1):(position+step+entries.length)%entries.length]?.focus();
      }
      else if (event.key === 'Enter' && event.target === search.current && results[0]) { event.preventDefault(); void choose(results[0].id); }
    }}>
      <label htmlFor="project-switch-search">Find a project</label>
      <input ref={search} id="project-switch-search" type="search" placeholder="Name, type or ID…" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)}/>
      {error && <p role="alert" className="project-switch-error">{error}</p>}
      {loading ? <p role="status" className="project-switch-empty">Checking your projects…</p> : <div className="project-switch-options">
        {recentResults.length > 0 && <><p className="project-switch-group-label">Recently used</p>{recentResults.map(renderProject)}</>}
        {otherResults.length > 0 && <><p className="project-switch-group-label">{query ? 'Matching projects' : 'Other projects'}</p>{otherResults.map(renderProject)}</>}
        {!results.length && <p className="project-switch-empty">No accessible projects found.</p>}
      </div>}
      <div className="project-switch-footer"><button type="button" onClick={() => { setOpen(false); onCreate(); }}>+ New project</button><span>{query ? `${results.length} match${results.length===1?'':'es'}` : 'Search for more projects'}</span></div>
    </div>}
  </div>;
}
