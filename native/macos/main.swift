import AppKit
import WebKit
import Foundation

let kRpcPort = 54323
let kAppVersion = (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? "0.0.0"
let kIntroURL = "http://127.0.0.1:54321/renderer/intro/screen.html"
let kBoardURL = "http://127.0.0.1:54321/renderer/index.html?tbport=54321&nointro=1"


func shellLog(_ message: String) {
    let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!.appendingPathComponent("ARGON")
    try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
    let url = base.appendingPathComponent("akra-shell.log")
    let line = ISO8601DateFormatter().string(from: Date()) + " " + message + "\n"
    if let data = line.data(using: .utf8) {
        if let handle = try? FileHandle(forWritingTo: url) {
            handle.seekToEndOfFile(); handle.write(data); try? handle.close()
        } else { try? data.write(to: url) }
    }
    NSLog("%@", message)
}

func jsString(_ value: String) -> String {
    let data = try? JSONSerialization.data(withJSONObject: [value], options: [])
    guard let data, let arr = String(data: data, encoding: .utf8), arr.count >= 2 else { return "\"\"" }
    return String(arr.dropFirst().dropLast())
}

final class EventStream: NSObject, URLSessionDataDelegate {
    var task: URLSessionDataTask?
    var onEvent: ((String, String) -> Void)?
    private var buffer = Data()
    private var session: URLSession?
    private var stopped = false

    func start() {
        guard let url = URL(string: "http://127.0.0.1:\(kRpcPort)/events") else { return }
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 3600
        config.timeoutIntervalForResource = 0
        let s = URLSession(configuration: config, delegate: self, delegateQueue: nil)
        session = s
        task = s.dataTask(with: url)
        task?.resume()
    }

    func stop() {
        stopped = true
        task?.cancel()
        session?.invalidateAndCancel()
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        buffer.append(data)
        while let range = buffer.range(of: Data("\n".utf8)) {
            let lineData = buffer.subdata(in: buffer.startIndex..<range.lowerBound)
            buffer.removeSubrange(buffer.startIndex..<range.upperBound)
            guard let line = String(data: lineData, encoding: .utf8) else { continue }
            guard line.hasPrefix("data: ") else { continue }
            let json = String(line.dropFirst(6))
            guard let obj = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any],
                  let channel = obj["channel"] as? String else { continue }
            let payloadData = try? JSONSerialization.data(withJSONObject: obj["payload"] ?? NSNull(), options: [.fragmentsAllowed])
            let payload = payloadData.flatMap { String(data: $0, encoding: .utf8) } ?? "null"
            onEvent?(channel, payload)
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard !stopped else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
            guard let self, !self.stopped else { return }
            self.session?.invalidateAndCancel()
            self.buffer.removeAll()
            self.start()
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    var signalSources: [DispatchSourceSignal] = []
    var window: NSWindow!
    var webView: WKWebView!
    var statusItem: NSStatusItem?
    var sidecar: Process?
    var terminating = false
    var sse: EventStream?
    var healthTimer: Timer?
    var initialLoadStarted = false
    var localOriginURL: URL?
    var lastEvalStamp: Date?

    // MARK: paths

    var resourcesRoot: URL {
        if let dev = ProcessInfo.processInfo.environment["AKRA_DEV_ROOT"] {
            return URL(fileURLWithPath: dev)
        }
        return Bundle.main.resourceURL ?? URL(fileURLWithPath: "/Applications/AKRA.app/Contents/Resources")
    }

    var appRoot: URL {
        if ProcessInfo.processInfo.environment["AKRA_DEV_ROOT"] != nil {
            return resourcesRoot
        }
        return resourcesRoot.appendingPathComponent("app")
    }

    var userDataDir: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let dir = base.appendingPathComponent("ARGON")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    var nodeBinary: String {
        let env = ProcessInfo.processInfo.environment["AKRA_NODE_BIN"]
        if let env, FileManager.default.isExecutableFile(atPath: env) { return env }
        let bundled = resourcesRoot.appendingPathComponent("node").path
        if FileManager.default.isExecutableFile(atPath: bundled) { return bundled }
        for candidate in ["/opt/homebrew/bin/node", "/usr/local/bin/node"] {
            if FileManager.default.isExecutableFile(atPath: candidate) { return candidate }
        }
        return "/usr/bin/env"
    }

    // MARK: lifecycle

    func applicationDidFinishLaunching(_ notification: Notification) {
        shellLog("[AKRA] didFinishLaunching appRoot=\(appRoot.path) resources=\(resourcesRoot.path) node=\(nodeBinary)")
        NSApp.setActivationPolicy(.regular)
        buildMenu()
        buildTray()
        reapStaleProcesses()
        installSignalHandlers()
        startSidecar()
        createMainWindow()
        NSApp.activate(ignoringOtherApps: true)
        waitForSidecarThenLoad()
        if ProcessInfo.processInfo.environment["AKRA_DEBUG_EVAL"] == "1" { startEvalWatcher() }
        shellLog("[AKRA] ready")
    }

    // Keep the app and its dock icon alive when the board is closed, so
    // popped-out widget windows and ARGON keep working on their own.
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    func applicationWillTerminate(_ notification: Notification) {
        terminating = true
        healthTimer?.invalidate()
        sse?.stop()
        stopSidecar()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if window == nil || !window.isVisible {
            window?.makeKeyAndOrderFront(nil)
        } else if window.isMiniaturized {
            window.deminiaturize(nil)
            window.makeKeyAndOrderFront(nil)
        }
        NSApp.activate(ignoringOtherApps: true)
        return true
    }

    // Quitting from the Dock, Activity Monitor or a shell signal must run
    // applicationWillTerminate so the sidecar and its Python/Bun services are
    // stopped. Without this a SIGTERM killed the shell and orphaned them.
    func installSignalHandlers() {
        for sig in [SIGTERM, SIGINT, SIGHUP] {
            signal(sig, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            source.setEventHandler { NSApp.terminate(nil) }
            source.resume()
            signalSources.append(source)
        }
    }

    // One AKRA at a time, and no sidecars left behind by an earlier copy.
    // Old service hosts and the Python/Bun services they launched used to
    // survive a crash or a force-quit and kept using memory and CPU forever.
    func reapStaleProcesses() {
        let me = ProcessInfo.processInfo.processIdentifier
        let bundleId = Bundle.main.bundleIdentifier ?? "com.argon.app"
        for app in NSRunningApplication.runningApplications(withBundleIdentifier: bundleId) where app.processIdentifier != me {
            app.terminate()
        }
        usleep(350_000)
        let patterns = [
            "Contents/Resources/app/service-host.js",
            "Contents/Resources/app/vendor/openmausbot/dist-server/desktop-entry.mjs",
            "ARGON/comfyui-runtime/venv/bin/python",
            "ARGON/services/voicebox/",
            "ARGON/services/hyperframes",
            "ARGON/services/openwhispr",
        ]
        for pattern in patterns {
            let task = Process()
            task.executableURL = URL(fileURLWithPath: "/usr/bin/pkill")
            task.arguments = ["-9", "-f", pattern]
            task.standardOutput = FileHandle.nullDevice
            task.standardError = FileHandle.nullDevice
            try? task.run()
            task.waitUntilExit()
        }
    }

    // MARK: sidecar

    func startSidecar() {
        let hostScript = appRoot.appendingPathComponent("service-host.js").path
        guard FileManager.default.fileExists(atPath: hostScript) else {
            shellLog("[AKRA] sidecar script missing at \(hostScript)")
            return
        }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: nodeBinary)
        process.arguments = [hostScript]
        var env = ProcessInfo.processInfo.environment
        env["AKRA_APP_DIR"] = appRoot.path
        env["AKRA_RESOURCES_PATH"] = resourcesRoot.path
        env["AKRA_HOST_PORT"] = String(kRpcPort)
        env["AKRA_USER_DATA"] = userDataDir.path
        env["AKRA_PACKAGED"] = ProcessInfo.processInfo.environment["AKRA_DEV_ROOT"] == nil ? "1" : "0"
        env["AKRA_VERSION"] = kAppVersion
        env["NODE_ENV"] = "production"
        process.environment = env
        let logURL = userDataDir.appendingPathComponent("akra-stack.log")
        if !FileManager.default.fileExists(atPath: logURL.path) { FileManager.default.createFile(atPath: logURL.path, contents: nil) }
        if let handle = try? FileHandle(forWritingTo: logURL) {
            handle.seekToEndOfFile()
            process.standardOutput = handle
            process.standardError = handle
        }
        process.terminationHandler = { [weak self] proc in
            DispatchQueue.main.async {
                guard let self, !self.terminating else { return }
                shellLog("[AKRA] sidecar exited (\(proc.terminationStatus)); restarting")
                self.sidecar = nil
                self.sse?.stop()
                self.sse = nil
                DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
                    guard !self.terminating else { return }
                    self.startSidecar()
                    self.connectEvents()
                }
            }
        }
        do {
            try process.run()
            sidecar = process
        } catch {
            shellLog("[AKRA] sidecar launch failed: \(error)")
        }
    }

    func stopSidecar() {
        guard let process = sidecar else { return }
        sidecar = nil
        if process.isRunning {
            process.terminate()
            let deadline = Date().addingTimeInterval(3.0)
            while process.isRunning && Date() < deadline { usleep(50_000) }
            if process.isRunning { kill(process.processIdentifier, SIGKILL) }
        }
    }

    func connectEvents() {
        if sse != nil { return }
        let stream = EventStream()
        stream.onEvent = { [weak self] channel, payload in
            DispatchQueue.main.async {
                guard let self, let webView = self.webView else { return }
                let js = "window.__akraDispatch(\(jsString(channel)), \(jsString(payload)));"
                webView.evaluateJavaScript(js, completionHandler: nil)
            }
        }
        sse = stream
        stream.start()
    }

    func waitForSidecarThenLoad() {
        var attempts = 0
        healthTimer?.invalidate()
        let check: () -> Void = { [weak self] in
            guard let self, let url = URL(string: "http://127.0.0.1:\(kRpcPort)/health") else { return }
            attempts += 1
            var req = URLRequest(url: url)
            req.timeoutInterval = 1.0
            URLSession.shared.dataTask(with: req) { data, _, _ in
                if data != nil {
                    DispatchQueue.main.async {
                        self.healthTimer?.invalidate()
                        self.healthTimer = nil
                        guard !self.initialLoadStarted else { return }
                        self.initialLoadStarted = true
                        shellLog("[AKRA] sidecar healthy")
                        self.connectEvents()
                        // Load intro first, then board after intro auto-dismisses
                        self.loadIntro()
                        // The intro auto-dismisses after ~9 seconds (AUTO_DISMISS_MS = 9000 in index.tsx)
                        // We give it time to show and dismiss, then load the board
                        DispatchQueue.main.asyncAfter(deadline: .now() + 10.0) {
                            self.loadBoard()
                        }
                    }
                }
            }.resume()
        }
        let timer = Timer(timeInterval: 0.4, repeats: true) { _ in
            if attempts == 1 { shellLog("[AKRA] waiting for sidecar") }
            if attempts < 120 { check() } else {
                DispatchQueue.main.async {
                    self.healthTimer?.invalidate()
                    guard !self.initialLoadStarted else { return }
                    self.initialLoadStarted = true
                    self.loadIntro()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 10.0) {
                        self.loadBoard()
                    }
                }
            }
        }
        healthTimer = timer
        RunLoop.main.add(timer, forMode: .common)
        check()
    }


    func startEvalWatcher() {
        let file = userDataDir.appendingPathComponent("akra-eval.js")
        lastEvalStamp = (try? FileManager.default.attributesOfItem(atPath: file.path)[.modificationDate]) as? Date
        Timer.scheduledTimer(withTimeInterval: 0.4, repeats: true) { [weak self] _ in
            guard let self else { return }
            guard let attrs = try? FileManager.default.attributesOfItem(atPath: file.path),
                  let stamp = attrs[.modificationDate] as? Date, stamp != self.lastEvalStamp else { return }
            self.lastEvalStamp = stamp
            guard let js = try? String(contentsOf: file, encoding: .utf8) else { return }
            self.webView?.evaluateJavaScript(js) { result, error in
                shellLog("[AKRA:eval] \(result ?? "nil") err=\(error?.localizedDescription ?? "none")")
            }
        }
    }

    func loadIntro() {
        guard let url = URL(string: kIntroURL) else { return }
        shellLog("[AKRA] loadIntro \(kIntroURL)")
        // Black behind the intro: no light flash before the page paints.
        window?.backgroundColor = .black
        if #available(macOS 12.0, *) { webView?.underPageBackgroundColor = .black }
        webView.load(URLRequest(url: url))
    }

    func loadBoard() {
        guard let url = URL(string: kBoardURL) else { return }
        shellLog("[AKRA] loadBoard \(kBoardURL)")
        window?.backgroundColor = NSColor(calibratedRed: 0.949, green: 0.929, blue: 0.890, alpha: 1)
        if #available(macOS 12.0, *) { webView?.underPageBackgroundColor = .white }
        webView.load(URLRequest(url: url))
    }

    // MARK: menus and tray

    func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem()
        main.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About AKRA", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(withTitle: "Check for Updates…", action: #selector(checkForUpdatesFromMenu), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Hide AKRA", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Quit AKRA", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu

        let editItem = NSMenuItem()
        main.addItem(editItem)
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu

        let viewItem = NSMenuItem()
        main.addItem(viewItem)
        let viewMenu = NSMenu(title: "View")
        viewMenu.addItem(withTitle: "Reload Board", action: #selector(reloadBoard), keyEquivalent: "r")
        let dev = viewMenu.addItem(withTitle: "Toggle Web Inspector", action: #selector(toggleInspector), keyEquivalent: "i")
        dev.keyEquivalentModifierMask = [.command, .option]
        viewItem.submenu = viewMenu

        let windowItem = NSMenuItem()
        main.addItem(windowItem)
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windowMenu.addItem(NSMenuItem.separator())
        windowMenu.addItem(withTitle: "Bring All to Front", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
        windowItem.submenu = windowMenu
        NSApp.windowsMenu = windowMenu
        NSApp.mainMenu = main
    }

    func buildTray() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let button = item.button {
            let trayPath = resourcesRoot.appendingPathComponent("assets/trayTemplate.png").path
            if let img = NSImage(contentsOfFile: trayPath) {
                img.isTemplate = true
                button.image = img
            } else {
                button.title = "A"
            }
        }
        let menu = NSMenu()
        menu.addItem(withTitle: "Show AKRA", action: #selector(showMain), keyEquivalent: "")
        menu.addItem(NSMenuItem.separator())
        menu.addItem(withTitle: "Quit AKRA", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")
        item.menu = menu
        statusItem = item
    }

    @objc func showMain() { window?.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) }
    @objc func checkForUpdatesFromMenu() {
        showMain()
        let js = "(function(){try{if(typeof window.__akraCheckUpdates==='function'){window.__akraCheckUpdates();return;}if(window.electronAPI&&window.electronAPI.invoke){window.electronAPI.invoke('update:check',{force:true});}}catch(_){}})()"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }
    @objc func reloadBoard() { webView?.reload() }
    @objc func toggleInspector() {
        guard let webView else { return }
        if #available(macOS 13.4, *) {
            webView.isInspectable = !webView.isInspectable
        }
        if webView.isInspectable { webView.evaluateJavaScript("void 0") }
    }

    // MARK: main window


    func boardStateImportScript() -> String? {
        let file = userDataDir.appendingPathComponent("board-state.json")
        guard let data = try? Data(contentsOf: file),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let keys = obj["keys"] as? [String: String] else { return nil }
        guard let keysData = try? JSONSerialization.data(withJSONObject: keys, options: []),
              let keysJSON = String(data: keysData, encoding: .utf8) else { return nil }
        return "(function(){try{if(location.origin!=='http://127.0.0.1:54321')return;if(localStorage.getItem('__akra_imported_board_state')==='1')return;var keys=\(keysJSON);Object.keys(keys).forEach(function(k){try{localStorage.setItem(k,keys[k]);}catch(_){}});localStorage.setItem('__akra_imported_board_state','1');}catch(_){}})();"
    }

    func createMainWindow() {
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let width = min(1400, max(600, screen.width - 64))
        let height = min(900, max(500, screen.height - 64))
        let frame = NSRect(x: screen.midX - width / 2, y: screen.midY - height / 2, width: width, height: height)
        // Standard window with visible title bar for intro; we'll keep the frame visible
        window = NSWindow(contentRect: frame, styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "AKRA"
        window.titleVisibility = .visible
        window.titlebarAppearsTransparent = false
        window.isMovableByWindowBackground = false
        window.minSize = NSSize(width: 1000, height: 700)
        window.backgroundColor = NSColor(calibratedRed: 0.949, green: 0.929, blue: 0.890, alpha: 1)
        window.delegate = self
        window.acceptsMouseMovedEvents = true
        if let close = window.standardWindowButton(.closeButton), let mini = window.standardWindowButton(.miniaturizeButton), let zoom = window.standardWindowButton(.zoomButton), let box = close.superview {
            let y = box.bounds.height - 20 - close.frame.height
            for b in [close, mini, zoom] { b.setFrameOrigin(NSPoint(x: b.frame.origin.x, y: y)) }
        }

        let config = WKWebViewConfiguration()
        config.websiteDataStore = WKWebsiteDataStore.default()
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let ucc = WKUserContentController()
        ucc.add(self, name: "akra")
        ucc.addUserScript(WKUserScript(source: shimJS, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        if let importScript = boardStateImportScript() {
            ucc.addUserScript(WKUserScript(source: importScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            shellLog("[AKRA] board state import script installed")
        }
        config.userContentController = ucc
        let web = WKWebView(frame: window.contentView!.bounds, configuration: config)
        web.autoresizingMask = [.width, .height]
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = false
        if #available(macOS 13.4, *) { web.isInspectable = false }
        webView = web
        window.contentView?.addSubview(web)
        window.makeKeyAndOrderFront(nil)
        window.orderFrontRegardless()
    }

    // MARK: WKScriptMessageHandler

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "akra", let body = message.body as? [String: Any] else { return }
        let type = body["type"] as? String ?? "invoke"
        let channel = body["channel"] as? String ?? ""
        let args = body["args"] as? [Any] ?? []
        if type == "log" { shellLog("[AKRA:renderer] \(channel) \(args)"); return }
        if type == "invoke" || type == "send" {
            let id = body["id"] as? String ?? ""
            rpcCall(id: id, channel: channel, args: args, respond: type == "invoke", target: message.webView)
        }
    }

    func jsonLiteral(_ value: Any) -> String {
        guard JSONSerialization.isValidJSONObject(value) || value is [Any] || value is String || value is Bool || value is NSNumber || value is NSNull,
              let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]),
              let text = String(data: data, encoding: .utf8) else { return "null" }
        return text
    }

    func rpcCall(id: String, channel: String, args: [Any], respond: Bool, target: WKWebView?) {
        guard let url = URL(string: "http://127.0.0.1:\(kRpcPort)/rpc") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 120
        let payload: [String: Any] = ["channel": channel, "args": args]
        guard let body = try? JSONSerialization.data(withJSONObject: payload, options: [.fragmentsAllowed]) else { return }
        req.httpBody = body
        let replyView = target ?? self.webView
        URLSession.shared.dataTask(with: req) { [weak self, weak replyView] data, _, error in
            guard let self else { return }
            var resp: [String: Any]
            if let data, let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                resp = ["ok": obj["ok"] as? Bool ?? false, "result": obj["result"] ?? NSNull(), "error": obj["error"] ?? NSNull()]
            } else {
                resp = ["ok": false, "result": NSNull(), "error": error?.localizedDescription ?? "sidecar unavailable"]
            }
            guard respond else { return }
            let lit = jsString(self.jsonLiteral(resp))
            DispatchQueue.main.async {
                let js = "window.__akraResolve(\(jsString(id)), JSON.parse(\(lit)));"
                replyView?.evaluateJavaScript(js, completionHandler: nil)
            }
        }.resume()
    }

    // MARK: WKUIDelegate / navigation

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = "AKRA"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.runModal()
        completionHandler()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = "AKRA"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        completionHandler(alert.runModal() == .alertFirstButtonReturn)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = NSAlert()
        alert.messageText = "AKRA"
        alert.informativeText = prompt
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        field.stringValue = defaultText ?? ""
        alert.accessoryView = field
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        let result = alert.runModal()
        completionHandler(result == .alertFirstButtonReturn ? field.stringValue : nil)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = navigationAction.request.url else { return nil }
        if url.scheme == "http" || url.scheme == "https" {
            if let host = url.host, host == "127.0.0.1" || host == "localhost" {
                if navigationAction.targetFrame == nil || (navigationAction.targetFrame?.isMainFrame == false) {
                    // Local app windows (OpenMausBot UI, FreeLLMAPI, settings) open as an AKRA child window.
                    openChildWindow(url: url)
                    return nil
                }
            } else {
                NSWorkspace.shared.open(url)
                return nil
            }
        }
        NSWorkspace.shared.open(url)
        return nil
    }

    // One window per popped-out widget or app. Opening the same one again
    // focuses the existing window instead of creating a second copy.
    func popoutId(from url: URL) -> String? {
        guard url.path.hasSuffix("/renderer/popout.html") else { return nil }
        let comps = URLComponents(url: url, resolvingAgainstBaseURL: false)
        return comps?.queryItems?.first(where: { $0.name == "id" })?.value
    }

    func childWindowKey(for url: URL) -> String {
        if let id = popoutId(from: url), !id.isEmpty { return "popout:" + id }
        return "url:" + url.absoluteString
    }

    func openChildWindow(url: URL) {
        let key = childWindowKey(for: url)
        if let existing = childWindows.first(where: { childWindowKeys[ObjectIdentifier($0)] == key }) {
            if existing.isMiniaturized { existing.deminiaturize(nil) }
            existing.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            shellLog("[AKRA] focus existing child window key=\(key) title=\(existing.title)")
            return
        }
        let popout = popoutId(from: url)
        let isPopout = popout != nil
        let isArgon = popout == "rakazo"
        let size = isArgon ? NSSize(width: 1220, height: 820) : (isPopout ? NSSize(width: 760, height: 700) : NSSize(width: 1100, height: 760))
        let w = NSWindow(contentRect: NSRect(origin: .zero, size: size), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        w.title = isArgon ? "ARGON" : (url.host == "127.0.0.1" && url.port == 5199 ? "OpenMausBot" : "AKRA")
        if isPopout {
            w.minSize = isArgon ? NSSize(width: 720, height: 520) : NSSize(width: 360, height: 360)
        }
        w.delegate = self
        w.isReleasedWhenClosed = false
        // Popped-out windows remember their size and position like a normal
        // Mac app; the first open is centred.
        let restored = isPopout && w.setFrameAutosaveName("AKRA-popout-" + (popout ?? "widget"))
        if !restored { w.center() }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = WKWebsiteDataStore.default()
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let ucc = WKUserContentController()
        ucc.add(self, name: "akra")
        ucc.addUserScript(WKUserScript(source: shimJS, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        config.userContentController = ucc
        let web = WKWebView(frame: w.contentView!.bounds, configuration: config)
        web.autoresizingMask = [.width, .height]
        web.uiDelegate = self
        web.navigationDelegate = self
        w.contentView?.addSubview(web)
        let observer = web.observe(\.title, options: [.new]) { [weak w] _, change in
            guard let title = change.newValue as? String, !title.isEmpty else { return }
            DispatchQueue.main.async { w?.title = title }
        }
        titleObservers[ObjectIdentifier(w)] = observer
        childWindows.append(w)
        childWindowKeys[ObjectIdentifier(w)] = key
        shellLog("[AKRA] open child window key=\(key) title=\(w.title) size=\(Int(w.frame.width))x\(Int(w.frame.height))")
        web.load(URLRequest(url: url))
        w.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }
    var childWindows: [NSWindow] = []
    var childWindowKeys: [ObjectIdentifier: String] = [:]
    var titleObservers: [ObjectIdentifier: NSKeyValueObservation] = [:]

    func windowWillClose(_ notification: Notification) {
        guard let closed = notification.object as? NSWindow else { return }
        if closed === window {
            // Closing the board must not quit the app or close its popped-out
            // widgets; the dock icon brings the board back.
            shellLog("[AKRA] main window closed; child windows=\(childWindows.count)")
            return
        }
        childWindows.removeAll { $0 === closed }
        childWindowKeys.removeValue(forKey: ObjectIdentifier(closed))
        titleObservers.removeValue(forKey: ObjectIdentifier(closed))
        shellLog("[AKRA] child window closed; child windows=\(childWindows.count)")
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = navigationAction.request.url, let scheme = url.scheme?.lowercased(), ["http", "https", "about", "blob", "data"].contains(scheme) {
            if scheme == "http" || scheme == "https", let host = url.host, host != "127.0.0.1" && host != "localhost", navigationAction.navigationType == .linkActivated {
                NSWorkspace.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
            return
        }
        if let url = navigationAction.request.url, ["mailto", "tel"].contains(url.scheme?.lowercased() ?? "") {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.prompt)
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.begin { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let report = "JSON.stringify({title:document.title,url:location.href,ready:document.readyState,len:document.body?document.body.innerText.length:-1,head:document.body?document.body.innerText.slice(0,200):'',widgets:document.querySelectorAll('[data-widget-id]').length,iframeWidgets:document.querySelectorAll('.widget-shell,.widget-card,.board-widget').length,lsKeys:Object.keys(localStorage).length,imported:localStorage.getItem('__akra_imported_board_state'),api:typeof window.electronAPI,root:!!document.getElementById('akra-root')})"
        webView.evaluateJavaScript(report) { result, error in
            shellLog("[AKRA] didFinish \(result ?? "nil") err=\(error?.localizedDescription ?? "none")")
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        shellLog("[AKRA] navigation failed: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        shellLog("[AKRA] provisional navigation failed: \(error.localizedDescription)")
    }
}

let shim = """
(function () {
  if (window.electronAPI) return;
  var pending = {};
  var listeners = {};
  var nextId = 1;
  function post(msg) { try { window.webkit.messageHandlers.akra.postMessage(msg); } catch (_) {} }
  function call(channel, args) {
    return new Promise(function (resolve, reject) {
      var id = 'r' + (nextId++);
      pending[id] = { resolve: resolve, reject: reject };
      post({ type: 'invoke', id: id, channel: channel, args: args });
    });
  }
  window.__akraResolve = function (id, resp) {
    var p = pending[id]; if (!p) return; delete pending[id];
    if (resp && resp.ok) p.resolve(resp.result);
    else p.reject(new Error(resp && resp.error ? resp.error : 'IPC failed'));
  };
  window.__akraDispatch = function (channel, payloadJson) {
    var payload;
    try { payload = typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson; } catch (_) { payload = payloadJson; }
    var list = listeners[channel] || [];
    list.slice().forEach(function (fn) { try { fn(payload); } catch (e) { console.error('[akra] listener error', channel, e); } });
  };
  function on(channel, cb) {
    if (typeof cb !== 'function') return function () {};
    if (!listeners[channel]) listeners[channel] = [];
    listeners[channel].push(cb);
    return function () { listeners[channel] = (listeners[channel] || []).filter(function (f) { return f !== cb; }); };
  }
  function send(channel, args) { post({ type: 'send', channel: channel, args: args }); }
  function invoke(channel) { return call(channel, Array.prototype.slice.call(arguments, 1)); }
  var api = {
    vault: {
      get: function (k, o) { return call('vault:get', [k, o]); },
      set: function (k, v, o) { return call('vault:set', [k, v, o]); },
      delete: function (k) { return call('vault:delete', [k]); },
      list: function (p) { return call('vault:list', [p]); },
      unlock: function () { return call('vault:unlock', []); },
      lock: function () { return call('vault:lock', []); },
      rotateMcpToken: function () { return call('vault:rotate-mcp-token', []); },
      getConfig: function () { return call('vault:get-config', []); },
      setConfig: function (c) { return call('vault:set-config', [c]); },
      migrateToInfisical: function (c) { return call('vault:migrate-to-infisical', [c]); },
      migrateToLocal: function () { return call('vault:migrate-to-local', []); }
    },
    supabase: {
      signInOAuth: function (p) { return call('supabase:sign-in-oauth', [p]); },
      signInLocal: function (i) { return call('supabase:sign-in-local', [i]); },
      signOut: function () { return call('supabase:sign-out', []); },
      uploadBoard: function () { return call('supabase:upload-board', Array.prototype.slice.call(arguments)); },
      downloadBoard: function (b) { return call('supabase:download-board', [b]); },
      listBoards: function () { return call('supabase:list-boards', []); },
      deleteBoard: function (b) { return call('supabase:delete-board', [b]); },
      createShare: function (b, o) { return call('supabase:create-share', [b, o]); },
      listShares: function (b) { return call('supabase:list-shares', [b]); },
      revokeShare: function (s) { return call('supabase:revoke-share', [s]); },
      getSubscription: function () { return call('supabase:get-subscription', []); },
      registerDevice: function (d) { return call('supabase:register-device', [d]); },
      listDevices: function () { return call('supabase:list-devices', []); },
      revokeDevice: function (d) { return call('supabase:revoke-device', [d]); },
      getAuditLog: function (l) { return call('supabase:get-audit-log', [l]); },
      uploadAsset: function () { return call('supabase:upload-asset', Array.prototype.slice.call(arguments)); },
      downloadAsset: function (a, d) { return call('supabase:download-asset', [a, d]); }
    },
    agentPermissions: {
      get: function () { return call('agent-permissions:get', []); },
      setTool: function (t, e) { return call('agent-permissions:set-tool', [t, e]); },
      setApprovalMode: function (m) { return call('agent-permissions:set-approval-mode', [m]); },
      requestApproval: function (a, t, d) { return call('agent-permissions:request-approval', [a, t, d]); },
      respondApproval: function (r, a) { return call('agent-permissions:respond-approval', [r, a]); }
    },
    plan: {
      check: function (f) { return call('plan:check', [f]); },
      getLimits: function () { return call('plan:get-limits', []); }
    },
    sounds: {
      play: function (n, o) { return call('sounds:play', [n, o]); },
      setVolumes: function (a, b) { return call('sounds:set-volumes', [a, b]); }
    },
    theme: {
      set: function (t) { return call('theme:set', [t]); },
      setCanvasBg: function (b) { return call('theme:set-canvas-bg', [b]); }
    },
    owIpcRequest: function (payload) { return call('ow-ipc:call', [payload]); },
    dialog: {
      promptSync: function (message, defaultValue) {
        try { return window.prompt(message == null ? '' : String(message), defaultValue == null ? '' : String(defaultValue)); } catch (_) { return null; }
      }
    },
    onBoardRpc: function (cb) { return on('board:rpc', cb); },
    respondBoardRpc: function (message) { send('board:rpc:result', [message]); },
    invoke: invoke,
    getPathForFile: function (file) { try { return (file && file.path) || ''; } catch (_) { return ''; } },
    on: on,
    send: function (channel) { send(channel, Array.prototype.slice.call(arguments, 1)); },
    platform: 'darwin',
    isMac: true,
    appVersion: '\(kAppVersion)'
  };
  window.electronAPI = api;
  window.safeStorage = {
    encryptString: function (s) { return call('safe-storage:encrypt', [s]); },
    decryptString: function (s) { return call('safe-storage:decrypt', [s]); }
  };
  window.promptDialog = { submit: function (p) { send('dialog:prompt-result', [p]); } };
  window.addEventListener('error', function (e) { post({ type: 'log', channel: 'window.error', args: [String(e.message) + ' @ ' + String(e.filename) + ':' + String(e.lineno)] }); });
  window.addEventListener('unhandledrejection', function (e) { post({ type: 'log', channel: 'unhandledrejection', args: [String(e.reason && (e.reason.stack || e.reason.message || e.reason))] }); });
  var origError = console.error.bind(console);
  console.error = function () { try { post({ type: 'log', channel: 'console.error', args: Array.prototype.map.call(arguments, function (a) { return String(a && (a.stack || a.message) || a); }) }); } catch (_) {} origError.apply(null, arguments); };
})();
"""

var shimJS: String { shim }

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
