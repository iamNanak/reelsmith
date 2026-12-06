---
'@reelsmith/platform': minor
---

New package with the shared process and file adapters: `ProcessRunner` (`createNodeProcessRunner`:
argument arrays only, piped stdio, stderr lines and a 64 KB tail, abort with SIGTERM then SIGKILL),
`WorkFs` (`createNodeWorkFs`: atomic write, `readText` Result, `freeBytes`), `nextFreeName` and
`findBinary`.
