---
'@reelsmith/analyze': patch
---

On Windows, the MODEL_MISSING download hint is a `curl.exe --create-dirs` command with a
backslash path, so it runs in cmd and PowerShell.
