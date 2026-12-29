// SPDX-License-Identifier: AGPL-3.0-only
// The iOS settings of the capture directory (02-architecture §9.1, E1 F1.2 "Local file store"), called by
// src/capture/protection.ts at every start of the app:
// - excluded from iCloud and device backups: the audio is uploaded, a backup would only hold a second copy;
// - protection class completeUntilFirstUserAuthentication: a capture made on the lock screen (D-067) must be written,
//   and the background uploader must read, while the phone is locked. New files take the class of their directory;
//   files made before (by an older build) are set here too.
import ExpoModulesCore
import Foundation

public class CaptureStorageModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DawwenCaptureStorage")

    Function("protectDirectory") { (uri: URL) throws in
      let manager = FileManager.default
      let protection: [FileAttributeKey: Any] = [
        .protectionKey: FileProtectionType.completeUntilFirstUserAuthentication
      ]
      try manager.setAttributes(protection, ofItemAtPath: uri.path)
      for file in try manager.contentsOfDirectory(at: uri, includingPropertiesForKeys: nil) {
        try manager.setAttributes(protection, ofItemAtPath: file.path)
      }
      var directory = uri
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try directory.setResourceValues(values)
    }
  }
}
