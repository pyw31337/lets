// 맥 전용 OCR: PDF(페이지별 렌더) 또는 이미지 → 텍스트(stdout). Apple Vision, 한국어+영어, accurate.
// 사용: swiftc -O ocr.swift -o lets_ocr && ./lets_ocr 파일.pdf
import Foundation
import Vision
import PDFKit
import AppKit

func recognize(_ cg: CGImage) -> String {
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.recognitionLanguages = ["ko-KR", "en-US"]
    req.usesLanguageCorrection = true
    let h = VNImageRequestHandler(cgImage: cg, options: [:])
    try? h.perform([req])
    let lines = (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }
    return lines.joined(separator: "\n")
}

func renderPage(_ page: PDFPage, scale: CGFloat = 2.5) -> CGImage? {
    let b = page.bounds(for: .mediaBox)
    let w = Int(b.width * scale), h = Int(b.height * scale)
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    ctx.scaleBy(x: scale, y: scale)
    page.draw(with: .mediaBox, to: ctx)
    return ctx.makeImage()
}

guard CommandLine.arguments.count > 1 else { FileHandle.standardError.write("usage: ocr <file>\n".data(using: .utf8)!); exit(2) }
let path = CommandLine.arguments[1]
let url = URL(fileURLWithPath: path)
var out: [String] = []
if path.lowercased().hasSuffix(".pdf") {
    guard let doc = PDFDocument(url: url) else { FileHandle.standardError.write("pdf 열기 실패\n".data(using: .utf8)!); exit(1) }
    for i in 0..<doc.pageCount {
        autoreleasepool {
            if let p = doc.page(at: i), let cg = renderPage(p) { out.append(recognize(cg)) }
        }
    }
} else {
    guard let img = NSImage(contentsOf: url), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        FileHandle.standardError.write("이미지 열기 실패\n".data(using: .utf8)!); exit(1) }
    out.append(recognize(cg))
}
print(out.joined(separator: "\n\n"))
