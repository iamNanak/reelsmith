import Foundation
import VisionCore

// A closed stdout should surface as an EPIPE write error (exit 1), not kill us silently.
signal(SIGPIPE, SIG_IGN)

let arguments = Array(CommandLine.arguments.dropFirst())
exit(CLI.run(arguments: arguments, environment: .live()).rawValue)
