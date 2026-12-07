---
'@reelsmith/platform': patch
---

`findBinary` works on Windows. It splits PATH on `;` (or a `Path` key), takes drive and UNC
paths, and looks for `<name>.exe`. The Homebrew fallback folders apply only on macOS and Linux.
