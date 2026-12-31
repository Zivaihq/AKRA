// Local on-demand image understanding for Cloud Pool personalization.
// Uses Apple Vision + ImageIO only. No network, no uploads.
// Usage:
//   akra-vision analyze <image-path>      one JSON object
//   akra-vision batch                     one JSON object per stdin path line

import Foundation
import Vision
import ImageIO
import CoreGraphics

func descriptor(_ image: CGImage) -> [Double]? {
  let size = 12
  var data = [UInt8](repeating: 0, count: size * size * 4)
  guard let ctx = CGContext(
    data: &data, width: size, height: size, bitsPerComponent: 8, bytesPerRow: size * 4,
    space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  ) else { return nil }
  ctx.interpolationQuality = .medium
  ctx.draw(image, in: CGRect(x: 0, y: 0, width: size, height: size))
  var vec: [Double] = []
  var mean = 0.0
  for i in stride(from: 0, to: data.count, by: 4) {
    let r = Double(data[i]) / 255.0
    let g = Double(data[i + 1]) / 255.0
    let b = Double(data[i + 2]) / 255.0
    let v = r * 0.4 + g * 0.4 + b * 0.2
    vec.append(v)
    mean += v
  }
  mean /= Double(vec.count)
  var norm = 0.0
  for i in 0..<vec.count {
    vec[i] -= mean
    norm += vec[i] * vec[i]
  }
  norm = sqrt(norm)
  if norm < 1e-6 { return nil }
  return vec.map { ($0 / norm) }
}

func crop(_ cg: CGImage, _ box: CGRect) -> CGImage? {
  let width = CGFloat(cg.width)
  let height = CGFloat(cg.height)
  let rect = CGRect(
    x: box.minX * width,
    y: (1 - box.maxY) * height,
    width: box.width * width,
    height: box.height * height
  ).integral.intersection(CGRect(x: 0, y: 0, width: width, height: height))
  if rect.width < 4 || rect.height < 4 { return nil }
  return cg.cropping(to: rect)
}

func analyze(path: String) -> [String: Any] {
  let url = URL(fileURLWithPath: path)
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
        let cg = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
    return ["ok": false, "error": "unreadable"]
  }
  var out: [String: Any] = ["ok": true]

  if let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] {
    if let gps = props[kCGImagePropertyGPSDictionary] as? [CFString: Any],
       let lat = gps[kCGImagePropertyGPSLatitude] as? Double,
       let lon = gps[kCGImagePropertyGPSLongitude] as? Double {
      let latRef = (gps[kCGImagePropertyGPSLatitudeRef] as? String) ?? "N"
      let lonRef = (gps[kCGImagePropertyGPSLongitudeRef] as? String) ?? "E"
      out["gps"] = ["lat": latRef.uppercased() == "S" ? -lat : lat,
                    "lon": lonRef.uppercased() == "W" ? -lon : lon]
    }
    var place: [String: String] = [:]
    if let iptc = props[kCGImagePropertyIPTCDictionary] as? [CFString: Any] {
      for (key, name) in [
        (kCGImagePropertyIPTCCity, "city"),
        (kCGImagePropertyIPTCProvinceState, "region"),
        (kCGImagePropertyIPTCCountryPrimaryLocationName, "country"),
      ] {
        if let value = iptc[key] as? String {
          let clean = value.trimmingCharacters(in: .whitespacesAndNewlines)
          if !clean.isEmpty { place[name] = String(clean.prefix(80)) }
        }
      }
    }
    if let tiff = props[kCGImagePropertyTIFFDictionary] as? [CFString: Any],
       place["city"] == nil,
       let model = tiff[kCGImagePropertyTIFFModel] as? String, !model.isEmpty {
      // Camera model is kept for metadata search; it is not a place.
      out["camera"] = String(model.prefix(80))
    }
    if !place.isEmpty { out["place"] = place }
  }

  let classify = VNClassifyImageRequest()
  try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([classify])
  if let results = classify.results {
    var labels: [[String: Any]] = []
    for item in results where item.confidence >= 0.25 {
      labels.append(["name": item.identifier, "confidence": Double(item.confidence)])
      if labels.count >= 8 { break }
    }
    out["labels"] = labels
  }

  let faceRequest = VNDetectFaceRectanglesRequest()
  try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([faceRequest])
  var faces: [[String: Any]] = []
  if let observations = faceRequest.results {
    for observation in observations.prefix(12) {
      let box = observation.boundingBox
      guard let face = crop(cg, box), let vector = descriptor(face) else { continue }
      faces.append(["x": Double(box.minX), "y": Double(1 - box.maxY),
                    "w": Double(box.width), "h": Double(box.height),
                    "descriptor": vector])
    }
  }
  out["faces"] = faces

  let animalRequest = VNRecognizeAnimalsRequest()
  try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([animalRequest])
  var animals: [[String: Any]] = []
  if let observations = animalRequest.results {
    for observation in observations.prefix(8) {
      let box = observation.boundingBox
      guard let animal = crop(cg, box), let vector = descriptor(animal) else { continue }
      let top = observation.labels.first
      animals.append(["label": top?.identifier ?? "Animal",
                      "confidence": Double(top?.confidence ?? 0),
                      "x": Double(box.minX), "y": Double(1 - box.maxY),
                      "w": Double(box.width), "h": Double(box.height),
                      "descriptor": vector])
    }
  }
  out["animals"] = animals
  return out
}

func emit(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object),
        var line = String(data: data, encoding: .utf8) else { return }
  line += "\n"
  FileHandle.standardOutput.write(line.data(using: .utf8)!)
}

let args = CommandLine.arguments
if args.count >= 2 && args[1] == "batch" {
  while let line = readLine() {
    let path = line.trimmingCharacters(in: .whitespacesAndNewlines)
    if path.isEmpty { continue }
    emit(analyze(path: path))
  }
} else if args.count >= 3 && args[1] == "analyze" {
  emit(analyze(path: args[2]))
} else {
  emit(["ok": false, "error": "usage: akra-vision analyze <path> | batch"])
}
