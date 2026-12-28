// AppKit benchmark only. The harness provides temporary storage and test assets.
import AVFoundation
import Foundation
import ImageIO
import JavaScriptCore

import AppKit
typealias Color = NSColor
typealias Font = NSFont
typealias Path = NSBezierPath

struct Frame {
    let ops: [[Any]]
    let scale: CGFloat
    let parts: [[Any]]
    let music: String
    let stopAudio: Bool
    let turn: String
    let after: Int
    let redraw: Int
    let repaintOnly: Bool
    let save: String?
    init(_ data: Data) throws {
        guard let value = try JSONSerialization.jsonObject(with: data) as? [String: Any],
            let items = value["ops"] as? [[Any]], let factor = value["scale"] as? Double,
            let next = value["after"] as? Int, let identity = value["turn"] as? String
        else {
            throw GameError.invalid
        }
        ops = items
        scale = CGFloat(factor)
        parts = value["mix"] as? [[Any]] ?? []
        music = value["music"] as? String ?? ""
        stopAudio = value["stopAudio"] as? Bool ?? false
        turn = identity
        after = next
        redraw = value["redraw"] as? Int ?? 0
        repaintOnly = value["repaintOnly"] as? Bool ?? false
        save = value["save"] as? String
    }
}

enum GameError: Error {
    case invalid
    case script(String)
}

final class Engine {
    let js = JSContext()!
    let assets: URL
    let storage: URL
    init(_ folder: URL, _ file: URL) {
        assets = folder
        storage = file
    }
    func call(
        _ type: String, _ size: CGSize, _ point: CGPoint = .zero, _ edges: [CGFloat] = [0, 0, 0, 0],
        at time: Double = ProcessInfo.processInfo.systemUptime * 1000
    ) throws -> Frame {
        var saved = ""
        if type == "load" {
            let code = try String(contentsOf: assets.appendingPathComponent("game.js"), encoding: .utf8)
            js.evaluateScript(code)
            if let error = js.exception { throw GameError.script(error.toString()) }
            if FileManager.default.fileExists(atPath: storage.path) {
                saved = try String(contentsOf: storage, encoding: .utf8)
            }
        }
        let args: [Any] = [type, size.width, size.height, point.x, point.y, saved, edges, time, 1, false]
        let input = String(decoding: try JSONSerialization.data(withJSONObject: args), as: UTF8.self)
        let result = js.objectForKeyedSubscript("Qilu")?.invokeMethod("dispatch", withArguments: [input])
        if let error = js.exception { throw GameError.script(error.toString()) }
        guard let data = result?.toString()?.data(using: .utf8) else { throw GameError.invalid }
        let frame = try Frame(data)
        if let save = frame.save {
            do {
                try FileManager.default.createDirectory(
                    at: storage.deletingLastPathComponent(), withIntermediateDirectories: true)
                try Data(save.utf8).write(to: storage, options: .atomic)
            } catch {
                return try call("saveError", size, .zero, edges, at: time)
            }
        }
        return frame
    }
}

final class Painter {
    let assets: URL
    private var pictures: [String: CGImage] = [:]
    private var colors: [String: Color] = [:]
    private var backgrounds = [String]()
    // Cache typesetting across animation frames. Restrict dynamic labels and zoom variants.
    private struct LabelKey: Hashable {
        let text: String
        let ink: String
        let width: CGFloat
        let height: CGFloat
        let bold: Bool
    }
    private var labels = [LabelKey: (NSAttributedString, CGSize)]()
    // Keep a bounded cache of scaled bitmaps in the display colour space.
    // Core Graphics otherwise repeats JPEG conversion and scaling for every card tap.
    private let scaled = NSCache<NSString, CGImage>()
    init(_ url: URL) {
        assets = url
        scaled.totalCostLimit = 48 * 1024 * 1024
    }
    private func texture(_ value: String, _ src: CGImage, _ w: Int, _ h: Int) -> CGImage {
        let key = "\(value)-\(w)x\(h)" as NSString
        if let cached = scaled.object(forKey: key) { return cached }
        guard w > 0, h > 0, w * h < 8_000_000,
            let target = CGContext(
                data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return src }
        target.interpolationQuality = .medium
        target.draw(src, in: CGRect(x: 0, y: 0, width: w, height: h))
        guard let image = target.makeImage() else { return src }
        scaled.setObject(image, forKey: key, cost: w * h * 4)
        return image
    }
    private func color(_ value: String) -> Color {
        if let c = colors[value] { return c }
        let n = UInt32(value, radix: 16) ?? 0
        let c = Color(
            red: CGFloat(n >> 16 & 255) / 255, green: CGFloat(n >> 8 & 255) / 255,
            blue: CGFloat(n & 255) / 255, alpha: value.count == 8 ? CGFloat(n >> 24) / 255 : 1)
        colors[value] = c
        return c
    }
    private func labelFont(_ size: CGFloat, _ weight: Font.Weight) -> Font {
        let name = weight == .semibold ? "STSongti-SC-Bold" : "STSongti-SC-Regular"
        return Font(name: name, size: size) ?? Font.systemFont(ofSize: size, weight: weight)
    }
    func render(_ frame: Frame, in context: CGContext) {
        context.saveGState()
        context.scaleBy(x: frame.scale, y: frame.scale)
        context.interpolationQuality = .low
        let clip = context.boundingBoxOfClipPath
        let factor = hypot(context.ctm.a, context.ctm.b)
        for op in frame.ops {
            let x = CGFloat(op[1] as! Double)
            let y = CGFloat(op[2] as! Double)
            let w = CGFloat(op[3] as! Double)
            let h = CGFloat(op[4] as! Double)
            let rect = CGRect(x: x, y: y, width: w, height: h)
            if (op[0] as! Int) != 2 && !clip.intersects(rect) { continue }
            let value = op[5] as! String
            switch op[0] as! Int {
            case 0:
                color(value).setFill()
                let r = CGFloat(op[6] as! Double)
                Path(roundedRect: rect, xRadius: r, yRadius: r).fill()
            case 1:
                if pictures[value] == nil {
                    if value.hasSuffix(".jpg") {
                        backgrounds.append(value)
                        if backgrounds.count > 2 { pictures.removeValue(forKey: backgrounds.removeFirst()) }
                    }
                    let url = assets.appendingPathComponent(value) as CFURL
                    if let src = CGImageSourceCreateWithURL(url, nil) {
                        pictures[value] = CGImageSourceCreateImageAtIndex(
                            src, 0,
                            [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
                    }
                }
                if let image = pictures[value] {
                    context.saveGState()
                    let px = Int((w * factor).rounded())
                    let py = Int((h * factor).rounded())
                    let angle = op.count > 7 ? CGFloat(op[7] as! Double) : 0
                    context.setAlpha(CGFloat(op[6] as! Double))
                    if angle != 0 {
                        context.translateBy(x: rect.midX, y: rect.midY)
                        context.rotate(by: angle)
                        context.translateBy(x: -rect.midX, y: -rect.midY)
                    }
                    // Varying transient sizes must not evict the static hand and background.
                    let stable =
                        op.count <= 7 || value == "mist.png" || value == "blue-mist.png" || value == "willow.png"
                    let tex = stable ? texture(value, image, px, py) : image
                    context.translateBy(
                        x: (x * factor).rounded() / factor, y: ((y + h) * factor).rounded() / factor)
                    context.scaleBy(x: 1, y: -1)
                    context.draw(
                        tex, in: CGRect(x: 0, y: 0, width: CGFloat(px) / factor, height: CGFloat(py) / factor))
                    context.restoreGState()
                }
            default:
                let key = LabelKey(
                    text: value, ink: op[6] as! String, width: w, height: h, bold: op[7] as! Int == 1)
                if labels[key] == nil {
                    let weight: Font.Weight = key.bold ? .semibold : .regular
                    var attrs: [NSAttributedString.Key: Any] = [
                        .font: labelFont(h, weight),
                        .foregroundColor: color(key.ink),
                    ]
                    var text = NSAttributedString(string: value, attributes: attrs)
                    let width = text.size().width
                    if width > w {
                        attrs[.font] = labelFont(h * w / width, weight)
                        text = NSAttributedString(string: value, attributes: attrs)
                    }
                    if labels.count >= 384 { labels.removeAll(keepingCapacity: true) }
                    labels[key] = (text, text.size())
                }
                if let (text, sz) = labels[key] {
                    text.draw(at: CGPoint(x: x - sz.width / 2, y: y - sz.height / 2))
                }
            }
        }
        context.restoreGState()
    }
}

final class Controller {
    private let queue = DispatchQueue(label: "qilu.engine", qos: .userInitiated)
    private var engine: Engine?
    private var pending: DispatchWorkItem?
    private var display: DispatchWorkItem?
    private var painting = false
    private var pendingHover: CGPoint?
    private var sleeping = false
    private var lastFrame = 0.0
    private var turn = ""
    private let mixer = TurnMixer()
    private var audio: AVAudioPlayer?
    private var music: AVAudioPlayer?
    private var song = ""
    private var restoreVolume: DispatchWorkItem?
    private func stopSound() {
        restoreVolume?.cancel()
        music?.stop()
        music = nil
        song = ""
        audio?.stop()
        audio = nil
    }
    private var started = false
    private var size = CGSize.zero
    private var insets: [CGFloat] = [0, 0, 0, 0]
    lazy var painter = Painter(assets)
    var repaint: () -> Void = {}
    private(set) var frame: Frame?
    private(set) var error: String?
    func layout(_ newSize: CGSize, _ edges: [CGFloat] = [0, 0, 0, 0]) {
        guard newSize.width > 0, newSize.height > 0, newSize != size || edges != insets else { return }
        insets = edges
        size = newSize
        send(started ? "resize" : "load")
        started = true
    }
    func send(_ type: String, _ point: CGPoint = .zero) {
        guard size.width > 0 else { return }
        // Keep only the latest pointer position while a render is in flight.
        if type == "hover" {
            guard !sleeping, let frame, frame.redraw > 0 else { return }
            if painting {
                pendingHover = point
                return
            }
            display?.cancel()
            painting = true
            lastFrame = ProcessInfo.processInfo.systemUptime
        }
        if type != "frame" { pendingHover = nil }
        let current = size
        let edges = insets
        if type == "suspend" {
            sleeping = true
            display?.cancel()
            display = nil
            stopSound()
            pending?.cancel()
            pending = nil
        } else if type == "wake" || type == "down" {
            sleeping = false
        }
        queue.async { [self] in
            do {
                if engine == nil {
                    engine = Engine(assets, dir.appendingPathComponent("swift-live.json"))
                }
                let update = try engine!.call(type, current, point, edges)
                let wav = mixer.mix(update.parts, assets: assets)
                DispatchQueue.main.async { self.apply(update, wav) }
            } catch {
                let message = "无法加载牌局  \(error)"
                DispatchQueue.main.async {
                    self.painting = false
                    self.error = message
                    self.repaint()
                }
            }
        }
    }
    private func apply(_ next: Frame, _ wav: Data?) {
        frame = next
        if next.repaintOnly { painting = false }
        display?.cancel()
        display = nil
        if !sleeping && !painting && next.redraw > 0 {
            let task = DispatchWorkItem { [weak self] in
                guard let self, !self.sleeping, !self.painting else { return }
                self.lastFrame = ProcessInfo.processInfo.systemUptime
                if let point = self.pendingHover {
                    self.pendingHover = nil
                    self.send("hover", point)
                } else {
                    self.painting = true
                    self.send("frame")
                }
            }
            display = task
            let wait = lastFrame + Double(next.redraw) / 1000 - ProcessInfo.processInfo.systemUptime
            DispatchQueue.main.asyncAfter(deadline: .now() + max(0.001, wait), execute: task)
        }
        repaint()
        if next.repaintOnly || sleeping { return }
        if next.stopAudio { stopSound() }
        if song != next.music {
            music?.stop()
            song = next.music
            music = nil
            if !song.isEmpty {
                music = try? AVAudioPlayer(contentsOf: assets.appendingPathComponent(song + ".mp3"))
                music?.numberOfLoops = -1
                music?.volume = 0.16
                music?.play()
            }
        }
        if let wav {
            audio = try? AVAudioPlayer(data: wav)
            audio?.play()
            restoreVolume?.cancel()
            music?.setVolume(0.064, fadeDuration: 0.035)
            let work = DispatchWorkItem { [weak self] in self?.music?.setVolume(0.16, fadeDuration: 0.15) }
            restoreVolume = work
            DispatchQueue.main.asyncAfter(deadline: .now() + (audio?.duration ?? 0) + 0.09, execute: work)
        }
        if turn != next.turn || next.after == 0 {
            pending?.cancel()
            pending = nil
            turn = next.turn
        }
        if pending == nil && next.after > 0 {
            let task = DispatchWorkItem { [weak self] in
                self?.pending = nil
                self?.send("tick")
            }
            pending = task
            DispatchQueue.main.asyncAfter(deadline: .now() + Double(next.after) / 1000, execute: task)
        }
    }
    func draw(_ ctx: CGContext) {
        if let frame { painter.render(frame, in: ctx) }
        if frame == nil || error != nil {
            ((error ?? "齐鲁够级  ·  正在摆桌") as NSString).draw(
                at: CGPoint(x: 28, y: 28),
                withAttributes: [
                    .foregroundColor: Color.white, .font: Font.systemFont(ofSize: 18),
                ])
        }
    }
}
