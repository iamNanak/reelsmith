/// Process exit codes, fixed by the CLI contract in docs/decisions/0003-package-apis.md.
public enum ExitCode: Int32, Sendable {
  case ok = 0
  /// stdin/stdout failed, e.g. the reader of our stdout went away (EPIPE). Not in the 0003
  /// contract yet; proposed as an addition.
  case ioFailure = 1
  case badArguments = 2
  case unsupportedOS = 3
  case truncatedFrame = 4
  case visionFailure = 5
}
