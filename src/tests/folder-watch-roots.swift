import Cocoa

@main struct FolderWatchRootsTest {
 static func main() throws {
  let fm=FileManager.default
  let home=fm.temporaryDirectory.appendingPathComponent("journal-watch-roots-"+UUID().uuidString)
  let valid=home.appendingPathComponent("valid"),missing=home.appendingPathComponent("offline"),file=home.appendingPathComponent("file")
  try fm.createDirectory(at:valid,withIntermediateDirectories:true)
  defer{try? fm.removeItem(at:home)}
  let observer=JournalObserver(server:URL(string:"http://127.0.0.1:1")!,token:"")
  observer.eventSink={_ in}
  let config:[String:Any]=["enabled":true,"activity":false,"bindings":[["path":valid.path],["path":missing.path]]]
  observer.configure(config)
  precondition(observer.lastStatus["watching"]as?Int==1,"missing folder blocked the valid watcher")
  try fm.createDirectory(at:missing,withIntermediateDirectories:true)
  observer.configure(config)
  precondition(observer.lastStatus["watching"]as?Int==2,"returning folder did not rejoin watching")
  try fm.removeItem(at:missing)
  observer.configure(config)
  precondition(observer.lastStatus["watching"]as?Int==1)
  try Data("test".utf8).write(to:file)
  observer.configure(["enabled":true,"activity":false,"bindings":[["path":valid.path],["path":file.path]]])
  precondition(observer.lastStatus["watching"]as?Int==1,"regular file treated as a watched directory")
  observer.stop()
  print("PASS missing roots skipped, valid roots watched, returning roots restored and files excluded")
 }
}
