# Development log

## 2026-12-20 initial independent prototype
- Built a zero-dependency browser UI, a pure scene/validation engine and Node tests. The sample house and geometry are synthetic. No user's house or media was added to the source tree.
- `node --check app.js` and `node test.js` passed locally. Tests cover validation, boundaries, overlapping group/target precedence, JSON round-trip and deterministic starter-plan generation.
- Chrome smoke test: changed a roof effect, played the sequence and observed a moving playhead and varying preview. A locally generated three-second tone was imported; an audio-driven roof responded and the glow ended after the audio. This is qualitative, not a synchronization or latency benchmark.
- Exported JSON, started a new project and reopened it: effect and track metadata returned, while media required reconnection. Removed the sample roof and clip, then undid removal; both returned. Renamed the model and saw the timeline row update.
- Findings: media is memory-only and reload requires reconnection; browser storage is not a durable backup; the house preview is schematic. Rule-based generation is not AI. No controller output, scheduling, interoperability, separation or video analysis is implemented. Further tests and engineering are required before real-show use.

## Frequency-energy drivers
Added selectable full, bass, mid and treble energy to audio-pulse effects. The filters are broad, overlapping approximations at roughly 250 Hz and 4 kHz and use the first channel, not stems or instrument isolation. Multiple effects can use different bands of the same audio. Synthetic 80 Hz, 1 kHz and 8 kHz tones passed relative-energy assertions; past-end returns zero, invalid bands are rejected and scene evaluation forwards the selection. Chrome smoke test: selected bass on an existing audio clip, reconnected the synthetic 440 Hz WAV, saw the roof light during playback and go dark after the three-second file ended. Reload retained the band selection and correctly requested media reconnection. This does not measure live-show timing, large-show performance or real-world separation quality.
