import ApplicationServices
import Foundation
// Only compare the target PID. Never request desktop text or pixels.
guard CommandLine.arguments.count == 4,
      let x = Float(CommandLine.arguments[1]),
      let y = Float(CommandLine.arguments[2]),
      let expected = Int32(CommandLine.arguments[3]),
      AXIsProcessTrusted() else { exit(2) }
var element: AXUIElement?
let status = AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), x, y, &element)
guard status == .success, let target = element else { exit(3) }
var pid: pid_t = 0
guard AXUIElementGetPid(target, &pid) == .success, pid == expected else { exit(4) }
