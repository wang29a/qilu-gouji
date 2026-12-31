import AVFoundation
// macOS services only. There is no NSView painter or WebView in this app.
import AppKit
import JavaScriptCore

private var script: JSContext!
private var assets: URL!
private let mixer = TurnMixer()
private var music: AVAudioPlayer?
private var turnPlayers = [AVAudioPlayer?](repeating: nil, count: 4)
#if QILU_SPEECH_TEST
func speechPlayers() -> [AVAudioPlayer?] { turnPlayers }
#endif
private var song = ""
private var paused = false
private var restore: DispatchWorkItem?

@_cdecl("qilu_open")
public func openGame(_ path: UnsafePointer<CChar>) -> Bool {
  assets = URL(fileURLWithPath: String(cString: path), isDirectory: true)
  script = JSContext()
  guard
    let code = try? String(contentsOf: assets.appendingPathComponent("game.js"), encoding: .utf8)
  else { return false }
  script.evaluateScript(code)
  return script.exception == nil
}

@_cdecl("qilu_call")
public func callGame(_ request: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
  autoreleasepool {
    let result = script.objectForKeyedSubscript("Qilu")?.invokeMethod(
      "dispatch", withArguments: [String(cString: request)])
    if let error = script.exception {
      NSLog("Qilu.dispatch %@", error.toString() ?? "failed")
      script.exception = nil
      return nil
    }
    guard let json = result?.toString() else { return nil }
    return strdup(json)
  }
}

@_cdecl("qilu_audio")
public func audio(_ name: UnsafePointer<CChar>, _ stop: Bool, _ mix: UnsafePointer<CChar>?, _ volume: Float) {
  let level = 0.16 * volume
  if stop {
    restore?.cancel()
    restore = nil
    for i in turnPlayers.indices {
      turnPlayers[i]?.stop()
      turnPlayers[i] = nil
    }
  }
  let next = stop ? "" : String(cString: name)
  // Menus, mute and focus changes suspend the same track. Keep its position
  // and decoder instead of reopening the file on each return to the table.
  if next.isEmpty {
    if !paused { music?.pause() }
    paused = true
  } else if next != song {
    restore?.cancel()
    restore = nil
    music?.stop()
    song = next
    music = try? AVAudioPlayer(contentsOf: assets.appendingPathComponent(song + ".mp3"))
    music?.numberOfLoops = -1
    music?.volume = level
    music?.play()
    paused = false
  } else if paused {
    music?.volume = 0
    music?.play()
    music?.setVolume(level, fadeDuration: 0.12)
    paused = false
  } else if restore == nil && abs((music?.volume ?? level) - level) > 0.001 {
    music?.setVolume(level, fadeDuration: 0.48)
  }
  if !stop, let mix, let changes = try? JSONSerialization.jsonObject(with: Data(String(cString: mix).utf8)) as? [Any] {
    for i in turnPlayers.indices where i < changes.count {
      guard let parts = changes[i] as? [[Any]] else { continue }
      turnPlayers[i]?.stop()
      turnPlayers[i] = nil
      if let wav = mixer.mix(parts, assets: assets) {
        let player = try? AVAudioPlayer(data: wav)
        #if QILU_SPEECH_TEST
        player?.volume = 0
        #endif
        player?.play()
        turnPlayers[i] = player
      }
    }
    restore?.cancel()
    let remaining = turnPlayers.compactMap { player -> TimeInterval? in
      guard let player, player.isPlaying else { return nil }
      return player.duration - player.currentTime
    }.max() ?? 0
    if remaining <= 0 {
      restore = nil
      music?.setVolume(level, fadeDuration: 0.12)
      return
    }
    music?.setVolume(level * 0.4, fadeDuration: 0.035)
    let work = DispatchWorkItem {
      music?.setVolume(level, fadeDuration: 0.3)
      restore = nil
    }
    restore = work
    DispatchQueue.main.asyncAfter(deadline: .now() + remaining + 0.09, execute: work)
  }
}

private let space = CGColorSpace(name: CGColorSpace.sRGB)!

// Returned pixels and JSON strings are transferred to Rust and released with free().
@_cdecl("qilu_bitmap")
public func bitmap(
  _ key: UnsafePointer<CChar>, _ size: Double, _ limit: Double, _ bold: Bool,
  _ width: UnsafeMutablePointer<Int32>, _ height: UnsafeMutablePointer<Int32>
) -> UnsafeMutableRawPointer? {
  autoreleasepool {
    let value = String(cString: key)
    var image: CGImage?
    var attrs: [NSAttributedString.Key: Any] = [:]
    var measured = CGSize.zero
    let w: Int
    let h: Int
    if size > 0 {
      let weight: NSFont.Weight = bold ? .semibold : .regular
      func label(_ pt: Double) -> NSFont {
        NSFont(name: bold ? "STSongti-SC-Bold" : "STSongti-SC-Regular", size: pt)
          ?? NSFont.systemFont(ofSize: pt, weight: weight)
      }
      attrs = [.font: label(size), .foregroundColor: NSColor.white]
      measured = (value as NSString).size(withAttributes: attrs)
      if measured.width > limit && limit > 0 {
        attrs[.font] = label(size * limit / measured.width)
        measured = (value as NSString).size(withAttributes: attrs)
      }
      w = Int(ceil(measured.width)) + 4
      h = Int(ceil(measured.height)) + 4
    } else {
      guard
        let src = CGImageSourceCreateWithURL(assets.appendingPathComponent(value) as CFURL, nil),
        let picture = CGImageSourceCreateImageAtIndex(src, 0, nil)
      else { return nil }
      image = picture
      w = picture.width
      h = picture.height
    }
    guard w > 0, h > 0, w <= 8192, h <= 8192, let data = calloc(w * h, 4) else { return nil }
    guard
      let ctx = CGContext(
        data: data, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: space,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else {
      free(data)
      return nil
    }
    if let image {
      ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
    } else {
      NSGraphicsContext.saveGraphicsState()
      NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
      (value as NSString).draw(at: CGPoint(x: 2, y: 2), withAttributes: attrs)
      NSGraphicsContext.restoreGraphicsState()
    }
    width.pointee = Int32(w)
    height.pointee = Int32(h)
    return data
  }
}

@_cdecl("qilu_png")
public func png(_ path: UnsafePointer<CChar>, _ bytes: UnsafeRawPointer, _ w: Int32, _ h: Int32)
  -> Bool
{
  let data = Data(bytes: bytes, count: Int(w * h * 4))
  guard let provider = CGDataProvider(data: data as CFData),
    let image = CGImage(
      width: Int(w), height: Int(h), bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: Int(w) * 4,
      space: space,
      bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedFirst.rawValue).union(
        .byteOrder32Little),
      provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent),
    let dest = CGImageDestinationCreateWithURL(
      URL(fileURLWithPath: String(cString: path)) as CFURL, "public.png" as CFString, 1, nil)
  else { return false }
  CGImageDestinationAddImage(dest, image, nil)
  return CGImageDestinationFinalize(dest)
}
