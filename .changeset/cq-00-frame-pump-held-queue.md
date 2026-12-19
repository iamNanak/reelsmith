---
'@reelsmith/platform': patch
---

`spawnFrames` no longer drops bytes when a slow consumer is behind and the child exits. Node
resumes a child's stdout itself on exit (child_process `flushStdio`), overriding the pump's
pause; the pump kept only one held chunk, so the next chunk replaced it and every later frame
came out shifted (a B-roll clip could show a frame from later in the clip). Held output is now
an ordered queue and the stream is paused again, so at most about two read chunks wait in
memory.
