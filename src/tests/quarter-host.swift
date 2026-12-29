// Isolated equivalent of the menu-bar host, with one synthetic job on stdin.
import Foundation
import JavaScriptCore

let data = FileHandle.standardInput.readDataToEndOfFile()
guard let job = try JSONSerialization.jsonObject(with: data) as? [String: Any],
      let engine = job["engine"] as? String,
      let context = JSContext() else { fatalError("Malformed job") }
context.evaluateScript(engine)
guard context.exception == nil,
      let decision = context.objectForKeyedSubscript("quarterDecision")?.call(withArguments: [job])?.toDictionary(),
      context.exception == nil else { fatalError(String(describing: context.exception)) }
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: decision))
