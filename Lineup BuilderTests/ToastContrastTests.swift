import SwiftUI
import XCTest
@testable import Lineup_Builder

/// The note at the bottom of the screen was white on white in dark mode, so a
/// coach removed from a team saw an empty capsule.
@MainActor
final class ToastContrastTests: XCTestCase {

    private let text = "You no longer have access to Delete Test Team."

    func testTheTextCanBeReadInLightAndDark() throws {
        for scheme in [ColorScheme.light, .dark] {
            XCTAssertGreaterThan(try contrast(GameLogToast(text: text), scheme), 200, "\(scheme)")
        }
    }

    /// The old styling, to show the measurement catches it.
    func testWhiteOnTheLabelColorDisappearsInDark() throws {
        let old = Text(text).bold().foregroundColor(.white).padding().background(Rectangle().fill(Color(.label)))
        XCTAssertLessThan(try contrast(old, .dark), 20)
    }

    /// Lightest minus darkest gray (0-255) across the middle of the capsule,
    /// away from its rounded ends.
    private func contrast(_ view: some View, _ scheme: ColorScheme) throws -> Int {
        let renderer = ImageRenderer(content: view.environment(\.colorScheme, scheme))
        renderer.scale = 2
        let image = try XCTUnwrap(renderer.uiImage)
        let shot = XCTAttachment(image: image)
        shot.name = "toast-\(scheme)"
        shot.lifetime = .keepAlways
        add(shot)

        let cg = try XCTUnwrap(image.cgImage)
        let middle = try XCTUnwrap(cg.cropping(to: CGRect(x: cg.width / 4, y: cg.height / 4,
                                                          width: cg.width / 2, height: cg.height / 2)))
        var pixels = [UInt8](repeating: 0, count: middle.width * middle.height)
        let context = try XCTUnwrap(CGContext(data: &pixels, width: middle.width, height: middle.height,
                                              bitsPerComponent: 8, bytesPerRow: middle.width,
                                              space: CGColorSpaceCreateDeviceGray(),
                                              bitmapInfo: CGImageAlphaInfo.none.rawValue))
        context.draw(middle, in: CGRect(x: 0, y: 0, width: middle.width, height: middle.height))
        return Int(try XCTUnwrap(pixels.max())) - Int(try XCTUnwrap(pixels.min()))
    }
}
