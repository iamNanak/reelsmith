# Native helpers

- `vision/` — small Swift helper that runs Apple Vision person segmentation (macOS 12+), called
  from Node as a child process.
- Prebuilt binaries (whisper.cpp, ONNX models, the Vision helper) go in `**/bin/` and are gitignored;
  see `.claude/skills/native-binary-release`.
