// The window that the test on a Mac works in. The same one as on Windows.
import AppKit

/// Something to draw on.
final class Pad: NSView {
    let said = NSTextField(labelWithString: "blank")
    var lines = 0, moves = 0, start = NSPoint.zero
    override func mouseDown(with e: NSEvent) { start = e.locationInWindow; moves = 0 }
    override func mouseDragged(with e: NSEvent) { moves += 1 }
    override func mouseUp(with e: NSEvent) {
        lines += 1
        said.stringValue = "Drew \(lines): \(Int((e.locationInWindow.x - start.x).rounded())),\(Int((start.y - e.locationInWindow.y).rounded()))\(moves > 2 ? "" : " in a jump")"
    }
}

final class Form: NSObject, NSApplicationDelegate {
    let window = NSWindow(contentRect: NSRect(x: 200, y: 200, width: 420, height: 300), styleMask: [.titled, .closable], backing: .buffered, defer: false)
    let name = NSTextField(), pin = NSSecureTextField(), tick = NSButton(checkboxWithTitle: "Loud", target: nil, action: nil), out = NSTextField(labelWithString: "waiting"), notes = NSTextView()

    func applicationDidFinishLaunching(_: Notification) {
        window.title = "Moonwalk test"
        let go = NSButton(title: "Greet", target: self, action: #selector(greet))
        name.setAccessibilityLabel("Name")
        pin.setAccessibilityLabel("Pin")
        pin.stringValue = "hunter2"
        notes.setAccessibilityLabel("Notes")
        for (view, top, high) in [(name, 250, 24), (pin, 210, 24), (tick, 175, 24), (go, 135, 30), (out, 105, 22), (notes, 20, 70)] as [(NSView, Int, Int)] {
            view.frame = NSRect(x: 20, y: top, width: 240, height: high)
            window.contentView!.addSubview(view)
        }
        let pad = Pad(frame: NSRect(x: 290, y: 184, width: 120, height: 90))
        pad.said.frame = NSRect(x: 290, y: 155, width: 125, height: 22)
        window.contentView!.addSubview(pad)
        window.contentView!.addSubview(pad.said)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc func greet() { out.stringValue = "Hello \(name.stringValue) \(tick.state == .on ? "True" : "False")" }
}

let app = NSApplication.shared, form = Form()
app.setActivationPolicy(.regular)
app.delegate = form
app.run()
