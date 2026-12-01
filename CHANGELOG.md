# Changelog

## v1.0.0 — Initial version

EdSploit v1.0.0 establishes the original single-file JavaScript userscript and its browser overlay architecture.

### Included

- Floating, draggable, resizable interface with minimize, close and restore controls.
- Chronological question and metadata rendering with timestamp formatting.
- Native and embedded video player integration with playback-rate controls.
- Legacy and newer assignment data-model handling.
- Asynchronous network adapters, timeout handling and diagnostic status messages.
- Bounded, timestamped local data cache with in-memory fallback.
- Single-page navigation detection and delayed initialization.
- Exportable JavaScript helper functions for isolated development testing.
- Security-sensitive answer-key and assignment-progress mutation components, documented for authorized review only.

### Version correction

The userscript metadata now correctly identifies the project as version 1.0.0 rather than 2.0.0. No functional code changes were introduced by this correction. The UI's abbreviated version label remains v1.0.

### Validation

- Complete supplied source compared against the previously committed source.
- Local JavaScript syntax check not independently verified.
- No live platform, browser integration, or authenticated submission testing performed.

### Limitations

External services, cached data, undocumented application interfaces and player compatibility can affect behavior. State-changing operations are not transactional. See the README for detailed security, privacy and implementation limitations.

This project is independent of Edpuzzle. Review and test only with authorization and synthetic or mock data. Do not use it to interfere with coursework or educational records.
