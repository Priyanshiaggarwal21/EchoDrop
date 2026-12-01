# EchoDrop 🚀

### Build together. Go further.

**A local-first developer collaboration workspace that keeps your projects, people, devices, and progress connected.**

EchoDrop brings file sharing, project management, secure collaboration, testing, and recovery into one workspace. Built for developers, student teams, hackathons, and anyone working across multiple devices or with collaborators.

**One workspace. Controlled access. Seamless handoffs.**

---

## 💡 Why EchoDrop?

Building together shouldn't mean scattered WhatsApp files, repeated ZIP uploads, unclear project updates, lost progress, or sharing your entire codebase with someone who only needs a small part.

EchoDrop addresses these everyday problems:

- **Large files:** Transfer without restarting everything after a connection interruption.
- **Scattered teamwork:** Keep projects, teammates, shared files, and activity organized.
- **Privacy:** Decide who joins, what they access, and when their access ends.
- **Device switching:** Continue work without repeatedly rebuilding project context.
- **Testing:** Share a working preview or selected project content without unnecessary cloud deployment.
- **Recovery:** Restore supported project states and recover from interrupted workflows.

## ✨ What Makes EchoDrop Different?

| Capability | What it brings |
|---|---|
| 📦 **OmniDrop** | Transfer large files and project packages through chunked streaming, pause/resume, and reconnection recovery. **SHA-256 verification** checks that received content matches the expected file. |
| 📡 **Local-First Sharing** | Connect devices over the same Wi-Fi or hotspot without requiring public internet for supported LAN workflows. |
| 🔊 **ChirpPair** | Acoustic device-invitation research for convenient nearby pairing, with QR and manual joining as reliable alternatives. |
| 👥 **Team Workspaces** | Organize personal, college, hackathon, startup, and collaborative projects with separate team and project contexts. |
| 🔐 **Controlled Access** | Host approval, scoped permissions, expiring invitations, device removal, and revocation. Share selected content rather than exposing everything. |
| 🖥️ **LivePreview** | Open supported project previews on another authorized device over the local network, reducing repeated deployment and sharing steps. |
| 🧪 **Trusted Testing** | Collaborate with approved testers through scoped, temporary access, project inspection, and evidence-based testing workflows. |
| 🔄 **Project Continuity** | Preserve project context, transfer state, handoff information, and supported recovery checkpoints to continue work more reliably. |
| 🛡️ **Recovery Guardian** | Protect supported recovery snapshots, verify restored files, and provide controlled rollback when recovery fails. |
| 🧭 **Context Finder & Project DNA** | Help developers understand relevant project context and locate the information needed to resume a task. |
| 🔍 **Secret-Safe Sharing** | Review selected files, exclude unnecessary generated content, detect potential sensitive material, and confirm before sharing. |
| 🌐 **Remote Collaboration** | A separate authenticated desktop collaboration foundation using mutual TLS, certificate pinning, scoped invitations, and revocation checks. |

### 📦 Built for Large Transfers

OmniDrop is designed around **reliable transfer, not just file size**.

- **Chunked streaming:** Process large files in manageable parts instead of loading everything into memory.
- **Pause and resume:** Continue supported interrupted transfers from verified progress.
- **SHA-256 integrity:** Verify received file contents against their expected hash.
- **Reconnect and recover:** Preserve supported transfer metadata across interruptions.
- **Safe receiving:** Avoid silent overwrites, validate project-package paths, and support controlled extraction.

The result: less wasted transfer time, fewer unnecessary restarts, and more confidence in the files received.

## ⚙️ How It Works

**Create a workspace → Connect a device → Approve access → Choose what to share → Transfer or preview → Verify and continue.**

EchoDrop keeps the workflow straightforward while maintaining project-specific access boundaries.

## 🛠️ Tech Stack

| Layer | Technologies |
|---|---|
| Desktop | Electron, Node.js |
| Interface | React, TypeScript, Vite |
| Local communication | LAN, HTTP, authenticated sessions |
| Remote collaboration | TLS 1.3, mutual TLS, certificate pinning |
| File integrity | SHA-256 |
| Transfers | Chunked streaming, resumable transfer protocols |
| Device onboarding | QR, manual joining, experimental acoustic pairing |
| Architecture | npm Workspaces monorepo, shared packages, desktop IPC |

### 📁 Repository Structure

```text
EchoDrop/
├── apps/
│   ├── desktop/           # Electron application
│   └── web/               # React interface
├── packages/
│   ├── core/              # Shared contracts
│   └── transfer/          # Transfer and project utilities
├── experiments/
│   ├── lan-connectivity/  # LAN tests and validation
│   └── acoustic-pairing/  # ChirpPair research
├── docs/                  # Architecture, security, tests
└── README.md
```

## 🚀 Getting Started

**Requirements:** Node.js, npm, and Windows for the current desktop development environment.

```bash
git clone https://github.com/Priyanshiaggarwal21/EchoDrop.git
cd EchoDrop
npm install
npm run build
npm start -w @echodrop/desktop
```

For browser development:

```bash
npm run dev
```

For Windows x64, `npm run package:windows` builds an archive under `dist/downloads`. Extract it and run `Install-EchoDrop.ps1` for per-user installation. The uninstaller preserves user and project data.

The project is currently intended for development and evaluation, not as a finalized consumer installation.

## 🔒 Security & Development Status

EchoDrop is under **active development**. Its scope includes implemented modules, ongoing integration, and experimental research; not every described workflow is production-ready.

- QR/manual LAN onboarding, authenticated sessions, file transfer, and project handling have recorded validation.
- SHA-256 verifies content integrity; it does **not** encrypt transfers.
- The current browser LAN path uses plain HTTP and is intended for trusted networks.
- The separate mutual-TLS desktop path provides authenticated transport but does not secure the plain-HTTP LAN path.
- Acoustic pairing remains experimental.
- Full physical-device compatibility, broad recovery scenarios, and production security require further validation.

Technical decisions, test evidence, and implementation details are maintained in [`docs/`](docs/).

## 👩‍💻 Creator & Ownership

**Developed by Priyanshi Aggarwal**

Copyright © 2026 Priyanshi Aggarwal. All rights reserved.

**EchoDrop is proprietary software.** Public repository visibility does not grant permission to copy, modify, redistribute, or commercially reuse its source code.

---

### EchoDrop — Build together. Go further.
