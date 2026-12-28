import AppKit

let size = CGSize(width: 1100, height: 650)
let assets = URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent(
  "build/assets")
let dir = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
func now() -> Double { ProcessInfo.processInfo.systemUptime * 1000 }
func output(_ data: Any) {
  print(String(decoding: try! JSONSerialization.data(withJSONObject: data), as: UTF8.self))
  fflush(stdout)
}

func offline() throws {
  let engine = Engine(assets, dir.appendingPathComponent("swift.json"))
  let painter = Painter(assets)
  let bmp = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: 2200, pixelsHigh: 1300, bitsPerSample: 8, samplesPerPixel: 4,
    hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  let ctx = NSGraphicsContext(bitmapImageRep: bmp)!.cgContext
  ctx.translateBy(x: 0, y: 1300)
  ctx.scaleBy(x: 2, y: -2)
  NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: true)
  var rows = [[Any]]()
  for line in try String(contentsOf: dir.appendingPathComponent("events.jsonl"), encoding: .utf8)
    .split(separator: "\n")
  {
    try autoreleasepool {
      let e = try JSONSerialization.jsonObject(with: Data(line.utf8)) as! [Any]
      let start = now()
      let f = try engine.call(
        e[0] as! String, size, CGPoint(x: e[1] as! Double, y: e[2] as! Double), at: e[3] as! Double)
      let mid = now()
      painter.render(f, in: ctx)
      ctx.flush()
      let end = now()
      rows.append([e[4], mid - start, end - mid, f.ops.count])
      if let key = e[5] as? String {
        try NSBitmapImageRep(cgImage:ctx.makeImage()!).representation(using: .png, properties: [:])!.write(
          to: dir.appendingPathComponent("swift-" + key + ".png"))
      }
    }
  }
  output(rows)
}

// Only the benchmark uses this AppKit window.
final class Table: NSView {
  let game = Controller()
  var start = 0.0
  var frames = [[Double]]()
  var covered = false
  override var isFlipped: Bool { true }
  override func draw(_ dirtyRect: NSRect) {
    game.draw(NSGraphicsContext.current!.cgContext)
    if start > 0 { frames.append([now() - start, Double(game.frame?.redraw ?? 0)]) }
  }
  func click(_ name: String) {
    let f = game.frame!
    let op = f.ops.first(where: { $0[5] as? String == name })!
    let pt = CGPoint(
      x: ((op[1] as! Double) + (op[3] as! Double) * 0.5) * f.scale,
      y: ((op[2] as! Double) + (op[4] as! Double) * 0.5) * f.scale)
    game.send("down", pt)
    game.send("up", pt)
  }
  func test(_ n: Int) {
    if n > 0 { output(["frames": frames, "hidden": covered]) }
    if n == 6 { exit(0) }
    covered = !window!.occlusionState.contains(.visible)
    frames = []
    start = 0
    click("Pause.png")
    replay(n, deadline: now() + 2000)
  }
  // AppKit applies JS updates on a separate queue. Start the clock only
  // after the pause menu containing the replay target has actually arrived.
  func replay(_ n: Int, deadline: Double) {
    guard game.frame?.ops.contains(where: { $0[5] as? String == "RotateCcw.png" }) == true else {
      precondition(now() < deadline, "pause menu missing")
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.01) { self.replay(n, deadline: deadline) }
      return
    }
    start = now()
    click("RotateCcw.png")
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.4) { self.test(n + 1) }
  }
}
@main final class Run: NSObject, NSApplicationDelegate, NSWindowDelegate {
  static func main() throws {
    let app = NSApplication.shared
    if CommandLine.arguments[1] == "--bench" {
      try offline()
      return
    }
    let d = Run()
    app.setActivationPolicy(.accessory)
    app.delegate = d
    withExtendedLifetime(d) { app.run() }
  }
  let board = Table()
  var w: NSWindow!
  func windowDidChangeOcclusionState(_ notification: Notification) {
    if !w.occlusionState.contains(.visible) { board.covered = true }
  }
  func applicationDidFinishLaunching(_ notification: Notification) {
    w = NSWindow(
      contentRect: NSRect(origin: .zero, size: size), styleMask: [.titled], backing: .buffered,
      defer: false)
    w.delegate = self
    w.title = "齐鲁够级 · AppKit 对照采样"
    w.contentView = board
    board.frame = NSRect(origin: .zero, size: size)
    w.center()
    w.orderFrontRegardless()
    precondition(w.backingScaleFactor == 2)
    board.game.repaint = { self.board.needsDisplay = true }
    board.game.layout(size)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { self.board.click("resume.png") }
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { self.board.test(0) }
  }
}
