import Foundation

// Assemble the existing 24 kHz mono clips using positions in samples. The
// native hosts mix a separate WAV for each changed track. Adjacent words
// within one call share a buffer, so there are no scheduling gaps.
final class TurnMixer {
    private var clips: [String: Data] = [:]
    func mix(_ parts: [[Any]], assets: URL) -> Data? {
        guard !parts.isEmpty else { return nil }
        var pcm = [Int16]()
        var header = Data()
        for part in parts {
            guard part.count == 4, let name = part[0] as? String, let at = part[1] as? Int,
                let gain = part[2] as? Double, let trim = part[3] as? Int
            else { continue }
            if clips[name] == nil {
                clips[name] = try? Data(contentsOf: assets.appendingPathComponent(name + ".wav"))
            }
            guard let clip = clips[name], clip.count > 44 else { continue }
            if header.isEmpty { header = Data(clip.prefix(44)) }
            let count = (clip.count - 44) / 2 - trim
            guard count > 0 else { continue }
            if pcm.count < at + count { pcm.append(contentsOf: repeatElement(0, count: at + count - pcm.count)) }
            clip.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) in
                for j in 0..<count {
                    let n = bytes.loadUnaligned(fromByteOffset: 44 + 2 * j, as: Int16.self)
                    pcm[at + j] = Int16(clamping: Int(pcm[at + j]) + Int((Double(n) * gain).rounded()))
                }
            }
        }
        guard !pcm.isEmpty else { return nil }
        for (offset, n) in [(4, 36 + pcm.count * 2), (40, pcm.count * 2)] {
            withUnsafeBytes(of: UInt32(n).littleEndian) { header.replaceSubrange(offset..<(offset + 4), with: $0) }
        }
        pcm.withUnsafeBytes { header.append(contentsOf: $0) }
        return header
    }
}
