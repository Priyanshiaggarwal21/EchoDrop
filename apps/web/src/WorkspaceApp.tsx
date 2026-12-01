import React, { useCallback, useEffect, useRef, useState } from 'react';
import { OmniDrop, type ActivityRecord } from './OmniDrop';
import { Devices } from './Devices';
import {GitChanges} from './GitChanges';
import {DevShare} from './DevShare';
import { LivePreview } from './LivePreview';
import { WelcomePage } from './WelcomePage';
import { ProjectHub } from './ProjectHub';
import { CommandPalette } from './CommandPalette';
import { ProjectSwitcher } from './ProjectSwitcher';
import { TeamDirectory } from './TeamDirectory';
import { JoinWork } from './JoinWork';
import { rememberRecentProject, rememberProjectSection, sectionForProject } from './project-navigation.mjs';
import { metricCsv, sanitizeNavigationMetrics } from './navigation-benchmark.mjs';
import { resolveInitialNavigation } from './ui-entry.mjs';
import { readNavigation, planNavigation, persistedProjectRoute, restoredProjectRoute, type Area, type Navigation, type ProjectSection } from './navigation.mjs';
import { browserTransport, bytes } from './transfer-api';
import { pairingAPI, type HostState } from './pairing-api';
import './fonts.local.css';
import './styles.css';
import './workspace.css';
import './projects.css';
import './design-system.css';
import './team-directory.css';

const mainAreas: Area[] = ['Home', 'Share', 'Receive', 'Connect', 'Activity'];

function currentNavigation(): Navigation { return readNavigation(window.history.state); }
function saved(key: string, fallback: string) { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } }
function save(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* Session preferences still apply. */ } }
export function WorkspaceApp({ lan = false }: { lan?: boolean }) {
  const desktop = window.echoDesktop;
  const [navigation, setNavigation] = useState<Navigation>(() => {
    // A new release shows its refreshed Welcome once, even for returning users.
    // The user can revisit it anytime; this never changes authentication or project permissions.
    return resolveInitialNavigation(currentNavigation(), saved('echodrop-welcome-seen-v5', 'no') === 'yes');
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [libraryRequested, setLibraryRequested] = useState(false);
  const welcome = navigation.screen === 'Welcome';
  const area: Area = welcome ? 'Home' : navigation.screen as Area;
  const mode = navigation.mode;
  const [theme, setTheme] = useState(() => saved('echodrop-theme', 'system'));
  const [motion, setMotion] = useState(() => saved('echodrop-motion', 'system'));
  const [muted, setMuted] = useState(() => saved('echodrop-muted', 'yes') === 'yes');
  const [measureNavigation, setMeasureNavigation] = useState(() => saved('echodrop-local-ux-measurement-v1', 'no') === 'yes');
  const [ready, setReady] = useState(lan);
  const [busy, setBusy] = useState(Boolean(desktop));
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [state, setState] = useState<HostState | null>(null);
  const [online, setOnline] = useState(false);
  const [active, setActive] = useState(false);
  const [records, setRecords] = useState<ActivityRecord[]>([]);
  const [phase, setPhase] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const navigationRef = useRef(navigation);
  navigationRef.current = navigation;
  const summary = useCallback((items: ActivityRecord[], value: string) => { setRecords(items); setPhase(value); }, []);
  const previewProjectId=navigation.projectId??navigation.activeProjectId;
  useEffect(()=>{if(desktop)void desktop.preview('bind',undefined,previewProjectId).catch(e=>setError(e.message));},[previewProjectId]);
  const api = desktop?.transfer || browserTransport;
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { document.documentElement.dataset.theme = theme === 'system' ? media.matches ? 'dark' : 'light' : theme; };
    apply(); media.addEventListener('change', apply); save('echodrop-theme', theme);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => { document.documentElement.dataset.motion = motion; save('echodrop-motion', motion); }, [motion]);
  useEffect(() => { save('echodrop-muted', muted ? 'yes' : 'no'); }, [muted]);
  async function start() {
    if (!desktop) return;
    setBusy(true); setError('');
    try { setReady((await desktop.start()).ready); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  useEffect(() => { if (desktop) void desktop.restore().then(async r => { setReady(r.ready || (await desktop.start()).ready); }).catch(e => setError(e.message)).finally(() => setBusy(false)); }, []);
  async function refresh() {
    if (!ready) return;
    try {
      if (desktop) setState((await desktop.state()).state);
      else { const reply = await api({ path: '/host/state' }); setState(reply.status === 200 ? JSON.parse(reply.text) : null); }
      setOnline(true); setError('');
    } catch (e) { setOnline(false); setError((e as Error).message); }
  }
  useEffect(() => { void refresh(); const timer = setInterval(refresh, 5000); return () => clearInterval(timer); }, [ready]);
  function show(next: Navigation) {
    navigationRef.current = next;
    setNavigation(next);
    try {
      const route = persistedProjectRoute(next);
      if (route && route.projectId) {
        localStorage.setItem('echodrop-active-project-v1', JSON.stringify(route));
        localStorage.setItem('echodrop-project-recents-v1', rememberRecentProject(localStorage.getItem('echodrop-project-recents-v1'), route.projectId));
        if (next.screen === 'Project') localStorage.setItem('echodrop-project-sections-v1', rememberProjectSection(localStorage.getItem('echodrop-project-sections-v1'), route.projectId, route.projectSection ?? 'overview'));
      }
    } catch { /* Navigation never depends on optional preferences. */ }
    requestAnimationFrame(() => {
      const target = next.screen === 'Welcome' ? document.getElementById('welcome-main') : heading.current;
      target?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  }
  function back() {
    if (!canLeaveCurrentDraft()) return;
    // Never ask Electron to navigate beyond this document's Welcome entry.
    if (currentNavigation().depth > 0) window.history.back();
  }
  useEffect(() => {
    const fresh=!window.history.state?.echoNavigation;
    window.history.replaceState({ ...window.history.state, echoNavigation: navigation }, '');
    if(fresh && navigation.screen !== 'Welcome' && saved('echodrop-welcome-seen-v5','no') === 'yes'){try{const prior=restoredProjectRoute(localStorage.getItem('echodrop-active-project-v1'));if(prior){window.history.pushState({echoNavigation:prior},'');show(prior);}}catch{/* Invalid or unavailable persisted selection is ignored. */}}
    const restore = () => {
      const previous = navigationRef.current;
      const next = currentNavigation();
      if (previous.screen !== next.screen || previous.projectId !== next.projectId) {
        if (!window.dispatchEvent(new Event('echodrop-before-context-change',{cancelable:true}))) {
          window.history.pushState({...window.history.state,echoNavigation:previous},'');
          return;
        }
      }
      show(next);
    };
    window.addEventListener('popstate', restore);
    const unsubscribe = desktop?.onNavigation(direction => {
      if (direction === 'back') back();
      else window.history.forward();
    });
    return () => { window.removeEventListener('popstate', restore); unsubscribe?.(); };
  }, []);
  function go(next: Area, nextMode = mode, projectId?: string, replace = false, projectSection: ProjectSection = 'overview', contextId?: string) {
    if (area === 'Create Project' && next !== 'Create Project' && !replace && !canLeaveCurrentDraft()) return;
    if (area === 'Project' && next !== 'Project' && !canLeaveCurrentDraft()) return;
    const plan = planNavigation(currentNavigation(), next, nextMode, projectId, replace, projectSection, contextId);
    if (!plan) return;
    if ('delta' in plan) { window.history.go(plan.delta); return; }
    window.history[plan.replace ? 'replaceState' : 'pushState']({ ...window.history.state, echoNavigation: plan.route }, '');
    show(plan.route);
  }
  function canLeaveCurrentDraft() {
    return window.dispatchEvent(new Event('echodrop-before-context-change', { cancelable: true }));
  }
  async function switchProject(id: string, sectionOverride?: ProjectSection): Promise<boolean> {
    const registry = desktop?.registry;
    if (!registry) return false;
    // Local registry permissions and archived state must be checked again on selection.
    const snapshot = await registry.list();
    if (!snapshot.projects.some(item => item.id === id && !item.archivedAt)) {
      setError('This project is no longer available or accessible.');
      return false;
    }
    if (!canLeaveCurrentDraft()) return false;
    const section = sectionOverride ?? sectionForProject(saved('echodrop-project-sections-v1', '{}'), id);
    go('Project', 'files', id, false, section);
    setError('');
    return true;
  }
  function openLibrary() { setLibraryRequested(true); go('Home'); }
  useEffect(() => {
    if (!libraryRequested || area !== 'Home') return;
    const id = requestAnimationFrame(() => {
      const target = document.getElementById('project-library');
      target?.scrollIntoView({ behavior: 'auto', block: 'start' });
      target?.focus({ preventScroll: true });
      setLibraryRequested(false);
    });
    return () => cancelAnimationFrame(id);
  }, [libraryRequested, area]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !welcome) {
        event.preventDefault(); setSearchOpen(true);
      } else if (event.key === 'Escape') setSearchOpen(false);
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [welcome]);
  function connect() { go('Connect'); }
  function enter() { save('echodrop-welcome-seen-v5', 'yes'); save('echodrop-welcome-seen-v4', 'yes'); save('echodrop-welcome-seen-v3', 'yes'); save('echodrop-welcome-seen-v1', 'yes'); go('Home'); }
  function openWelcome() {
    if (!canLeaveCurrentDraft()) return;
    const entry: Navigation = { screen: 'Welcome', mode: 'files', depth: 0, previous: '' };
    window.history.pushState({ ...window.history.state, echoNavigation: entry }, '');
    show(entry);
  }
  async function invite() {
    try { if (desktop) await desktop.open('devices'); else window.open('/host/pairing', '_blank', 'noopener,noreferrer'); }
    catch (e) { setError((e as Error).message); }
  }
  const sessions = state?.devices.filter(d => d.expiresAt > Date.now()) || [];
  const attention = records.some(r => ['Interrupted', 'Resumable', 'Failed'].includes(r.phase));
  const current = records.find(r => ['Uploading', 'Verifying', 'Preparing'].includes(r.phase));
  const status = !ready ? busy ? 'Preparing local service' : 'Local service unavailable' : !online ? 'Checking connection' : state ? sessions.length ? `${sessions.length} approved session${sessions.length === 1 ? '' : 's'}` : 'No devices connected' : 'Browser workspace';
  const [sysDark, setSysDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  const effectiveDark = theme === 'dark' || (theme === 'system' && sysDark);
  function exportNavigationBenchmark() {
    try {
      const csv = metricCsv(localStorage.getItem('echodrop-local-ux-measurements-v1'));
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a'); link.href = url; link.download = 'echodrop-navigation-benchmark.csv'; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Local benchmark exported. No project identifiers or content were included.');
    } catch { setNotice('The local benchmark is unavailable in this session.'); }
  }
  function clearNavigationBenchmark() {
    if (!window.confirm('Clear the local navigation measurements on this device?')) return;
    try { localStorage.removeItem('echodrop-local-ux-measurements-v1'); setNotice('Local measurements cleared.'); }
    catch { setNotice('Unable to clear measurements in this session.'); }
  }
  function toggleTheme() { const next = effectiveDark ? 'light' : 'dark'; setTheme(next); setNotice('Appearance saved.'); }
  const themeToggle = (
    <button
      className="theme-toggle-btn"
      aria-label={effectiveDark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-pressed={effectiveDark}
      onClick={toggleTheme}
    >
      {effectiveDark ? '☀' : '☽'}
    </button>
  );
  const appearance = <select aria-label="Theme" value={theme} onChange={e => { setTheme(e.target.value); setNotice('Appearance saved.'); }}><option value="light">Light</option><option value="dark">Dark</option><option value="system">System</option></select>;
  return <>
    <a className="skip-link" href={welcome ? '#welcome-main' : '#main-content'} onClick={event => { event.preventDefault(); const target = document.getElementById(welcome ? 'welcome-main' : 'main-content'); target?.focus(); target?.scrollIntoView(); }}>Skip to content</a>
    <header hidden={welcome} className="topbar" aria-label="EchoDrop navigation">
      <button className="wordmark text-link" onClick={openWelcome} title="Open EchoDrop Welcome">EchoDrop</button>
      <ProjectSwitcher currentProjectId={navigation.projectId ?? navigation.activeProjectId} onSwitch={switchProject} onCreate={() => { if (canLeaveCurrentDraft()) go('Create Project'); }} />
      <details className="start-work-menu" onKeyDown={event=>{if(event.key==='Escape')event.currentTarget.open=false;}}>
        <summary aria-label="Start a project, team or join existing work">+ Start</summary>
        <nav aria-label="Start something">
          {([{label:'New project',area:'Create Project'},{label:'New team',area:'Create Team'},{label:'Join existing work',area:'Join Work'}] as const).map(item=><button key={item.area} type="button" onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');go(item.area);}}>{item.label}</button>)}
        </nav>
      </details>
      <nav className="primary-navigation" aria-label="Main navigation">
        {mainAreas.map(item => <button key={item} aria-current={area === item ? 'page' : undefined} onClick={() => go(item)}>{item}</button>)}
        <button onClick={openLibrary} aria-label="Browse your projects">Projects</button>
      </nav>
      <details className="workspace-menu compact-navigation"><summary>Menu</summary><nav aria-label="Mobile navigation">{(['Home', 'Share', 'Receive', 'Connect', 'Activity', 'Teams', 'Workspace', 'Settings', 'Join Work'] as Area[]).map(item => <button key={item} aria-current={area === item ? 'page' : undefined} onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); go(item); }}>{item}</button>)}<button onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); openLibrary(); }}>Projects</button><button onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); setSearchOpen(true); }}>Search</button></nav></details>
      <div className="header-end">
        <button className="command-trigger" onClick={() => setSearchOpen(true)} aria-label="Search projects and actions" aria-haspopup="dialog" aria-expanded={searchOpen}><span>Search</span><kbd>Ctrl K</kbd></button>
        <button className="connection-chip" onClick={connect} aria-label={`Manage devices: ${status}`}>{status}</button>
        <button className="transfer-chip" onClick={() => go(active ? 'Share' : 'Activity')}>{active ? current ? `${bytes(current.retained)} / ${bytes(current.size)}` : phase || 'Preparing' : attention ? 'Transfer needs attention' : 'Transfers'}</button>
        {themeToggle}
        <button className="settings-trigger" aria-label="Settings" onClick={() => go('Settings')}>Settings</button>
      </div>
    </header>
    <CommandPalette open={searchOpen && !welcome} activeProjectId={navigation.projectId ?? navigation.activeProjectId} onClose={() => setSearchOpen(false)} onGo={(screen,id,section) => { if (screen === 'Project' && id) void switchProject(id,section); else go(screen,'files'); }} />
    {welcome && <WelcomePage onEnter={enter} onGetStarted={enter} onOpenWorkspace={enter} theme={theme} onThemeChange={setTheme} motion={motion} />}
    <div hidden={welcome} className="workspace app-shell project-app-shell">
    <main id="main-content" className="workspace-main" tabIndex={-1}>
      <div className={`section-heading ${area === 'Home' || area === 'Project' ? 'section-heading-quiet' : ''}`}>
        <div>
          <p className="eyebrow">{area === 'Home' ? 'YOUR WORKSPACE' : 'ECHODROP / ' + area.toUpperCase()}</p>
          <h1 tabIndex={-1} ref={heading} className={area === 'Home' ? 'home-headline' : ''}>
            {area === 'Home' ? (
              <>
                <span>Your team.</span><br/>
                <span>Your space.</span><br/>
                <span className="home-headline-accent">No distance between ideas.</span>
              </>
            ) : area === 'Project' ? (
              'Project workspace'
            ) : area === 'Connect' ? (
              'Connect a device'
            ) : area === 'Create Team' ? (
              'Create team'
            ) : area === 'Join Work' ? (
              'Join existing work'
            ) : area === 'Activity' ? (
              'Activity'
            ) : (
              area
            )}
          </h1>
        </div>
        {navigation.depth > 1 && area !== 'Home' && <button className="text-link" onClick={back}>← Back</button>}
      </div>
      {error && <p role="alert" className="error shell-notice">{error}</p>}
      {!ready && <div className="shell-notice"><p>{busy ? 'Preparing your local workspace… You can explore while it starts.' : desktop ? 'Start the local service to use native project tools and transfers. No pairing is required.' : 'Explore EchoDrop here. For transfers, open the Windows app or join through a host invitation.'}</p>{desktop && !busy && <button className="button" onClick={() => void start()}>Retry local service</button>}</div>}
      <div hidden={!['Home', 'Create Project', 'Project'].includes(area)}>
        <ProjectHub screen={area} projectId={navigation.projectId} projectSection={navigation.projectSection ?? 'overview'} contextId={navigation.contextId} go={go} back={back} records={records} active={active} phase={phase} sessions={sessions.length} pendingApprovals={state?.requests.filter(request => request.expiresAt > Date.now()).length ?? 0} />
      </div>
      {(area==='Create Team'||area==='Teams')&&<TeamDirectory key={area} createImmediately={area==='Create Team'} onOpenProject={id=>go('Project','files',id,false,'teams')} />}
      {area==='Join Work'&&<JoinWork onConnect={connect} onOpenCollaboration={id=>go('Project','files',id,false,'teams')} />}
      {area === 'Share' && <div className="share-toolbar"><nav className="pair-tabs" aria-label="Share type"><button aria-pressed={mode === 'files'} className={mode === 'files' ? 'active' : ''} onClick={() => go('Share', 'files')}>Files</button><button aria-pressed={mode === 'project'} className={mode === 'project' ? 'active' : ''} onClick={() => go('Share', 'project')}>Project</button></nav><button className="text-link" onClick={connect}>Connect Device ↗</button><p className="fine">{mode === 'files' ? 'Select → Review → Send' : 'Select → Inspect → Review → Send'} · Selections stay here when you connect.</p></div>}
      <div hidden={!['Share', 'Receive', 'Activity'].includes(area)}>{(ready || !desktop) && <OmniDrop api={api} view={area === 'Share' || area === 'Receive' || area === 'Activity' ? area : 'Home'} mode={mode} {...(state ? { devices: state.devices } : {})} {...(desktop ? { download: desktop.download } : {})} onActiveChange={setActive} onSummary={summary} onComplete={() => void refresh()}/>}</div>
      <div hidden={area !== 'Connect'}>{ready && (desktop || state) ? <><p className="shell-notice">Open ChirpPair, QR or manual joining from the invitation window. No sound plays without your permission. Return here to approve requests. Your prepared selections stay in Share.</p><Devices api={desktop?.pairing || pairingAPI} invite={() => void invite()}/></> : <section className="shell-notice"><h2>Join a nearby workspace.</h2><p>Open the host’s invitation or scan their QR code. The host approves access.</p>{lan && <a className="button" href="/join" target="_blank" rel="noopener noreferrer">QR / Manual / ChirpPair</a>}</section>}</div>
      <div hidden={area !== 'Workspace'} className="workspace-project"><p className="fine">Inspect project files, preview static content or share a development server you already run.</p>{desktop&&previewProjectId&&<><GitChanges key={previewProjectId} projectId={previewProjectId}/><DevShare key={'dev'+previewProjectId} projectId={previewProjectId}/></>}<LivePreview key={previewProjectId??'legacy'} scoped={Boolean(previewProjectId)} {...(desktop ? { native: (action,kind)=>desktop.preview(action,kind,previewProjectId) } : {})} host={Boolean(desktop || state)} visible={area === 'Workspace' && (ready || Boolean(desktop && previewProjectId))}/><button className="text-link" onClick={() => go('Share', 'project')}>Inspect a developer project for sharing →</button><button className="text-link" onClick={() => go('Receive')}>Open an extracted project in Receive →</button></div>
      {area === 'Settings' && <div className="settings"><section className="settings-welcome"><div><h3>Welcome &amp; orientation</h3><p>Return to the EchoDrop introduction anytime. Your local projects, teams and device permissions are not changed.</p></div><button type="button" className="button secondary" onClick={openWelcome}>Open Welcome page</button></section><section><div><h3>Appearance</h3><p>Toggle light and dark mode, or choose system default below.</p></div><div className="settings-appearance-group">{themeToggle}{appearance}</div></section><section><div><h3>Motion</h3><p>System follows your device’s reduced-motion preference.</p></div><select aria-label="Motion preference" value={motion} onChange={e => { setMotion(e.target.value); setNotice('Motion preference saved.'); }}><option value="system">System</option><option value="reduce">Reduced</option></select></section><section><div><h3>Decorative sounds</h3><p>No decorative sound is enabled yet. Audition candidates await approval. Functional ChirpPair playback always requires its own consent.</p></div><label><input type="checkbox" checked={muted} onChange={e => { setMuted(e.target.checked); setNotice('Sound preference saved.'); }}/> Mute decorative sounds</label></section><section><div><h3>Connection and access</h3><p>{status}. Approved sessions do not establish live presence.</p><p className="fine">Trusted LAN · Plain HTTP · Sessions expire after eight hours or host restart.</p></div><button className="button secondary" onClick={connect}>Manage devices</button></section><section><div><h3>Navigation efficiency benchmark</h3><p>Optional, local-only timing for project switching and creation. No project names, file contents, IDs or usage data leave this device.</p><p className="fine">Use the exported CSV to compare real users and workflows. Target improvements are not measured results.</p></div><div className="settings-benchmark"><label><input type="checkbox" checked={measureNavigation} onChange={e => { setMeasureNavigation(e.target.checked); save('echodrop-local-ux-measurement-v1',e.target.checked?'yes':'no'); setNotice(e.target.checked?'Local benchmark enabled.':'Local benchmark paused.'); }}/> Enable local measurement</label><span className="fine">{sanitizeNavigationMetrics(saved('echodrop-local-ux-measurements-v1','[]')).length} recent samples</span><button type="button" className="button secondary" onClick={exportNavigationBenchmark}>Export CSV</button><button type="button" className="text-link" onClick={clearNavigationBenchmark}>Clear local samples</button></div></section><p role="status">{notice}</p></div>}
    </main></div>
  </>;
}
