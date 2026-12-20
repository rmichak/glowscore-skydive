# Development log

## 2026-12-20 initial independent prototype
- Built a zero-dependency browser UI, a pure scene/validation engine and Node tests. The sample house and geometry are synthetic. No user's house or media was added to the source tree.
- `node --check app.js` and `node test.js` passed locally. Tests cover validation, boundaries, overlapping group/target precedence, JSON round-trip and deterministic starter-plan generation.
- Chrome smoke test: changed a roof effect, played the sequence and observed a moving playhead and varying preview. A locally generated three-second tone was imported; an audio-driven roof responded and the glow ended after the audio. This is qualitative, not a synchronization or latency benchmark.
- Exported JSON, started a new project and reopened it: effect and track metadata returned, while media required reconnection. Removed the sample roof and clip, then undid removal; both returned. Renamed the model and saw the timeline row update.
- Findings: media is memory-only and reload requires reconnection; browser storage is not a durable backup; the house preview is schematic. Rule-based generation is not AI. No controller output, scheduling, interoperability, separation or video analysis is implemented. Further tests and engineering are required before real-show use.
