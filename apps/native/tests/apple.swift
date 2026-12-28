// Swift integration check of the bundled engine and the actual AppKit painter.
// Operates only on a disposable file, with no synthetic source modifications.
import AppKit

@main struct NativeQA {
    static func main() throws {
        _ = NSApplication.shared
        let dir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        let assets = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let storage = dir.appendingPathComponent(UUID().uuidString + ".json")
        defer { try? FileManager.default.removeItem(at: storage) }
        var engine = Engine(assets, storage)
        let painter = Painter(assets)
        let mixer = TurnMixer()
        var recorded = Set<String>()
        var size = CGSize(width: 1220, height: 760)
        var elapsed = 0.0
        func call(_ kind: String, _ size: CGSize, _ point: CGPoint = .zero) throws -> Frame {
            let f = try engine.call(kind, size, point, at: ProcessInfo.processInfo.systemUptime * 1000 + elapsed)
            if let wav = mixer.mix(f, assets: assets) {
                let keys = f.parts.compactMap { $0.first as? String }
                for kind in ["call", "pass", "voice", "deal", "win"]
                where keys.contains(where: { $0.hasPrefix(kind) }) && !recorded.contains(kind) {
                    try wav.write(to: dir.appendingPathComponent(kind + ".wav"))
                    recorded.insert(kind)
                }
            }
            return f
        }
        var frame = try call("load", size)
        func labels() -> [[Any]] { frame.ops.filter { ($0[0] as! Int) == 2 } }
        func click(_ text: String) throws {
            guard let op = frame.ops.first(where: { $0[5] as? String == text }) else {
                throw GameError.script(text)
            }
            let image = op[0] as! Int == 1
            let pt = CGPoint(
                x: (CGFloat(op[1] as! Double) + (image ? CGFloat(op[3] as! Double) * 0.5 : 0)) * frame.scale,
                y: (CGFloat(op[2] as! Double) + (image ? CGFloat(op[4] as! Double) * 0.5 : 0)) * frame.scale)
            _ = try call("down", size, pt)
            frame = try call("up", size, pt)
        }
        let bitmap = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: 1220, pixelsHigh: 760, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        func draw(_ name: String? = nil, safeOrigin: CGPoint? = nil) throws {
            let image =
                size.width == 1220
                ? bitmap
                : NSBitmapImageRep(
                    bitmapDataPlanes: nil, pixelsWide: Int(size.width), pixelsHigh: Int(size.height),
                    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
            let ctx = NSGraphicsContext(bitmapImageRep: image)!.cgContext
            NSGraphicsContext.saveGraphicsState()
            ctx.saveGState()
            ctx.translateBy(x: 0, y: size.height)
            ctx.scaleBy(x: 1, y: -1)
            if let origin = safeOrigin {
                ctx.clear(CGRect(origin: .zero, size: size))
                ctx.translateBy(x: origin.x, y: origin.y)
            }
            NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: true)
            painter.render(frame, in: ctx)
            ctx.restoreGState()
            NSGraphicsContext.restoreGraphicsState()
            if safeOrigin != nil {
                let right = image.pixelsWide - 1
                let bottom = image.pixelsHigh - 1
                for x in 0...right {
                    guard image.colorAt(x: x, y: 0)?.alphaComponent == 1,
                        image.colorAt(x: x, y: bottom)?.alphaComponent == 1
                    else { throw GameError.invalid }
                }
                for y in 0...bottom {
                    guard image.colorAt(x: 0, y: y)?.alphaComponent == 1,
                        image.colorAt(x: right, y: y)?.alphaComponent == 1
                    else { throw GameError.invalid }
                }
            }
            if let name {
                try image.representation(using: .png, properties: [:])!.write(
                    to: dir.appendingPathComponent(name + ".png"))
            }
        }
        // Capture the actual paint-only frame at a chosen phase, keeping the
        // last game response for the pending AI timer and turn identity.
        func pose(_ name: String, _ ms: Double = 430) throws {
            let response = frame
            defer { frame = response }
            elapsed += ms
            frame = try call("frame", size)
            try draw(name)
        }
        // Use the same coordinate transform as the UIKit host. A transparent
        // edge would expose the window background on a phone.
        func checkInsets(_ name: String) throws {
            let originalSize = size
            for (w, h, edges) in [(932, 430, [59, 0, 59, 21]), (390, 844, [0, 47, 0, 34])] {
                size = CGSize(width: w, height: h)
                let safe = CGSize(width: w - edges[0] - edges[2], height: h - edges[1] - edges[3])
                frame = try engine.call(
                    "resize", safe, .zero, edges.map { CGFloat($0) },
                    at: ProcessInfo.processInfo.systemUptime * 1000 + elapsed)
                try draw(name + "-\(w)", safeOrigin: CGPoint(x: edges[0], y: edges[1]))
            }
            size = originalSize
            frame = try call("resize", size)
        }
        try draw("lobby")
        try checkInsets("insets-lobby")
        engine.js.evaluateScript("Math.random = function(){return 0.000000001}")
        size = CGSize(width: 780, height: 1688)
        frame = try call("resize", size)
        try draw("lobby-phone")
        for scene in ["taishan", "laoshan", "autumn", "snow", "minghu"] {
            try click(scene == "laoshan" ? "Images-night.png" : "Images.png")
            try pose("lobby-" + scene)
        }
        size = CGSize(width: 1220, height: 760)
        frame = try call("resize", size)
        try click("对局设置")
        try draw("options")
        try click("完成")
        try click("quick.png")
        try pose("deal", 315)
        try pose("dealt", 775)
        try checkInsets("insets-table")
        for _ in 0..<100 where frame.after > 0 { frame = try call("tick", size) }
        try draw("turn")
        let original = frame.turn
        try click("LogOut.png")
        engine = Engine(assets, storage)
        frame = try call("load", size)
        try click("resume.png")
        guard frame.turn == original else { throw GameError.invalid }
        let portrait = CGSize(width: 780, height: 1688)
        frame = try call("resize", portrait)
        size = portrait
        try draw("portrait")
        try click("Images.png")
        try pose("portrait-moon")
        size = CGSize(width: 1220, height: 760)
        frame = try call("resize", size)
        try click("提示")
        try pose("night")
        for icon in ["Images-night.png", "Images.png", "Images.png", "Images.png"] { try click(icon) }
        try pose("hint")
        guard
            let card = frame.ops.first(where: {
                ($0[5] as? String)?.hasPrefix("card") == true && ($0[2] as! Double) > 420
            })
        else { throw GameError.invalid }
        let point = CGPoint(
            x: (CGFloat(card[1] as! Double) + 12) * frame.scale, y: (CGFloat(card[2] as! Double) + 4) * frame.scale)
        func timed(_ code: () throws -> Void) rethrows -> Double {
            let start = ProcessInfo.processInfo.systemUptime
            try code()
            return (ProcessInfo.processInfo.systemUptime - start) * 1000
        }
        var taps = [Double]()
        var renders = [Double]()
        var bots = [Double]()
        var rounds = 0
        for _ in 0..<40 {
            try autoreleasepool {
                taps.append(try timed { frame = try call("down", size, point) })
                renders.append(try timed { try draw() })
                frame = try call("up", size, point)
            }
        }
        try click("托管")
        for _ in 0..<1800 {
            if frame.after == 0 {
                rounds += 1
                if rounds == 1 { try pose("settlement") }
                if rounds == 2 { break }
                try click("下一局")
                try click("托管")
            }
            try autoreleasepool {
                bots.append(try timed { frame = try call("tick", size) })
            }
        }
        guard rounds == 2 && labels().contains(where: { $0[5] as? String == "下一局" }) else {
            throw GameError.invalid
        }
        let originalRun = try Data(contentsOf: storage)
        try click("逐手复盘")
        try click("我的决策")
        try draw("review")
        try click("从此重打")
        try draw("retry")
        try click("退出重打")
        guard try Data(contentsOf: storage) == originalRun else { throw GameError.invalid }
        if CommandLine.arguments.count > 3 {
            let fixtures = URL(fileURLWithPath: CommandLine.arguments[3], isDirectory: true)
            for key in ["minghu", "taishan", "six"] {
                try Data(contentsOf: fixtures.appendingPathComponent(key + ".json")).write(to: storage)
                engine = Engine(assets, storage)
                frame = try call("load", size)
                try click("resume.png")
                for (w, h) in [(1366, 768), (390, 844), (320, 568), (844, 390), (568, 320)] {
                    size = CGSize(width: w, height: h)
                    frame = try call("resize", size)
                    try pose("same-" + key + "-" + String(w))
                    if key == "minghu" {
                        try click("选够级牌")
                        try pose("picked-" + String(w))
                        try click("撤回")
                        try pose("undo-" + String(w))
                    }
                }
            }
        }
        let report: [String: Any] = [
            "rounds": rounds, "resume": true, "inputMs": taps, "paintMs": renders, "tickMs": bots,
        ]
        try JSONSerialization.data(withJSONObject: report, options: .prettyPrinted).write(
            to: dir.appendingPathComponent("native.json"))
        for (name, data) in [("input", taps), ("AppKit offscreen", renders), ("AI+autosave", bots)] {
            print(name, data.count, "p95", data.sorted()[Int(Double(data.count) * 0.95)], "max", data.max()!)
        }
    }
}
