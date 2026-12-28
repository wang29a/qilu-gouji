#if os(macOS)
    import AppKit

    final class TableView: NSView {
        let game = Controller()
        override var isFlipped: Bool { true }
        override var acceptsFirstResponder: Bool { true }
        override func layout() {
            super.layout()
            game.repaint = { [weak self] in self?.needsDisplay = true }
            game.layout(bounds.size)
        }
        override func draw(_ dirtyRect: NSRect) {
            game.draw(NSGraphicsContext.current!.cgContext)
        }
        override func mouseDown(with e: NSEvent) { game.send("down", convert(e.locationInWindow, from: nil)) }
        override func mouseDragged(with e: NSEvent) { game.send("drag", convert(e.locationInWindow, from: nil)) }
        override func mouseUp(with e: NSEvent) { game.send("up", convert(e.locationInWindow, from: nil)) }
        override func keyDown(with e: NSEvent) {
            guard !e.isARepeat, e.modifierFlags.intersection([.command, .control, .option]).isEmpty else {
                super.keyDown(with: e)
                return
            }
            let code =
                e.keyCode == 53
                ? "escape"
                : [36, 76].contains(e.keyCode) ? "enter" : e.charactersIgnoringModifiers?.lowercased() ?? ""
            if ["escape", "enter", "z", "g", "h", "p", "m"].contains(code) {
                game.send("key:" + code)
            } else {
                super.keyDown(with: e)
            }
        }
    }

    @main
    final class Application: NSObject, NSApplicationDelegate {
        private var window: NSWindow!
        static func main() {
            let app = NSApplication.shared
            let delegate = Application()
            app.delegate = delegate
            app.setActivationPolicy(.regular)
            withExtendedLifetime(delegate) { app.run() }
        }
        func applicationDidFinishLaunching(_ notification: Notification) {
            let menu = NSMenu()
            let item = NSMenuItem()
            menu.addItem(item)
            item.submenu = NSMenu()
            item.submenu?.addItem(
                withTitle: "退出齐鲁够级", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
            NSApp.mainMenu = menu
            let size = NSScreen.main?.visibleFrame.size ?? CGSize(width: 1280, height: 800)
            let rect = NSRect(x: 0, y: 0, width: min(1280, size.width * 0.92), height: min(780, size.height * 0.89))
            window = NSWindow(
                contentRect: rect, styleMask: [.titled, .closable, .miniaturizable, .resizable],
                backing: .buffered, defer: false)
            window.title = "齐鲁够级 · 单机版"
            window.backgroundColor = NSColor(red: 0.04, green: 0.17, blue: 0.18, alpha: 1)
            window.contentMinSize = NSSize(width: 820, height: 510)
            window.isReleasedWhenClosed = false
            let view = TableView(frame: rect)
            window.contentView = view
            view.needsLayout = true
            window.center()
            window.makeKeyAndOrderFront(nil)
            window.makeFirstResponder(view)
            NSApp.activate(ignoringOtherApps: true)
        }
        func applicationDidResignActive(_ n: Notification) {
            (window?.contentView as? TableView)?.game.send("suspend")
        }
        func applicationDidBecomeActive(_ n: Notification) {
            (window?.contentView as? TableView)?.game.send("wake")
        }
        func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    }
#else
    import UIKit

    final class TableView: UIView {
        let game = Controller()
        override func layoutSubviews() {
            super.layoutSubviews()
            game.repaint = { [weak self] in self?.setNeedsDisplay() }
            let safe = safeAreaInsets
            game.layout(bounds.inset(by: safe).size, [safe.left, safe.top, safe.right, safe.bottom])
        }
        override func draw(_ rect: CGRect) {
            let context = UIGraphicsGetCurrentContext()!
            context.translateBy(x: safeAreaInsets.left, y: safeAreaInsets.top)
            game.draw(context)
        }
        func touch(_ touches: Set<UITouch>, _ type: String) {
            guard let p = touches.first?.location(in: self) else { return }
            game.send(type, CGPoint(x: p.x - safeAreaInsets.left, y: p.y - safeAreaInsets.top))
        }
        override func touchesBegan(_ t: Set<UITouch>, with e: UIEvent?) { touch(t, "down") }
        override func touchesMoved(_ t: Set<UITouch>, with e: UIEvent?) { touch(t, "drag") }
        override func touchesEnded(_ t: Set<UITouch>, with e: UIEvent?) { touch(t, "up") }
        override func touchesCancelled(_ t: Set<UITouch>, with e: UIEvent?) {
            game.send("cancel")
        }
    }
    final class Screen: UIViewController {
        override func loadView() {
            view = TableView()
            view.backgroundColor = UIColor(red: 0.04, green: 0.17, blue: 0.18, alpha: 1)
            view.isMultipleTouchEnabled = false
        }
        override var prefersStatusBarHidden: Bool { true }
        override var prefersHomeIndicatorAutoHidden: Bool { true }
    }
    final class Scene: UIResponder, UIWindowSceneDelegate {
        var window: UIWindow?
        func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
            guard let scene = scene as? UIWindowScene else { return }
            window = UIWindow(windowScene: scene)
            window?.rootViewController = Screen()
            window?.makeKeyAndVisible()
        }
        func sceneWillResignActive(_ scene: UIScene) {
            (window?.rootViewController?.view as? TableView)?.game.send("suspend")
        }
        func sceneDidBecomeActive(_ scene: UIScene) {
            (window?.rootViewController?.view as? TableView)?.game.send("wake")
        }
    }
    @main
    final class Application: UIResponder, UIApplicationDelegate {
        func application(
            _ application: UIApplication, configurationForConnecting session: UISceneSession,
            options: UIScene.ConnectionOptions
        ) -> UISceneConfiguration {
            let cfg = UISceneConfiguration(name: nil, sessionRole: session.role)
            cfg.delegateClass = Scene.self
            return cfg
        }
    }
#endif
