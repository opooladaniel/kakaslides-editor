// Decodes a video with Apple's decoder (AVFoundation / VideoToolbox) and prints a checksum of every
// frame's luma, one per line: swift av.swift held.mp4 > got.txt
import AVFoundation
import Foundation

func say(_ s: String) { FileHandle.standardError.write((s + "\n").data(using: .utf8)!) }
let asset = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
let done = DispatchSemaphore(value: 0)
Task {
  let track = try await asset.loadTracks(withMediaType: .video)[0]
  let reader = try AVAssetReader(asset: asset)
  let out = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
  reader.add(out)
  guard reader.startReading() else { say("cannot read: \(String(describing: reader.error))"); exit(1) }
  var n = 0
  var last = CMTime.negativeInfinity
  while let sample = out.copyNextSampleBuffer() {
    guard let px = CMSampleBufferGetImageBuffer(sample) else { continue }
    let time = CMSampleBufferGetPresentationTimeStamp(sample)
    if time <= last { say("frame \(n): time goes back"); exit(1) }
    last = time
    CVPixelBufferLockBaseAddress(px, .readOnly)
    let base = CVPixelBufferGetBaseAddressOfPlane(px, 0)!.assumingMemoryBound(to: UInt8.self)
    let stride = CVPixelBufferGetBytesPerRowOfPlane(px, 0)
    let w = CVPixelBufferGetWidthOfPlane(px, 0), h = CVPixelBufferGetHeightOfPlane(px, 0)
    var a: UInt32 = 0, b: UInt32 = 0 // as FFmpeg's framecrc: Adler-32 that starts from 0
    for y in 0..<h { for x in 0..<w { a = (a + UInt32(base[y * stride + x])) % 65521; b = (b + a) % 65521 } }
    CVPixelBufferUnlockBaseAddress(px, .readOnly)
    print(String(format: "0x%08x", (b << 16) | a))
    n += 1
  }
  if reader.status != .completed { say("stopped: \(String(describing: reader.error))"); exit(1) }
  say("\(n) frames decoded by AVFoundation")
  done.signal()
}
done.wait()
