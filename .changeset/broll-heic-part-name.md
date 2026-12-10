---
'@reelsmith/encode': patch
---

The HEIC conversion's temporary `.part` file name carries the process id and a random suffix, so
two jobs converting the same new HEIC at once no longer write the same file.
