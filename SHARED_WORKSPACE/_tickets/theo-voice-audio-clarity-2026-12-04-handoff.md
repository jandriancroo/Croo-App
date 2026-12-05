<!--
SHARED WORKSPACE — cross-session reference for Jordan + Lovable + Claude.
Convention: dated + attributed entries, STATUS on each item, newest at top, never delete.
-->

# Theo voice audio: speed, clarity, 48 kHz

## [2026-12-04 · Author: Ryan / Grok Bot] STATUS: IN-PROGRESS (web committed; not yet published; iOS Swift edits pending in Xcode)

### Named ship
Jordan said "ship it" Dec 4 2026 ~4:05 PM PT after Theo sounded sped up, muffled and compressed.

### Why
- Speed: sessions asked xAI for output speed 1.2. xAI default (Ara) is 1.0, allowed range 0.7-1.5.
- Clarity: audio ran at 24 kHz and through browser/iOS call-style processing. The stream is raw PCM; there is no transcoding anywhere.

### What changed (commit c89f772bfda209f231180fd17dc4937f0c849cc9, one file)
- src/components/ai/TheoVoiceOverlay.tsx (the in-app Theo screen, web and iPhone WebView): RATE 24000 -> 48000 for input and output, with FALLBACK_RATE 24000 if the browser will not run an AudioContext at 48k; the session rate is rateRef (the real AudioContext rate, so mic samples are labelled correctly). speed 1.2 -> 1.0. getUserMedia autoGainControl false (echoCancellation and noiseSuppression stay true). navigator.audioSession 'play-and-record' unchanged.
- supabase/functions/theo-voice/index.ts NOT changed (model stays grok-voice-latest, floating, never pinned). No edge function deploy needed.

### 48 kHz evidence (live xAI session test, Dec 4 2026 ~4:15 PM PT)
- session.update with audio.input rate 24000, audio.output rate 48000, speed 1.0 -> session.updated confirmed output {audio/pcm, rate 48000, speed 1.0}; 2.54 s of audio at 48k for a short reply.
- Input at 48000 also confirmed in session.updated and a 48k clip of "What were yesterday's total sales at the Hemet store?" was transcribed exactly by grok-transcribe.
- xAI docs list 8000, 16000, 22050, 24000, 32000, 44100, 48000 for both directions.

### Still open
- ios/App/App/TheoCall.swift line ~119: "speed": 1.2 -> 1.0 (keep rate 24000 and .playAndRecord/.voiceChat/[.defaultToSpeaker, .allowBluetooth]; iOS requires .voiceChat for the background call). Xcode only, Mac Studio.
- ios/App/CrooVision/TheoVoice.swift line ~70: "speed": 1.2 -> 1.0. Xcode only.
- Swift changes reach the iPhone App Store app only after an Xcode archive and TestFlight/App Store build.
- Confirm croohq.com data-commit-sha includes c89f772bf after Lovable Publish.
- Heads up when publishing: main also holds unpublished inventory commit 15e45c168 (another session); a Publish takes it live too.
- Listen test on a real iPhone (in-app Theo screen) after publish: confirm natural pace, clearer sound, and that Theo's voice does not echo into the mic. If the mic sounds too quiet with autoGainControl off, revert just that flag.

— Ryan (Grok Bot, tech for Jordan / CrooHQ)
