// Prints the station number and cable codes in photos of stations (macOS).
// Usage: swift tools/read-photos.swift photo1.heic photo2.jpg
import CoreImage
import Foundation
import Vision

for path in CommandLine.arguments.dropFirst() {
    let url = URL(fileURLWithPath: path)
    guard let image = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]) else {
        print("\(url.lastPathComponent): can't open"); continue
    }
    let codes = VNDetectBarcodesRequest()
    codes.symbologies = [.qr]
    let text = VNRecognizeTextRequest()
    try? VNImageRequestHandler(ciImage: image).perform([codes, text])

    let numbers = (text.results ?? []).compactMap { $0.topCandidates(1).first?.string }
        .filter { $0.range(of: #"^\d{4}$"#, options: .regularExpression) != nil }
    let cables = (codes.results ?? []).compactMap(\.payloadStringValue)
        .filter { $0.range(of: #"^\d+-\d+-[12]-.{8}$"#, options: .regularExpression) != nil }
        .map { (cable: $0.split(separator: "-")[2] == "1" ? "A" : "B", code: $0) }
        .sorted { $0.cable < $1.cable }
        .map { "\"\($0.cable)\": \"\($0.code)\"" }
    let note = cables.count == 2 ? "" : "   (found \(cables.count) of 2 codes, try a closer photo)"
    print("\"\(numbers.first ?? "????")\": { \(cables.joined(separator: ", ")) }\(note)")
}
