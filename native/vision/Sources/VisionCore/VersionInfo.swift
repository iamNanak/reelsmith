import Foundation

public enum VersionInfo {
  public static let name = "reelsmith-vision"
  public static let version = "0.1.0"
  /// Person segmentation needs macOS 12 (Monterey) or newer.
  public static let minimumMacOSMajor = 12

  public static func isSupported(_ os: OperatingSystemVersion) -> Bool {
    os.majorVersion >= minimumMacOSMajor
  }

  public static func macOSString(_ os: OperatingSystemVersion) -> String {
    "\(os.majorVersion).\(os.minorVersion).\(os.patchVersion)"
  }

  /// `{"macos":"…","name":"reelsmith-vision","version":"x.y.z"}`
  public static func json(os: OperatingSystemVersion) -> String {
    let object = ["name": name, "version": version, "macos": macOSString(os)]
    let data = try! JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
    return String(decoding: data, as: UTF8.self)
  }
}
