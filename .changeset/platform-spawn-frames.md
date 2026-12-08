---
'@reelsmith/platform': minor
---

`ProcessRunner.spawnFrames(cmd, { signal, frameBytes, ahead })` runs a child whose stdout is read
on a worker thread (the frame pump) and cut into fixed-size frames, each a fresh transferable
`ArrayBuffer` the consumer may keep. While the main thread's event loop is busy, the child keeps
writing instead of stalling on the ~64 KB pipe buffer. The pump stays at most `ahead` frames
(default 4) ahead of the consumer. Kill escalation (SIGTERM, then SIGKILL after 2 s) and the
`ProcessError` kinds are the same as `spawn()`, decided on the main thread; after an abort the
pump thread is stopped only once the child has exited, or after 5 s, when the child is killed by
pid first. `done()` adds `partialBytes` (> 0 when stdout ended mid-frame). New exported types
`FrameReadOptions`, `FrameReading`, `FrameReadExit`.
