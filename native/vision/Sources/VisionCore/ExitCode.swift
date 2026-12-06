/// Process exit codes, fixed by the CLI contract in docs/decisions/0003-package-apis.md.
public enum ExitCode: Int32, Sendable {
  case ok = 0
  case badArguments = 2
  case unsupportedOS = 3
  case truncatedFrame = 4
  case visionFailure = 5
}
