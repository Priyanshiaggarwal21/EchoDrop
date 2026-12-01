import React, { useEffect, useRef, useState } from 'react';
import './welcome.css';

export interface WelcomePageProps {
  onEnter: () => void;
  theme: string;
  onThemeChange: (theme: string) => void;
  motion: string;
  onGetStarted?: () => void;
  onOpenWorkspace?: () => void;
}

interface ProcessStage {
  number: string;
  title: string;
  tagline: string;
  description: string;
}

const HERO_PROCESS_STAGES: ProcessStage[] = [
  {
    number: '01',
    title: 'Organize with clarity',
    tagline: 'Context-isolated project boundaries',
    description: 'Keep your projects, independent teams, and local working directories clearly separated with verified security contexts and no cross-project leakage.'
  },
  {
    number: '02',
    title: 'Collaborate effortlessly',
    tagline: 'Local presence without cloud lock-in',
    description: 'Discover nearby peers on your trusted network. Authorize access via acoustic ChirpPair, dynamic QR verification, or short device PIN codes.'
  },
  {
    number: '03',
    title: 'Move files your way',
    tagline: 'High-speed streaming & Secret-Safe review',
    description: 'Direct peer-to-peer transfers with 1 MiB chunk hashing, local Secret-Safe scanning for credentials, and atomic pause and resume.'
  },
  {
    number: '04',
    title: 'Test and build with confidence',
    tagline: 'Real runtime evidence in context',
    description: 'Spin up static LivePreview environments, inspect contract compatibility, capture offline testing reports, and diagnose LAN connectivity.'
  },
  {
    number: '05',
    title: 'Keep your progress safe',
    tagline: 'Resilient and recoverable',
    description: 'Guard your work with tamper-evident audit receipts, portable recovery packages, and automatic rescue backups that persist across restarts.'
  }
];

interface WorkflowStep {
  step: string;
  title: string;
  summary: string;
  details: string[];
  systemNote: string;
}

const WORKFLOW_STEPS: WorkflowStep[] = [
  {
    step: '01',
    title: 'Create a workspace',
    summary: 'Initialize a project with a clean name and type up front.',
    details: [
      'Register a local folder or initialize a standalone project boundary.',
      'Project descriptors, types, and cryptographic IDs are generated entirely locally.',
      'No cloud registration, account creation, or external network handshake required.'
    ],
    systemNote: 'Local SQLite registry · Scoped folder binding · Zero metadata leakage'
  },
  {
    step: '02',
    title: 'Connect trusted devices',
    summary: 'Pair nearby developer machines across your local network.',
    details: [
      'Discover peer workstations and mobile devices on trusted Wi-Fi or Ethernet.',
      'Authorize connections via audible ChirpPair, dynamic QR codes, or manual PIN codes.',
      'The host administrator maintains explicit approval control over every joining device.'
    ],
    systemNote: 'Audible FSK acoustic pairing · QR token verification · 8-hour session expiry'
  },
  {
    step: '03',
    title: 'Collaborate with your team',
    summary: 'Organize teams and assign explicit context permissions.',
    details: [
      'Associate team rosters with the project without conferring implicit file access.',
      'Set granular admin, member, or guest privileges with atomic context isolation.',
      'Protect project ownership and administrative authority against accidental lockout.'
    ],
    systemNote: 'Least-privilege grants · Atomic context revoking · Protected ownership'
  },
  {
    step: '04',
    title: 'Transfer, preview & test',
    summary: 'Deliver multi-gigabyte builds and inspect static workspaces.',
    details: [
      'Transfer files directly peer-to-peer with 1 MiB chunk hashing and pre-flight Secret-Safe review.',
      'Run static LivePreview in a sandboxed local environment without cloud tunnels.',
      'Verify runtime contract compatibility and capture offline testing evidence.'
    ],
    systemNote: '1 MiB chunk streaming · SHA-256 integrity · Scoped LivePreview sandbox'
  },
  {
    step: '05',
    title: 'Continue & recover work',
    summary: 'Maintain momentum with resilient journals and recovery packages.',
    details: [
      'Resume interrupted chunk transfers from exact byte boundaries upon reconnection.',
      'Inspect immutable transfer audit ledgers and cryptographically verified receipts.',
      'Export portable encrypted snapshots resilient to operating system crashes or reboots.'
    ],
    systemNote: 'Append-only event ledger · Atomic write-rename · Crash-resilient restore'
  }
];

interface CapabilityItem {
  id: string;
  badge: string;
  title: string;
  tagline: string;
  userBenefit: string;
  technicalDetails: string[];
  metricLabel: string;
  metricValue: string;
}

const CAPABILITIES: CapabilityItem[] = [
  {
    id: 'projects-teams',
    badge: 'WORKSPACE ARCHITECTURE',
    title: 'Projects & Teams',
    tagline: 'Strict context isolation with fluid workspace switching',
    userBenefit: 'Work across multiple projects and teams on the same machine without permissions bleeding across boundaries or credentials mixing into shared archives.',
    technicalDetails: [
      'Independent cryptographic project identifiers with isolated collaboration registries.',
      'Team roster association does not implicitly grant project file access or transfer permissions.',
      'Solo enrollment mode supports private single-developer work with smooth roster upgrades.'
    ],
    metricLabel: 'Context Scope',
    metricValue: 'Isolated Per-Project'
  },
  {
    id: 'chirppair',
    badge: 'PROXIMITY PROTOCOL',
    title: 'ChirpPair Pairing',
    tagline: 'Instant device pairing without IP addresses or cloud servers',
    userBenefit: 'Pair laptops, mobile devices, and desktop workstations in seconds using audible acoustic pairing, with instant QR and manual fallbacks.',
    technicalDetails: [
      'Near-ultrasonic acoustic payload using frequency-shift keying (FSK) for proximity verification.',
      'Mandatory explicit user consent prompt prior to any audio playback.',
      'Camera-based QR code scanning and direct IPv4/port entry when acoustics are unviable.'
    ],
    metricLabel: 'Audio Consent',
    metricValue: 'Explicit Gate'
  },
  {
    id: 'omnidrop',
    badge: 'STREAMING PIPELINE',
    title: 'OmniDrop File Streaming',
    tagline: 'High-throughput peer-to-peer transfers directly over LAN',
    userBenefit: 'Move gigabyte-scale build directories, dataset snapshots, and compiled binaries directly across your local network at maximum wire speed.',
    technicalDetails: [
      'Direct peer-to-peer TLS 1.3 socket streams between trusted IPv4 endpoints.',
      'Parallel 1 MiB chunk transmission with independent per-chunk acknowledgment receipts.',
      'Eliminates intermediate cloud relays, quota throttling, and external bandwidth consumption.'
    ],
    metricLabel: 'Chunk Size',
    metricValue: '1 MiB Optimized'
  },
  {
    id: 'livepreview',
    badge: 'RUNTIME SANDBOX',
    title: 'LivePreview Workspaces',
    tagline: 'Zero-configuration static web inspection in context',
    userBenefit: 'Preview and inspect built web prototypes, documentation sites, and client deliverables instantly without configuring web servers or public tunnels.',
    technicalDetails: [
      'Sandboxed loopback HTTP server bound exclusively to trusted local interface adapters.',
      'Dynamic ephemeral port allocation with strict origin isolation.',
      'Zero external cloud tunnels, zero public DNS exposure, and zero background telemetry.'
    ],
    metricLabel: 'Network Binding',
    metricValue: 'Loopback Isolated'
  },
  {
    id: 'testing-lab',
    badge: 'VERIFICATION ENGINE',
    title: 'Testing Lab & Verification',
    tagline: 'Concrete evidence of build and environment compatibility',
    userBenefit: 'Verify that builds and code artifacts work before declaring completion, capturing verifiable runtime receipts and dependency inventories.',
    technicalDetails: [
      'Works-on-My-Machine environment rescue identifying missing binaries and path disparities.',
      'Multi-runtime contract handshake verifying API schema and protocol compatibility.',
      'Deterministic test report capture distinguishing verified passes from unknown completions.'
    ],
    metricLabel: 'Settlement Integrity',
    metricValue: 'Cryptographic Audit'
  },
  {
    id: 'continuity',
    badge: 'CRASH RESILIENCE',
    title: 'Continuity & Recovery',
    tagline: 'Tamper-evident journals and portable recovery snapshots',
    userBenefit: 'Survive network drops, accidental disconnects, and system crashes without lost drafts, corrupted files, or duplicated work.',
    technicalDetails: [
      'Append-only local event journaling with atomic write-rename filesystem guarantees.',
      'Automatic resume of interrupted transfers from the last acknowledged 1 MiB chunk boundary.',
      'Portable encrypted recovery packages with verifiable authority signatures.'
    ],
    metricLabel: 'Journal Architecture',
    metricValue: 'Append-Only'
  },
  {
    id: 'delivery-queue',
    badge: 'STAGED DEPLOYMENT',
    title: 'Delivery Queue',
    tagline: 'Multi-recipient delivery with isolated staging protection',
    userBenefit: 'Queue deliverables for multiple teammates with independent per-recipient retries, protected local staging, and delivery state tracking.',
    technicalDetails: [
      'OS-protected staging directories prevent disk corruption from affecting committed transfers.',
      'Independent job queues per recipient isolate single-peer failures from the rest of the batch.',
      'Explicit delivery status lifecycle: Queued → Staged → Uploading → Verifying → Saved.'
    ],
    metricLabel: 'Staging Isolation',
    metricValue: 'Per-Recipient Jobs'
  }
];

export function WelcomePage({
  onEnter,
  theme,
  onThemeChange,
  motion,
  onGetStarted,
  onOpenWorkspace
}: WelcomePageProps) {
  const dark = theme === 'dark' || (theme === 'system' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const handleGetStarted = onGetStarted || onEnter;
  const handleOpenWorkspace = onOpenWorkspace || onEnter;

  // Hero 5-stage timeline state
  const [activeHeroStage, setActiveHeroStage] = useState(0);
  const [heroInteracting, setHeroInteracting] = useState(false);
  const heroButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Workflow 5-step progression state
  const [activeWorkflowStep, setActiveWorkflowStep] = useState(0);

  // Active navigation anchor tracking
  const [activeNav, setActiveNav] = useState('hero');

  // Auto-advance hero stages when user is not actively interacting and motion is standard
  useEffect(() => {
    if (motion === 'reduce' || heroInteracting) return;
    const interval = setInterval(() => {
      setActiveHeroStage(prev => (prev + 1) % HERO_PROCESS_STAGES.length);
    }, 5500);
    return () => clearInterval(interval);
  }, [motion, heroInteracting]);

  // Scrollspy to update active navigation item
  useEffect(() => {
    const sectionIds: string[] = ['why', 'how-it-works', 'capabilities', 'transfer', 'security', 'teams'];
    const handleScroll = () => {
      const scrollPos = window.scrollY + 140;
      for (let i = sectionIds.length - 1; i >= 0; i--) {
        const id = sectionIds[i];
        if (!id) continue;
        const el = document.getElementById(id);
        if (el && el.offsetTop <= scrollPos) {
          setActiveNav(id);
          return;
        }
      }
      setActiveNav('hero');
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleHeroKeyDown = (e: React.KeyboardEvent, index: number) => {
    let nextIndex = index;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      nextIndex = (index + 1) % HERO_PROCESS_STAGES.length;
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      nextIndex = (index - 1 + HERO_PROCESS_STAGES.length) % HERO_PROCESS_STAGES.length;
    } else if (e.key === 'Home') {
      e.preventDefault();
      nextIndex = 0;
    } else if (e.key === 'End') {
      e.preventDefault();
      nextIndex = HERO_PROCESS_STAGES.length - 1;
    }
    if (nextIndex !== index) {
      setActiveHeroStage(nextIndex);
      heroButtonRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div className="welcome-page">
      {/* ====================================================================
          1. Sticky Top Navigation Bar
          ==================================================================== */}
      <header className="welcome-header">
        <div className="welcome-nav-inner">
          <a className="welcome-brand" href="#welcome-main">
            <span className="brand-dot" aria-hidden="true" />
            EchoDrop
          </a>

          <nav className="welcome-main-nav" aria-label="Welcome Navigation">
            <a href="#why" className={activeNav === 'why' ? 'is-active' : ''}>Why EchoDrop</a>
            <a href="#how-it-works" className={activeNav === 'how-it-works' ? 'is-active' : ''}>Workflow</a>
            <a href="#capabilities" className={activeNav === 'capabilities' ? 'is-active' : ''}>Capabilities</a>
            <a href="#transfer" className={activeNav === 'transfer' ? 'is-active' : ''}>File Transfer</a>
            <a href="#security" className={activeNav === 'security' ? 'is-active' : ''}>Security</a>
            <a href="#teams" className={activeNav === 'teams' ? 'is-active' : ''}>For Teams</a>
          </nav>

          <div className="welcome-nav-actions">
            <button
              className="welcome-theme-toggle"
              type="button"
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => onThemeChange(dark ? 'light' : 'dark')}
            >
              {dark ? '☀ Light' : '☽ Dark'}
            </button>
            <button
              className="welcome-btn-workspace"
              type="button"
              onClick={handleOpenWorkspace}
            >
              Open Workspace
            </button>
            <button
              className="welcome-nav-enter"
              type="button"
              onClick={handleGetStarted}
            >
              Enter EchoDrop <span aria-hidden="true">↗</span>
            </button>
          </div>
        </div>
      </header>

      <main id="welcome-main" tabIndex={-1}>
        {/* ====================================================================
            2. Hero Section with 5-Stage Interactive Process Timeline
            ==================================================================== */}
        <section className="welcome-hero welcome-container" aria-labelledby="welcome-hero-title">
          <div className="welcome-hero-copy">
            <div className="welcome-hero-badge">
              <span className="badge-pulse-indicator" aria-hidden="true" />
              <span>OFFLINE-FIRST DEVELOPER WORKSPACE</span>
            </div>
            <h1 id="welcome-hero-title">
              Build together.<br />
              <span>Go further.</span>
            </h1>
            <p className="welcome-hero-description">
              A secure, offline-first workspace for nearby teams to build, test, share and deliver projects without friction.
            </p>
            <div className="welcome-hero-actions">
              <button
                className="welcome-btn-primary"
                type="button"
                onClick={handleGetStarted}
              >
                Get Started <span aria-hidden="true">→</span>
              </button>
              <button
                className="welcome-btn-secondary"
                type="button"
                onClick={handleOpenWorkspace}
              >
                Open Workspace
              </button>
            </div>
            <div className="welcome-hero-specs">
              <span>Trusted Local LAN</span>
              <span className="spec-separator">·</span>
              <span>TLS 1.3 Streaming</span>
              <span className="spec-separator">·</span>
              <span>Zero Cloud Relay</span>
            </div>
          </div>

          {/* 5-Stage Vertical Interactive Timeline */}
          <div
            className="welcome-timeline-card"
            role="region"
            aria-label="Interactive Product Stages"
            onMouseEnter={() => setHeroInteracting(true)}
            onMouseLeave={() => setHeroInteracting(false)}
          >
            <div className="timeline-card-header">
              <span className="timeline-kicker">WORKFLOW LIFECYCLE</span>
              <span className="timeline-counter">Stage {activeHeroStage + 1} of 5</span>
            </div>

            <div className="welcome-timeline-track" aria-hidden="true">
              <div
                className="timeline-track-progress"
                style={{ height: `${(activeHeroStage / (HERO_PROCESS_STAGES.length - 1)) * 100}%` }}
              />
            </div>

            <div
              className="welcome-timeline-list"
              role="tablist"
              aria-orientation="vertical"
              aria-label="Workflow Process Stages"
            >
              {HERO_PROCESS_STAGES.map((stage, idx) => {
                const isActive = activeHeroStage === idx;
                return (
                  <div
                    key={stage.number}
                    className={`timeline-stage-row ${isActive ? 'is-active' : ''}`}
                  >
                    <button
                      ref={el => { heroButtonRefs.current[idx] = el; }}
                      id={`hero-tab-${idx}`}
                      role="tab"
                      aria-selected={isActive}
                      aria-controls={`hero-panel-${idx}`}
                      tabIndex={isActive ? 0 : -1}
                      className="timeline-stage-btn"
                      onClick={() => { setActiveHeroStage(idx); setHeroInteracting(true); }}
                      onKeyDown={e => handleHeroKeyDown(e, idx)}
                      onFocus={() => { setActiveHeroStage(idx); setHeroInteracting(true); }}
                    >
                      <span className="stage-indicator-wrap">
                        <span className="stage-circle-dot" />
                      </span>
                      <span className="stage-step-num">{stage.number}</span>
                      <span className="stage-step-title">{stage.title}</span>
                      <span className="stage-step-arrow" aria-hidden="true">›</span>
                    </button>

                    <div
                      id={`hero-panel-${idx}`}
                      role="tabpanel"
                      aria-labelledby={`hero-tab-${idx}`}
                      className="stage-description-panel"
                      hidden={!isActive}
                    >
                      <p className="stage-tagline-text">{stage.tagline}</p>
                      <p className="stage-body-text">{stage.description}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ====================================================================
            3. Section A — Why EchoDrop
            ==================================================================== */}
        <section id="why" className="welcome-section welcome-container" aria-labelledby="why-title">
          <div className="section-header-block">
            <span className="section-kicker">WHY ECHODROP</span>
            <h2 id="why-title">Keep the work moving.</h2>
            <p className="section-lead">
              Developing software with teammates in the same physical space shouldn't feel like communicating across continents. EchoDrop eliminates context fragmentation, cloud upload bottlenecks, and permission sprawl.
            </p>
          </div>

          <div className="why-editorial-grid">
            <article className="why-editorial-card">
              <div className="why-card-num">01</div>
              <h3>The Context Fragmentation Problem</h3>
              <p>
                When building together under tight deadlines, code is stored in Git, heavy binary assets sit in cloud drives, test builds get passed through chat apps, and prototypes require tunneling through public internet servers. Every handoff introduces friction, version mismatches, and lost focus.
              </p>
              <div className="why-card-footer">
                <span className="why-tag">Symptom</span>
                <span>Context switching breaks team momentum</span>
              </div>
            </article>

            <article className="why-editorial-card">
              <div className="why-card-num">02</div>
              <h3>The Proximity Paradox</h3>
              <p>
                Traditional cloud tools force gigabytes of multi-megabyte builds, disk images, and dataset snapshots to travel thousands of miles to external data centers—only to download back to a developer sitting five feet away. Internet congestion and slow upload speeds throttle your team's velocity.
              </p>
              <div className="why-card-footer">
                <span className="why-tag">Symptom</span>
                <span>Gigabytes wasted on cloud round-trips</span>
              </div>
            </article>

            <article className="why-editorial-card why-solution-card">
              <div className="why-card-num">03</div>
              <h3>The EchoDrop Solution</h3>
              <p>
                Direct local discovery over trusted Wi-Fi or Ethernet. True peer-to-peer streaming transfers at full wire speed. Strict project-isolated security boundaries. Sandboxed LivePreview inspection without external tunnels. Everything you need is right where you are.
              </p>
              <div className="why-card-footer">
                <span className="why-tag why-tag-solution">Solution</span>
                <span>Zero cloud relay · Pure local-first momentum</span>
              </div>
            </article>
          </div>

          {/* Architectural Principles Ledger */}
          <div className="architectural-ledger">
            <div className="ledger-item">
              <h4>Local-First Execution</h4>
              <p>All project metadata, authorization receipts, and file caches stay stored on your physical machine.</p>
            </div>
            <div className="ledger-item">
              <h4>Atomic Context Isolation</h4>
              <p>Independent projects and collaboration scopes never leak files, credentials, or membership records.</p>
            </div>
            <div className="ledger-item">
              <h4>Verifiable Cryptographic Proof</h4>
              <p>Every chunk and payload is SHA-256 hashed. Transfers pause and resume without data corruption.</p>
            </div>
          </div>
        </section>

        {/* ====================================================================
            4. Section B — How It Works (Interactive 5-Step Workflow)
            ==================================================================== */}
        <section id="how-it-works" className="welcome-section welcome-container" aria-labelledby="how-title">
          <div className="section-header-block">
            <span className="section-kicker">WORKFLOW PROGRESSION</span>
            <h2 id="how-title">From first connection to final delivery.</h2>
            <p className="section-lead">
              A cohesive, transparent sequence of steps from initializing your local project space to delivering verified builds to teammates.
            </p>
          </div>

          <div className="workflow-interactive-container">
            {/* Step Selector Progression Tabs */}
            <div className="workflow-steps-nav" role="tablist" aria-label="Workflow Steps">
              {WORKFLOW_STEPS.map((ws, i) => (
                <button
                  key={ws.step}
                  role="tab"
                  id={`workflow-tab-${i}`}
                  aria-selected={activeWorkflowStep === i}
                  aria-controls={`workflow-panel-${i}`}
                  className={`workflow-step-tab ${activeWorkflowStep === i ? 'is-active' : ''}`}
                  onClick={() => setActiveWorkflowStep(i)}
                >
                  <span className="workflow-tab-num">{ws.step}</span>
                  <span className="workflow-tab-title">{ws.title}</span>
                </button>
              ))}
            </div>

            {/* Active Workflow Panel */}
            {(() => {
              const currentStep = WORKFLOW_STEPS[activeWorkflowStep] ?? WORKFLOW_STEPS[0]!;
              return (
                <div
                  id={`workflow-panel-${activeWorkflowStep}`}
                  role="tabpanel"
                  aria-labelledby={`workflow-tab-${activeWorkflowStep}`}
                  className="workflow-detail-panel"
                >
                  <div className="workflow-panel-top">
                    <span className="workflow-badge">STEP {currentStep.step}</span>
                    <h3>{currentStep.title}</h3>
                    <p className="workflow-summary-text">{currentStep.summary}</p>
                  </div>

                  <div className="workflow-bullets-list">
                    {currentStep.details.map((detail, di) => (
                      <div key={di} className="workflow-bullet-item">
                        <span className="bullet-check" aria-hidden="true">✓</span>
                        <span>{detail}</span>
                      </div>
                    ))}
                  </div>

                  <div className="workflow-panel-footer">
                    <span className="workflow-system-note-label">System Architecture:</span>
                    <code>{currentStep.systemNote}</code>
                  </div>
                </div>
              );
            })()}
          </div>
        </section>

        {/* ====================================================================
            5. Section C — Product Capabilities
            ==================================================================== */}
        <section id="capabilities" className="welcome-section welcome-container" aria-labelledby="capabilities-title">
          <div className="section-header-block">
            <span className="section-kicker">PRODUCT CAPABILITIES</span>
            <h2 id="capabilities-title">Engineered for developer velocity.</h2>
            <p className="section-lead">
              Seven purpose-built tools that unify workspace management, device pairing, transfer pipelines, and verification into one coherent application.
            </p>
          </div>

          <div className="capabilities-editorial-list">
            {CAPABILITIES.map((cap, ci) => {
              const isEven = ci % 2 === 0;
              return (
                <article key={cap.id} className={`capability-row ${isEven ? 'layout-standard' : 'layout-reverse'}`}>
                  <div className="capability-text-side">
                    <span className="capability-badge">{cap.badge}</span>
                    <h3>{cap.title}</h3>
                    <p className="capability-tagline">{cap.tagline}</p>
                    <p className="capability-benefit">{cap.userBenefit}</p>
                    <ul className="capability-tech-list">
                      {cap.technicalDetails.map((tech, ti) => (
                        <li key={ti}>{tech}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="capability-ui-side">
                    <div className="capability-ui-card">
                      <div className="ui-card-topbar">
                        <span className="ui-chip">{cap.badge}</span>
                        <span className="ui-status-tag">Active</span>
                      </div>
                      <div className="ui-card-body">
                        <div className="ui-metric-group">
                          <span className="ui-metric-label">{cap.metricLabel}</span>
                          <span className="ui-metric-val">{cap.metricValue}</span>
                        </div>
                        <div className="ui-preview-strip">
                          <span className="ui-strip-label">Runtime Layer</span>
                          <code>echo://{cap.id}.local</code>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* ====================================================================
            6. Section D — File Transfer Confidence
            ==================================================================== */}
        <section id="transfer" className="welcome-section welcome-container" aria-labelledby="transfer-title">
          <div className="section-header-block">
            <span className="section-kicker">RELIABILITY & INTEGRITY</span>
            <h2 id="transfer-title">Transfer large files with absolute confidence.</h2>
            <p className="section-lead">
              Heavy codebases, machine learning weights, emulator disk images, and production bundles require robust protocol-level guarantees, not fragile cloud webhooks.
            </p>
          </div>

          <div className="transfer-features-grid">
            <div className="transfer-feature-card">
              <div className="feature-icon-badge" aria-hidden="true">⇋</div>
              <h3>Resumable 1 MiB Chunk Protocol</h3>
              <p>
                Transfers are divided into deterministic 1 MiB chunk boundaries. If a laptop sleeps or Wi-Fi drops, progress is acknowledged and preserved on disk. Selecting the same file resumes from the exact byte offset.
              </p>
              <div className="feature-spec-line">
                <span>Chunk Boundary</span>
                <code>1048576 Bytes</code>
              </div>
            </div>

            <div className="transfer-feature-card">
              <div className="feature-icon-badge" aria-hidden="true">#</div>
              <h3>Cryptographic SHA-256 Verification</h3>
              <p>
                Every chunk includes a rolling integrity hash, and the completed file is cryptographically validated against an end-to-end SHA-256 checksum before write commitment.
              </p>
              <div className="feature-spec-line">
                <span>Integrity Check</span>
                <code>SHA-256 Digest</code>
              </div>
            </div>

            <div className="transfer-feature-card">
              <div className="feature-icon-badge" aria-hidden="true">🛡</div>
              <h3>Secret-Safe Pre-Flight Review</h3>
              <p>
                A built-in heuristic scanner inspects selected archives and folders before transmission, detecting inadvertent inclusions of <code>.env</code> files, API tokens, SSH keys, or private certificates.
              </p>
              <div className="feature-spec-line">
                <span>Inspection Gate</span>
                <code>Pre-flight Local</code>
              </div>
            </div>

            <div className="transfer-feature-card">
              <div className="feature-icon-badge" aria-hidden="true">📊</div>
              <h3>Explicit Transfer State Machine</h3>
              <p>
                EchoDrop never claims 100% completion until verification succeeds. States transition strictly: <code>Preparing</code> → <code>Uploading</code> → <code>Verifying</code> → <code>Saved</code>.
              </p>
              <div className="feature-spec-line">
                <span>State Transition</span>
                <code>Deterministic FSM</code>
              </div>
            </div>
          </div>
        </section>

        {/* ====================================================================
            7. Section E — Built for Control
            ==================================================================== */}
        <section id="security" className="welcome-section welcome-container" aria-labelledby="security-title">
          <div className="section-header-block">
            <span className="section-kicker">SECURITY & PRIVACY</span>
            <h2 id="security-title">Local-first control, zero ambiguity.</h2>
            <p className="section-lead">
              A transparent, defense-in-depth model that respects developer privacy and network boundaries without mysterious background telemetry.
            </p>
          </div>

          <div className="security-matrix-grid">
            <div className="security-matrix-card">
              <h4>Explicit Device Approvals</h4>
              <p>
                Untrusted devices on your network cannot view, request, or receive files without host approval. Each pairing request requires in-person visual or audible verification of request IDs.
              </p>
            </div>

            <div className="security-matrix-card">
              <h4>Context-Scoped Permissions</h4>
              <p>
                Granting a teammate access to Project Alpha confers zero access to Project Beta. Context scopes, team rosters, and transfer ledgers remain strictly compartmentalized.
              </p>
            </div>

            <div className="security-matrix-card">
              <h4>Ephemeral Session Lifetimes</h4>
              <p>
                Approved pairing sessions automatically expire after 8 hours or upon host restart. No permanent background access tokens linger after collaboration finishes.
              </p>
            </div>

            <div className="security-matrix-card">
              <h4>Private Network Boundaries</h4>
              <p>
                EchoDrop operates directly across private IPv4 LAN subnets. Code, tokens, credentials, and files are never routed through or stored on external cloud infrastructure.
              </p>
            </div>
          </div>
        </section>

        {/* ====================================================================
            8. Section F — Built for Real Teams
            ==================================================================== */}
        <section id="teams" className="welcome-section welcome-container" aria-labelledby="teams-title">
          <div className="section-header-block">
            <span className="section-kicker">BUILT FOR REAL TEAMS</span>
            <h2 id="teams-title">Practical workflows where speed and proximity matter.</h2>
            <p className="section-lead">
              Engineered specifically for intense in-person collaborative sprints, shared development environments, and proximity handoffs.
            </p>
          </div>

          <div className="teams-contexts-grid">
            <div className="team-context-card">
              <span className="team-context-num">01</span>
              <h3>Hackathon Teams</h3>
              <p>
                Sprinting against the clock on congested hotel or venue Wi-Fi networks where cloud uploads fail or crawl. Pass trained ML weights, game asset bundles, and Docker images directly between desks in seconds.
              </p>
            </div>

            <div className="team-context-card">
              <span className="team-context-num">02</span>
              <h3>College & University Groups</h3>
              <p>
                Collaborating in campus computer labs, libraries, or dorms across diverse operating systems without wrestling with shared cloud folder permissions, upload caps, or sync conflicts.
              </p>
            </div>

            <div className="team-context-card">
              <span className="team-context-num">03</span>
              <h3>Independent Developers</h3>
              <p>
                Moving heavy test builds, emulator artifacts, and database dumps between primary desktop workstations, testing laptops, and mobile devices on home networks without third-party subscriptions.
              </p>
            </div>

            <div className="team-context-card">
              <span className="team-context-num">04</span>
              <h3>Studio & Agency Sprints</h3>
              <p>
                Conducting rapid peer reviews, design token handoffs, and client preview deliveries with immutable audit receipts proving exactly which version was delivered and verified.
              </p>
            </div>
          </div>
        </section>

        {/* ====================================================================
            9. Section G — Final Call to Action & Functional Footer
            ==================================================================== */}
        <section id="welcome-overview" className="welcome-cta-section welcome-container" aria-labelledby="cta-title">
          <div className="cta-box-card">
            <span className="cta-kicker">READY TO BEGIN?</span>
            <h2 id="cta-title">Ready to work without friction?</h2>
            <p className="cta-description">
              Start your first project locally on your machine. Connect nearby teammates and devices whenever you're ready.
            </p>
            <div className="cta-actions-group">
              <button
                className="welcome-btn-primary"
                type="button"
                onClick={handleGetStarted}
              >
                Get Started <span aria-hidden="true">→</span>
              </button>
              <button
                className="welcome-btn-secondary"
                type="button"
                onClick={handleOpenWorkspace}
              >
                Open Workspace
              </button>
            </div>
          </div>
        </section>

        {/* Functional Footer */}
        <footer className="welcome-footer">
          <div className="welcome-container footer-inner">
            <div className="footer-col-brand">
              <span className="footer-brand-title">EchoDrop</span>
              <p className="footer-brand-desc">
                Offline-first, proximity-powered developer workspace for high-speed collaboration, file streaming, and verified runtime testing.
              </p>
              <span className="footer-version-tag">Version 2.0 · Local-First Edition</span>
            </div>

            <div className="footer-col-nav">
              <span className="footer-nav-heading">Product</span>
              <a href="#why">Why EchoDrop</a>
              <a href="#how-it-works">Workflow</a>
              <a href="#capabilities">Capabilities</a>
              <a href="#transfer">File Transfer</a>
              <a href="#security">Security</a>
              <a href="#teams">For Teams</a>
            </div>

            <div className="footer-col-nav">
              <span className="footer-nav-heading">Workspace</span>
              <button type="button" onClick={handleOpenWorkspace}>Open Workspace</button>
              <button type="button" onClick={handleGetStarted}>Create Project</button>
              <button type="button" onClick={handleOpenWorkspace}>Pair Devices</button>
            </div>

            <div className="footer-col-nav">
              <span className="footer-nav-heading">Architecture</span>
              <span>TLS 1.3 Streaming</span>
              <span>Near-Ultrasonic Acoustic</span>
              <span>SHA-256 Verified</span>
              <span>100% Offline Capable</span>
            </div>
          </div>

          <div className="welcome-container footer-bottom-bar">
            <span>EchoDrop — Built for people who build.</span>
            <span>Operating System: Windows / macOS / Linux</span>
          </div>
        </footer>
      </main>
    </div>
  );
}
