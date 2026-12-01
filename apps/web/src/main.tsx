import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import type { Transport } from './transfer-api';
import type { PairAPI } from './pairing-api';
import type { PreviewBridge } from './LivePreview';
import './fonts.local.css';
import './styles.css';
import './workspace.css';
import './projects.css';
import './design-system.css';
import './team-directory.css';
const WorkspaceApp = lazy(() => import('./WorkspaceApp').then(module => ({ default: module.WorkspaceApp })));
const BrowserWorkspace = lazy(() => import('./BrowserWorkspace').then(module => ({ default: module.BrowserWorkspace })));
type Snapshot = {
  health: { timestamp: string };
  state: import('./pairing-api').HostState;
  files: string;
};
declare global {
  interface Window {
    echoDesktop?: {
      secureContent: import('./ProjectTransfers').SecureContentBridge;
      remoteCollaboration: import('./RemoteCollaboration').RemoteBridge;
      collaboration: import('../../../packages/core/collaboration.mjs').CollaborationBridge;
      registry: import('../../../packages/core/projects.mjs').ProjectRegistryBridge;
      onNavigation(callback: (direction: 'back' | 'forward') => void): () => void;
      restore(): Promise<{ ready: boolean }>;
      start(): Promise<{ ready: boolean }>;
      state(): Promise<Snapshot>;
      open(area: 'files' | 'devices' | 'preview'): Promise<void>;
      transfer: Transport;
      download(path: string): Promise<void>;
      pairing: PairAPI;
      openLiveJoin:(address:string)=>Promise<void>;
      git:(id:string,action:string,selection?:{ref:string;name:string})=>Promise<Record<string,string>>;
      preview: PreviewBridge;
      project: import('./ProjectShare').ProjectBridge;
    };
  }
}

createRoot(document.getElementById('root')!).render(
  <Suspense fallback={<main className="workspace-main">Opening workspace…</main>}>
    {window.echoDesktop ? <WorkspaceApp /> : <BrowserWorkspace />}
  </Suspense>
);
