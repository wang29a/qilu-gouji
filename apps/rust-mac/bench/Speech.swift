// Render a short comparison on the sample clock, then exercise the actual
// playback bridge at zero player volume. Never change the system volume.
import AVFoundation
import Foundation

@main enum SpeechCheck {
    typealias Move = [String: Any]

    static func main() throws {
        let assets = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        let folder = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
        let data = try Data(contentsOf: folder.appendingPathComponent("timeline.json"))
        let moves = try JSONSerialization.jsonObject(with: data) as! [Move]
        let turn = moves.first { $0["seq"] as? Int == 3 }!
        let reply = moves.first { $0["seq"] as? Int == 4 }!
        let start = turn["now"] as! Int
        let delay = (reply["now"] as! Int) - start
        precondition(delay == 600)
        for (track, file) in [("changes", "after.wav"), ("oldTracks", "before.wav")] {
            if turn[track] == nil { continue }
            try render(moves, track, assets, start - 1800, start + 1800, folder.appendingPathComponent(file))
        }

        precondition(openGame(assets.path))
        func submit(_ move: Move) throws {
            let msg = try JSONSerialization.data(withJSONObject: move["changes"]!)
            audio("", false, String(decoding: msg, as: UTF8.self), 0)
        }
        try submit(turn)
        let first = speechPlayers()
        let call = first[1]!
        precondition(first[0] != nil && call.isPlaying && call.volume == 0)
        Thread.sleep(forTimeInterval: Double(delay) / 1000)
        let elapsed = call.currentTime
        try submit(reply)
        let second = speechPlayers()
        precondition(second[0] != nil && first[0] !== second[0])
        precondition(second[1] === call && call.isPlaying && elapsed > 0 && call.currentTime >= elapsed)
        print("PASS AVAudioPlayer", elapsed, "/", call.duration, "s")
        audio("", true, nil, 0)
        precondition(speechPlayers().allSatisfy { $0 == nil } && !call.isPlaying)
    }

    static func render(_ moves: [Move], _ key: String, _ assets: URL,
                       _ begin: Int, _ end: Int, _ destination: URL) throws {
        let mixer = TurnMixer()
        let size = (end - begin) * 24
        var lanes = [[Int16]](repeating: [], count: 4)
        var header = Data()
        for move in moves {
            let at = ((move["now"] as! Int) - begin) * 24
            if at >= size { break }
            guard let changes = move[key] as? [Any] else { continue }
            for (slot, change) in changes.enumerated() {
                guard let parts = change as? [[Any]] else { continue }
                let start = max(0, at)
                lanes[slot] = Array(lanes[slot].prefix(start))
                lanes[slot] += repeatElement(0, count: start - lanes[slot].count)
                if parts.isEmpty { continue }
                let wave = mixer.mix(parts, assets: assets)!
                header = wave.prefix(44)
                wave.dropFirst(44).withUnsafeBytes {
                    lanes[slot].append(contentsOf: $0.bindMemory(to: Int16.self).dropFirst(max(0, -at)))
                }
            }
        }
        var samples = [Int16](), peak = 0
        for n in 0..<size {
            var total = 0
            for lane in lanes where lane.indices.contains(n) { total += Int(lane[n]) }
            peak = max(peak, abs(total))
            samples.append(Int16(clamping: total))
        }
        precondition(peak > 0 && peak <= 32767)
        for (offset, n) in [(4, 36 + size * 2), (40, size * 2)] {
            withUnsafeBytes(of: UInt32(n).littleEndian) { header.replaceSubrange(offset..<(offset + 4), with: $0) }
        }
        samples.withUnsafeBytes { header.append(contentsOf: $0) }
        try header.write(to: destination)
        print(destination.lastPathComponent, "peak", peak)
    }
}
