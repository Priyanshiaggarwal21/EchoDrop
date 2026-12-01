import React, { useEffect, useRef, useState } from 'react';
import type { Area } from './navigation.mjs';
import type { Project } from '../../../packages/core/projects.mjs';
import { searchCommands, type Command } from './command-search.mjs';
import type { ProjectSection } from './navigation.mjs';
import { recordNavigationMetric } from './navigation-benchmark.mjs';

/** A navigation accelerator, never the sole route to an essential action. */
export function CommandPalette({ open, onClose, onGo, activeProjectId }: {
  open: boolean;
  onClose: () => void;
  onGo: (screen: Area, projectId?: string, projectSection?: ProjectSection) => void;
  activeProjectId?: string | undefined;
}) {
  const [query, setQuery] = useState('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const openedAt = useRef(0);
  const previousActiveElement = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) {
      if (previousActiveElement.current) {
        previousActiveElement.current.focus();
        previousActiveElement.current = null;
      }
      setQuery('');
      return;
    }
    previousActiveElement.current = document.activeElement as HTMLElement | null;
    openedAt.current = performance.now();
    input.current?.focus();
    const registry = window.echoDesktop?.registry;
    if (!registry) return;
    let cancelled = false;
    void registry.list().then(snapshot => { if (!cancelled) { setProjects(snapshot.projects.filter(item => !item.archivedAt)); setError(''); } }).catch(() => {
      if (!cancelled) setError('Projects could not be loaded. Navigation shortcuts still work.');
    });
    return () => { cancelled = true; };
  }, [open]);
  if (!open) return null;
  const entries: Command[] = searchCommands(query, projects.map(item => ({ id: item.id, name: item.name })), activeProjectId);
  function activate(command: Command) { recordNavigationMetric('command_search','completed',performance.now()-openedAt.current); onClose(); onGo(command.area as Area, command.projectId, command.projectSection as ProjectSection | undefined); }
  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
    if (event.key === 'Enter' && document.activeElement === input.current && entries[0]) { event.preventDefault(); activate(entries[0]); return; }
    if (event.key === 'ArrowDown' && document.activeElement === input.current) { event.preventDefault(); layer.current?.querySelector<HTMLButtonElement>('.command-item')?.focus(); return; }
    if (event.key !== 'Tab') return;
    const focusable = [...(layer.current?.querySelectorAll<HTMLElement>('input:not([disabled]),button:not([disabled])') ?? [])];
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
  return <div className="command-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="command-dialog" ref={layer} role="dialog" aria-modal="true" aria-labelledby="command-title" onKeyDown={onKeyDown}>
      <div className="command-heading"><h2 id="command-title">Go anywhere</h2><button className="command-close" onClick={onClose} aria-label="Close search">Close <kbd>Esc</kbd></button></div>
      <label className="command-search-label" htmlFor="command-search">Search projects and actions</label>
      <input id="command-search" ref={input} autoComplete="off" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a project, share, receive, connect…"/>
      {error && <p className="fine" role="status">{error}</p>}
      <div className="command-results" aria-live="polite">
        {entries.length ? entries.map(item => <button className="command-item" key={item.id} onClick={() => activate(item)}><span>{item.title}</span><small>{item.group}</small></button>) : <p className="command-empty">Nothing found. Try another project or action.</p>}
      </div>
      <p className="command-hint">Ctrl / ⌘ + K to search · Esc to close</p>
    </div>
  </div>;
}
