<p align="center">
  <img src="assets/favicon.svg" width="104" height="104" alt="EdSploit logo">
</p>

<h1 align="center">EDSPLOIT</h1>

<p align="center"><strong>Experimental browser userscript for educational video application research.</strong></p>
<p align="center">JavaScript · Browser Overlay · Video Controls · Arxhsz</p>

<p align="center">
  <a href="https://github.com/Arxhsz/EdSploit/blob/main/EdSploit.user.js"><img alt="Source code" src="https://img.shields.io/badge/SOURCE-CODE-111111?style=for-the-badge&amp;logo=github&amp;logoColor=white"></a>
  <a href="https://github.com/Arxhsz/EdSploit/releases"><img alt="Releases" src="https://img.shields.io/badge/RELEASES-v1.0.0-222222?style=for-the-badge"></a>
  <a href="https://github.com/Arxhsz/EdSploit/blob/main/CHANGELOG.md"><img alt="Changelog" src="https://img.shields.io/badge/CHANGELOG-HISTORY-333333?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://github.com/Arxhsz/EdSploit/blob/main/EdSploit.user.js"><strong>SOURCE CODE</strong></a>
  &nbsp; / &nbsp;
  <a href="https://github.com/Arxhsz/EdSploit/releases"><strong>RELEASES</strong></a>
  &nbsp; / &nbsp;
  <a href="CHANGELOG.md"><strong>CHANGELOG</strong></a>
</p>

---

EdSploit is an experimental browser userscript that demonstrates how a client-side overlay can interact with an educational video application. Its source combines a floating interface, assignment metadata processing, browser storage, network transport adapters, player controls and authenticated application requests in one JavaScript file.

> **Responsible use:** This project includes functionality that reads answer-key data and attempts to modify assignment answers and watch progress. Using those capabilities on real coursework can compromise academic integrity and may violate platform or school policies. Review and test only with synthetic data, mock services or an explicitly authorized test environment. This is an independent project, not affiliated with Edpuzzle.

## Overview

| Area | Implementation in v1.0.0 |
| --- | --- |
| Interface | Floating, draggable and resizable monochrome panel |
| Window controls | Minimize, close, restore and compact launcher |
| Data display | Chronological question list, timestamps, choices, notes and available metadata |
| Video controls | Timestamp navigation and five playback-rate settings from 1× to 2× |
| Assignment handling | Separate legacy and newer assignment data models |
| Networking | Asynchronous requests, response validation, timeouts and error handling |
| Storage | Bounded local cache with timestamps and an in-memory fallback |
| Navigation | React single-page application awareness and delayed initial loading |
| Development | Plain JavaScript; exported helpers support isolated Node.js testing |

## Repository

| File | Purpose |
| --- | --- |
| `EdSploit.user.js` | Complete 1,526-line userscript |
| `README.md` | Project overview, architecture and limitations |
| `CHANGELOG.md` | Version history and v1.0.0 release notes |
| `assets/favicon.svg` | Original embedded EdSploit icon |

The source is a self-contained immediately invoked function expression (IIFE) using strict mode. It does not import npm packages or require a compiled build. The userscript metadata declares its target origin, runtime grants, third-party connections and version. Those grants are significant: this is not a read-only extension.

## Architecture

```mermaid
flowchart TD
    A[Userscript initialization] --> B[Overlay and lifecycle]
    A --> C[Assignment context]
    C --> D[Data and network layer]
    D --> E[Validation and local cache]
    E --> F[Question and metadata rendering]
    B --> F
    B --> G[Video controls]
    B --> H[Authenticated assignment actions]
    H --> I[Status and result reporting]
    J[SPA navigation watcher] --> C
```

### 1. Runtime and environment

The script separates userscript execution from the host page environment. Its compatibility layer checks for supported userscript APIs and provides fallback paths. A Node.js branch exports selected helpers without creating the browser interface, enabling isolated testing of formatting, normalization, caching and response processing.

### 2. Interface and lifecycle

The overlay uses a Shadow DOM when available to reduce CSS interference with the host page. A stylesheet fallback supports environments without constructable stylesheets. The interface includes a header, status area, action controls, scrollable content, manual context input and a resize handle.

Pointer events implement dragging and resizing. Minimizing collapses the content while closing hides the panel and displays a small launcher. A registered window API is used to restore or remove existing instances rather than intentionally stacking duplicate panels. Shadow DOM provides style isolation, not a security boundary.

### 3. Context and data model

The assignment resolver recognizes assignment, attachment and media identifiers and distinguishes older and newer application data formats. It maintains a state object containing the selected mode, context identifiers, media, questions and whether answer-key flags are present.

Metadata extraction is best-effort: title, teacher and due date are shown when available. Text normalization converts supported rich-text blocks to plain text and formats timestamps for display.

### 4. Network and persistence

The data layer contains multiple network transports, external data providers, response checks and a local cache. Network operations use promises or async/await, bounded timeouts and status reporting. Missing data and unavailable services are handled as error or degraded states.

The cache retains up to 20 media records with save timestamps, using browser storage when available and an in-memory fallback otherwise. A saved record is not guaranteed to reflect the current state of an assignment. External services are not controlled by this repository and their availability, privacy practices and returned data are not independently verified.

### 5. Rendering and controls

Questions are ordered by their recorded timestamps. The renderer distinguishes multiple-choice content, open-ended questions and teacher notes. It renders available choices and metadata as text rather than inserting untrusted question HTML directly.

The source also includes answer-key display and authenticated assignment mutation capabilities. These are security-sensitive because they can affect the integrity of grading and watch-progress records. Their existence is documented for code review, not as an instruction to bypass coursework.

### 6. Session and state management

The implementation has a central state object, asynchronous loading sequence counters, a busy flag and contextual status messages. The network layer handles authenticated session information and anti-CSRF material for applicable application requests. This creates a privileged trust relationship with the host page.

The source attempts to support multiple assignment formats and to report submission outcomes. Successful HTTP responses alone do not establish correct grading or completion.

### 7. Player integration and navigation

The player layer supports embedded YouTube and native HTML video interfaces. Playback controls are exposed through the overlay; actual behavior depends on the player and its configuration.

The navigation watcher accounts for client-side route changes in a React single-page application. Initial loading can be retried when assignment data has not yet appeared, and a polling fallback is present for navigation detection.

## Security and privacy considerations

- The script has access to sensitive authenticated browser context. Treat any modified copy as privileged code.
- External network requests can disclose media identifiers to third-party operators. Their handling of that information is not established here.
- Cached media may persist in the host application's browser storage after the panel closes.
- The overlay can issue state-changing requests; it is not limited to presenting information.
- This repository does not establish permission to access protected information or modify educational records.
- Never provide credentials, session tokens, student records or private assignment data in public bug reports.

For platform maintainers, the relevant defensive concerns are server-side authorization, withholding answer keys until permitted, independently validating progress and submission state, and reviewing sensitive client-side storage.

## Known limitations and review findings

These findings are based on static source review, not a live platform test.

| Finding | Implication |
| --- | --- |
| Undocumented host internals | Upstream changes may break compatibility without warning. |
| External data dependencies | Records may be unavailable, incomplete, stale or incorrect. |
| Cache has no explicit expiry policy | Old cached data may remain usable until eviction or storage clearing. |
| Assignment context is not fully reset on every reload path | A stale context may remain after a failed or overlapping load. |
| Result verification is partial | A matching selection is not proof of an entirely correct answer; reported totals can compare question counts with timestamp-group counts. |
| No transactional rollback | A failed state-changing operation may leave partially modified records. |
| Player messages are not acknowledged | Sending a player command is not proof that playback changed. |
| Lifecycle cleanup is incomplete | Removing the panel does not visibly unregister every timer, listener or history wrapper. |
| Open-ended questions | The implementation does not generate or grade written responses. |

## Development and validation

The source can be reviewed as ordinary JavaScript. The supplied v1.0.0 source was compared with the previous revision and reviewed statically. A local Node.js syntax check and live browser tests have not been independently verified. No live Edpuzzle requests or assignment modifications were performed as part of this review.

Recommended future testing uses synthetic fixtures for text formatting, timestamp formatting, empty and malformed records, storage failures, overlapping navigation events and window lifecycle. Keep tests local and avoid real student accounts or production records.

No automated test suite or CI configuration is included in this repository at the time of this release.

## Versioning

The userscript metadata declares `1.0.0`. The panel uses the abbreviated display label `v1.0`. Both refer to the same initial version. See [CHANGELOG.md](CHANGELOG.md) for release notes.

## License and attribution

The userscript metadata declares MIT and lists **Arxhsz** as author. A standalone license file is not included in this initial documentation update. Third-party services and any upstream code retain their respective ownership and licensing terms.

**Project:** EdSploit · **Maintainer alias:** Arxhsz
