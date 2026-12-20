# GlowScore Studio
An experimental, local-first browser sequencer built independently for an xLights alternative comparison. This is a prototype, not a replacement for xLights and not production-ready.

## Run
Requires a modern browser and Python 3 for the local static server. From this directory run:
```
python3 -m http.server 8765 --bind 127.0.0.1
```
Open http://127.0.0.1:8765/ in Chrome. The app does not require dependencies or a backend. Stop the server with Ctrl-C. Node.js is only needed for tests: `node test.js` and `node --check app.js`.

## What works
- A sample house, shape models and groups; add, rename, edit geometry/membership, remove and undo in the current session. The preview is illustrative, not a calibrated pixel model.
- Timeline effects (on, pulse, linear fade in/out, chase and audio-driven intensity), with target, start, end, color, speed and optional imported audio track. Select a row and add an effect; select a clip to edit it. Overlapping clips resolve in array order (later clips win).
- Playback with imported audio and a visual playhead. An audio-driven effect can use full-mix, bass, mid or treble energy from the selected track. These are broad overlapping one-pole frequency estimates from the first audio channel, not isolated instruments or vocals. Multiple separately prepared audio files can also be imported; there is no source separation.
- A deterministic rule-based starter plan, explicitly not AI. It replaces effects after confirmation.
- Local browser storage of project metadata and explicit JSON export/open. Media bytes are not saved in the JSON or browser storage; reconnect tracks after reopening. Reference video is local. An experimental manual region sampler creates coarse color clips; it does not automatically detect lights or reconstruct a show.

## Important gaps
No xLights import/export, controller mapping or live output, scheduling, pixel-level rendering, source separation, verified end-to-end AI planning, or automatic video analysis/mimicry. Labeling these as implemented would be misleading. The project format is specific to this prototype. It cannot safely run a physical show. Do not rely on browser storage as a backup; export JSON and keep copies of original show files. User media is not bundled in this repository.

## Reliability and tradeoffs
JSON input is validated and bounded; media is decoded in memory and browser storage may be cleared or hit quota. Undo is a bounded in-memory history and does not survive reload. Playback timing, large shows, browser compatibility, accessibility and crash recovery are not comprehensively tested. A web UI offers portability and easy iteration, but hardware output, durable storage, long-running schedules, media processing and low-latency sync need a carefully designed local service or native companion. A native app could simplify device and file access but has distribution and platform costs. Neither approach is inherently robust without fault testing.

## Tests
`node test.js` exercises project validation, effect boundary and group/target resolution, JSON round-trip and starter-plan generation. Manual Chrome smoke tests used a synthetic three-second WAV: an audio-driven roof effect responded during playback and stopped after audio ended. JSON export/reopen retained metadata and required media reconnection; remove and undo restored a sample model and clip; editing updated its row. These checks are limited and do not establish production reliability or xLights parity.

## Next steps
Specify a versioned project schema and migration strategy, durable media references and recovery; add integration tests and performance budgets; build real pixel models and non-destructive xLights import/export with round-trip fixtures; isolate hardware output with simulation, channel validation and failsafes; design scheduling; introduce consent-aware local stem separation, AI plan validation and video analysis with provenance and review. Test each capability on copies of real shows and compare against documented fixtures before claiming parity.

If an existing locally saved project is unreadable, the app preserves it and offers a raw recovery download. Changes to the fallback project are not saved until explicitly replacing the unreadable value via New or Open. A local-storage read failure also blocks writes. Keep separate exported backups; this is not a substitute for reliable storage.

Timeline clips can be dragged horizontally (0.1-second snap); use the effect inspector for exact timing. Undo and redo are session-only; a new edit clears the redo branch. See DEVELOPMENT.md for tested and untested cases.

Connected audio has a coarse first-channel timeline overview; click its row to seek. This sampled display can miss transients and is not stem separation. Audio must be reconnected after reload.

## Experimental local AI draft
An experimental adapter was tested narrowly with a real model on one Mac: some drafts were rejected and a validated draft followed the brief poorly. It is not reliable. With a compatible Node runtime, run `node server.js` and open `http://127.0.0.1:8768`. It requires a running local Ollama service and an already-installed `qwen2.5:3b` model; this code does not install or pull a model. Without it, the button reports an error and does not modify the project. Project metadata is sent to the loopback server; only duration, target IDs/names and the brief are included in the prompt sent to local Ollama. No audio or video is sent or analyzed. Review the generated list before replacing effects; cancel leaves the project unchanged and replacement can be undone in the current session. Strict validation rejects invalid drafts. It retries once with limited validation feedback, which can increase wait time; transport errors are not retried. Output quality, coverage and broad compatibility remain unproven. This is not a complete AI show planner or production security guarantee. Use only on a trusted local machine.
Run `node planner-test.js` for mock adapter and validation checks. The mock is not AI. See DEVELOPMENT.md for tested and untested cases.

## Manual video region sampler
Import a local reference video, select a model or group, then choose Sample video region. Drag a rectangle over a fixed part of the image and inspect other moments with the slider. The browser samples the average RGB of a 32x32 thumbnail at the midpoint of each one-second interval for the first 60 seconds or the shorter video/show duration. It presents the resulting colors for review before appending effects. Later added clips override overlapping earlier clips; Undo is available for the session. The video is not saved into the project and must be reconnected after reload.
This is a rough manual aid, not AI detection, camera registration, tracking, scene understanding or faithful video mimicry. Background pixels, exposure, compression, motion and color balance affect results; fast changes between samples are missed. No physical light output or calibrated color is provided. Video stays in the browser. A synthetic constant-color test is not evidence of accuracy on a user's house.

### Audio reconnection
Audio is not embedded in project files. Newly imported files are fingerprinted locally with SHA-256 and their filename and hash are saved with track metadata. On reconnect, a same-name file with different content is rejected rather than silently substituted. Legacy tracks without fingerprints require explicit confirmation; ambiguous legacy matches are rejected. Hashes can identify or correlate a known file, so treat exported projects as potentially private. Import requires Web Crypto in a secure context such as localhost. Large audio is read and decoded in memory; this prototype has not been stress-tested.
