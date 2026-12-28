import Cocoa
import ScreenCaptureKit
import Carbon.HIToolbox
import Darwin

// Only a local, authenticated process receives the compressed foreground window.
// Keep the session ephemeral and reject redirects, including loopback redirects.
private final class NoVisionRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct VisionPolicy: Decodable, Equatable {
    let enabled: Bool
    let apps: [String]?
    let interval: Int?

    var settleSeconds: Int? = nil
    var exclude: Bool? = nil
    var maxWidth: Int? = nil
    var quality: Int? = nil

    func allows(_ id: String) -> Bool {
        guard enabled, !id.isEmpty, id != Bundle.main.bundleIdentifier else {return false}
        let lower = id.lowercased()
        let protected = ["projectjournal","1password","passwords","keepass","bitwarden","keychain","loginwindow","authenticator","securityagent"]
        guard !protected.contains(where: {lower.contains($0)}) else {return false}
        let listed = apps?.contains(where: {$0.lowercased() == lower}) == true
        return exclude == true ? !listed : listed
    }

    // Window changes debounce from the latest event. The regular timer has
    // already waited a full interval and should not accumulate extra delay.
    func delay(afterChange: Bool, sinceAttempt: TimeInterval) -> TimeInterval {
        max(afterChange ? TimeInterval(settleSeconds ?? 5) : 0, 16 - sinceAttempt)
    }

    static func safeTitle(_ title: String) -> Bool {
        let text = title.lowercased()
        return !["password","passcode","sign in","log in","login","verification","one-time",
                 "incognito","private browsing","temporary chat","api key","apikey","credential",
                 "keychain","secret",".env","密码","登录","验证码","隐私","隐身","无痕","临时聊天","临时对话","密钥"]
            .contains(where: text.contains)
    }

    static func size(_ rect: CGRect, maxWidth: Int = 1440) -> (Int, Int)? {
        guard rect.width >= 480, rect.height >= 320, rect.width <= 16000, rect.height <= 16000 else {return nil}
        let scale = min(2, CGFloat(maxWidth) / rect.width, CGFloat(maxWidth * 2 / 3) / rect.height)
        return (Int(rect.width * scale), Int(rect.height * scale))
    }
}

final class JournalVisionCapture {
    weak var owner: JournalObserver?
    private var poll: Timer?
    private var periodic: Timer?
    private var pending: Timer?
    private var generation = 0
    private var paused = Set<Notification.Name>()
    private var policy: VisionPolicy?
    private var permission: Bool?
    private var accessible: Bool?
    private var lastTry = -Double.infinity
    private var capture: Task<Void, Never>?
    private var pollRequest: URLSessionDataTask?
    private let session: URLSession

    private struct ResourceSnapshot {
        let userMs: Int64
        let systemMs: Int64
        let rssBytes: Int64
    }

    private func resourceSnapshot() -> ResourceSnapshot {
        var usage = rusage()
        getrusage(RUSAGE_SELF, &usage)
        let user = Int64(usage.ru_utime.tv_sec) * 1000 + Int64(usage.ru_utime.tv_usec) / 1000
        let system = Int64(usage.ru_stime.tv_sec) * 1000 + Int64(usage.ru_stime.tv_usec) / 1000
        var info = mach_task_basic_info()
        var count = mach_msg_type_number_t(MemoryLayout<mach_task_basic_info>.size / MemoryLayout<natural_t>.size)
        let taskOK = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(MACH_TASK_BASIC_INFO), $0, &count) == KERN_SUCCESS
            }
        }
        let rss = taskOK ? Int64(info.resident_size) : 0
        return ResourceSnapshot(userMs:user,systemMs:system,rssBytes:rss)
    }

    init() {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.connectionProxyDictionary = [:]
        session = URLSession(configuration:config, delegate:NoVisionRedirect(), delegateQueue:nil)
    }

    deinit { session.invalidateAndCancel() }

    private func request(_ path: String, _ body: [String: Any]? = nil) -> URLRequest? {
        guard let owner = owner, owner.server.host == "127.0.0.1", !owner.token.isEmpty else {return nil}
        var req = URLRequest(url:owner.server.appendingPathComponent("api/auto/vision/" + path))
        req.setValue(owner.token, forHTTPHeaderField:"X-Journal-Token")
        req.timeoutInterval = 5
        if let body = body {
            guard let data = try? JSONSerialization.data(withJSONObject:body) else {return nil}
            req.setValue("application/json",forHTTPHeaderField:"Content-Type")
            req.httpMethod = "POST"
            req.httpBody = data
            req.timeoutInterval = 35
        }
        return req
    }

    func reportPermission(_ granted: Bool) {
        let trusted = AXIsProcessTrusted()
        guard permission != granted || accessible != trusted, let req = request("permission", ["granted":granted,"accessibility":trusted]) else {return}
        accessible = trusted
        permission = granted
        session.dataTask(with:req).resume()
    }

    func start() {
        guard #available(macOS 14.0, *), poll == nil else {return}
        let timer = Timer(timeInterval:15,repeats:true) { [weak self] _ in self?.refresh() }
        poll = timer
        RunLoop.main.add(timer,forMode:.common)
        refresh()
    }

    private func refresh() {
        guard poll != nil, pollRequest == nil, let req = request("native") else {return}
        let epoch = generation
        pollRequest = session.dataTask(with:req) { [weak self] data,response,error in
            let next = (response as? HTTPURLResponse)?.statusCode == 200 && error == nil
                ? data.flatMap { try? JSONDecoder().decode(VisionPolicy.self,from:$0) } : nil
            DispatchQueue.main.async {
                guard let self = self, self.generation == epoch else {return}
                self.pollRequest = nil
                let screen = CGPreflightScreenCaptureAccess()
                if next?.enabled == true { self.reportPermission(screen) }
                let ready = next?.enabled == true && screen && AXIsProcessTrusted()
                self.configure(ready ? next : nil)
            }
        }
        pollRequest?.resume()
    }

    private func configure(_ next: VisionPolicy?) {
        guard next != policy else {return}
        cancelCapture()
        periodic?.invalidate()
        periodic = nil
        policy = next
        guard let next = next else {return}
        let seconds = TimeInterval(max(15,next.interval ?? 180))
        let timer = Timer(timeInterval:seconds,repeats:true) { [weak self] _ in self?.schedule(afterChange:false) }
        periodic = timer
        RunLoop.main.add(timer,forMode:.common)
        schedule()
    }

    func stop() {
        generation += 1
        poll?.invalidate()
        poll = nil
        pollRequest?.cancel()
        pollRequest = nil
        configure(nil)
        paused.removeAll()
        permission = nil
    }

    func pause(_ event: Notification.Name) {
        paused.insert(event)
        cancelCapture()
    }

    func resume(_ event: Notification.Name) {
        switch event {
        case NSWorkspace.didWakeNotification: paused.remove(NSWorkspace.willSleepNotification)
        case NSWorkspace.screensDidWakeNotification: paused.remove(NSWorkspace.screensDidSleepNotification)
        case NSWorkspace.sessionDidBecomeActiveNotification: paused.remove(NSWorkspace.sessionDidResignActiveNotification)
        default: return
        }
        if paused.isEmpty {
            configure(nil)
            refresh()
        }
    }

    private func cancelCapture() {
        pending?.invalidate()
        pending = nil
        capture?.cancel()
    }

    func changed() {
        guard policy != nil else {return}
        pending?.invalidate()
        pending = nil
        capture?.cancel()
        schedule()
    }

    private func schedule(afterChange: Bool = true) {
        guard #available(macOS 14.0, *), pending == nil, paused.isEmpty, let policy = policy,
              let id = NSWorkspace.shared.frontmostApplication?.bundleIdentifier, policy.allows(id) else {return}
        let settle = policy.delay(afterChange:afterChange, sinceAttempt:ProcessInfo.processInfo.systemUptime - lastTry)
        let timer = Timer(timeInterval:settle,repeats:false) { [weak self] _ in
            guard let self = self else {return}
            self.pending = nil
            guard self.capture == nil else {return}
            self.capture = Task { @MainActor [weak self] in
                defer { self?.capture = nil }
                try? await self?.captureForeground()
            }
        }
        pending = timer
        RunLoop.main.add(timer,forMode:.common)
    }

    private struct Target: Equatable {
        let pid: pid_t
        let bundle: String
        let window: CGWindowID
        let title: String
        let frame: CGRect
    }

    // Require AX and the window server to agree. Never fall back to the largest
    // app window, display cropping, or a stale window from an earlier event.
    private func focusedWindow(_ pid: pid_t, _ owner: JournalObserver) -> AXUIElement? {
        let element = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(element, 0.12)
        guard let focused = owner.attribute(element,kAXFocusedWindowAttribute as CFString),
              CFGetTypeID(focused) == AXUIElementGetTypeID() else {return nil}
        let window = focused as! AXUIElement
        AXUIElementSetMessagingTimeout(window, 0.12)
        return window
    }

    private func target() -> Target? {
        guard !Task.isCancelled, paused.isEmpty, let owner = owner, owner.enabled, owner.activityEnabled,
              let app = NSWorkspace.shared.frontmostApplication, let id = app.bundleIdentifier,
              policy?.allows(id) == true, app.isActive, AXIsProcessTrusted(), CGPreflightScreenCaptureAccess(),
              !IsSecureEventInputEnabled(),
              let session = CGSessionCopyCurrentDictionary() as? [String: Any],
              session["kCGSSessionOnConsoleKey"] as? Bool == true,
              session["CGSSessionScreenIsLocked"] as? Bool != true,
              let event = CGEventType(rawValue: UInt32.max),
              CGEventSource.secondsSinceLastEventType(.combinedSessionState,eventType:event) < 60,
              let window = focusedWindow(app.processIdentifier,owner),
              owner.attribute(window,kAXSubroleAttribute as CFString) as? String == kAXStandardWindowSubrole as String,
              owner.attribute(window,kAXModalAttribute as CFString) as? Bool != true,
              let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]],
              let front = list.first(where: { $0[kCGWindowLayer as String] as? Int == 0 }),
              front[kCGWindowOwnerPID as String] as? pid_t == app.processIdentifier,
              let number = front[kCGWindowNumber as String] as? CGWindowID,
              let bounds = front[kCGWindowBounds as String] as? NSDictionary,
              let frame = CGRect(dictionaryRepresentation:bounds),
              VisionPolicy.size(frame) != nil,
              VisionPolicy.safeTitle(front[kCGWindowName as String] as? String ?? "") else {return nil}
        // AXTitle is optional, especially for Electron windows. Identity comes
        // from the focused window and its geometry, never from a title guess.
        let title = owner.attribute(window,kAXTitleAttribute as CFString) as? String ?? ""
        guard VisionPolicy.safeTitle(title) else {return nil}
        var pid: pid_t = 0
        var origin = CGPoint.zero, size = CGSize.zero
        guard AXUIElementGetPid(window,&pid) == .success, pid == app.processIdentifier,
              let pos = owner.attribute(window,kAXPositionAttribute as CFString), CFGetTypeID(pos) == AXValueGetTypeID(),
              let dims = owner.attribute(window,kAXSizeAttribute as CFString), CFGetTypeID(dims) == AXValueGetTypeID(),
              AXValueGetValue(pos as! AXValue,.cgPoint,&origin), AXValueGetValue(dims as! AXValue,.cgSize,&size),
              abs(origin.x - frame.minX) < 2, abs(origin.y - frame.minY) < 2,
              abs(size.width - frame.width) < 2, abs(size.height - frame.height) < 2 else {return nil}
        return Target(pid:pid,bundle:id,window:number,title:title,frame:frame)
    }

    @available(macOS 14.0, *)
    @MainActor private func captureForeground() async throws {
        // Polling alone leaves a privacy window after disabling a particular
        // app. Re-check immediately before requesting its window contents.
        guard let before = target(),
              let req = request("native") else {return}
        let (current, response) = try await session.data(for:req)
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let options = try? JSONDecoder().decode(VisionPolicy.self,from:current),
              options.allows(before.bundle),
              let dims = VisionPolicy.size(before.frame,maxWidth:options.maxWidth ?? 1440),
              target() == before else {return}
        lastTry = ProcessInfo.processInfo.systemUptime
        // A switch-triggered capture starts a new interval for this window.
        periodic?.fireDate = Date(timeIntervalSinceNow:TimeInterval(options.interval ?? 180))
        let content = try await SCShareableContent.excludingDesktopWindows(true,onScreenWindowsOnly:true)
        guard let window = content.windows.first(where: { $0.windowID == before.window }),
              window.isOnScreen, window.windowLayer == 0, window.owningApplication?.processID == before.pid,
              window.owningApplication?.bundleIdentifier == before.bundle,
              VisionPolicy.safeTitle(window.title ?? ""), target() == before else {return}
        let filter = SCContentFilter(desktopIndependentWindow:window)
        let config = SCStreamConfiguration()
        config.width = dims.0
        config.height = dims.1
        config.showsCursor = false
        config.preservesAspectRatio = true
        config.ignoreShadowsSingleWindow = true
        if #available(macOS 14.2, *) {config.includeChildWindows = false}
        let at = ISO8601DateFormatter().string(from:Date())
        let started = ProcessInfo.processInfo.systemUptime
        let resourcesBefore = resourceSnapshot()
        let image = try await SCScreenshotManager.captureImage(contentFilter:filter,configuration:config)
        guard target() == before else {return}
        let quality = options.quality ?? 78
        let payload = await Task.detached(priority:.utility) {
            NSBitmapImageRep(cgImage:image).representation(using:.jpeg,properties:[.compressionFactor:Double(quality)/100])
        }.value
        let resourcesAfter = resourceSnapshot()
        let captureMs = Int(max(0, (ProcessInfo.processInfo.systemUptime - started) * 1000).rounded())
        guard let data = payload, data.count <= 6_000_000, target() == before,
              ProcessInfo.processInfo.systemUptime - lastTry < 5,
              let name = NSWorkspace.shared.frontmostApplication?.localizedName,
              let req = request("frame", [
                "app":before.bundle, "name":name, "at":at, "maxWidth":options.maxWidth ?? 1440,
                "quality":quality, "image":data.base64EncodedString(), "captureMs":captureMs,
                "rssBytes":resourcesAfter.rssBytes,
                "cpuUserMs":max(0,resourcesAfter.userMs-resourcesBefore.userMs),
                "cpuSystemMs":max(0,resourcesAfter.systemMs-resourcesBefore.systemMs)
              ]) else {return}
        _ = try await session.data(for:req)
    }
}
