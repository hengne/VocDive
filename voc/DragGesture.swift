import ApplicationServices
import Foundation

// An opt-in macOS integration test. Never click outside the test process.
let args = Array(CommandLine.arguments.dropFirst())
guard args.count == 5, let pid = Int32(args[0]), pid == getppid(),
      let x = Double(args[1]), let y = Double(args[2]),
      let tx = Double(args[3]), let ty = Double(args[4]),
      AXIsProcessTrusted(), CGPreflightPostEventAccess(),
      let original = CGEvent(source: nil)?.location,
      !CGEventSource.buttonState(.combinedSessionState, button: .left) else { exit(2) }
func post(_ kind: CGEventType, _ p: CGPoint) {
    CGEvent(mouseEventSource: nil, mouseType: kind, mouseCursorPosition: p, mouseButton: .left)?.post(tap: .cghidEventTap)
}
func run() -> Int32 {
    let start = CGPoint(x: x, y: y)
    var element: AXUIElement?
    guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), Float(x), Float(y), &element) == .success,
          let target = element else { return 3 }
    var owner: pid_t = 0
    guard AXUIElementGetPid(target, &owner) == .success, owner == pid else { return 4 }
    post(.mouseMoved, start)
    usleep(70000)
    var current = start
    post(.leftMouseDown, start)
    defer {
        post(.leftMouseUp, current)
        usleep(90000)
        post(.mouseMoved, original)
    }
    usleep(90000)
    if x == tx && y == ty { return 0 }
    for i in 1...20 {
        guard let p = CGEvent(source: nil)?.location,
              abs(p.x-current.x) < 4, abs(p.y-current.y) < 4 else { return 5 }
        current = CGPoint(x: x+(tx-x)*Double(i)/20, y: y+(ty-y)*Double(i)/20)
        post(.leftMouseDragged, current)
        usleep(25000)
    }
    return 0
}
exit(run())
