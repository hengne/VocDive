import Foundation
import ApplicationServices
let app=AXUIElementCreateApplication(Int32(CommandLine.arguments[1])!)
AXUIElementSetAttributeValue(app,"AXManualAccessibility" as CFString,kCFBooleanTrue)
Thread.sleep(forTimeInterval:0.9)
func value(_ el: AXUIElement, _ key:String)->CFTypeRef? {
 var out:CFTypeRef?
 return AXUIElementCopyAttributeValue(el,key as CFString,&out) == .success ? out : nil
}
func walk(_ el: AXUIElement, _ depth:Int=0) {
 if depth>18 {return}
 let role=value(el,"AXRole") as? String ?? ""
 if role=="AXWindow" || role=="AXTextField" || role=="AXButton" || role=="AXStaticText" {
 print(role, (value(el,"AXTitle") as? String) ?? "", (value(el,"AXDescription") as? String) ?? "", (value(el,"AXValue") as? String) ?? "")
 }
 for child in value(el,"AXChildren") as? [AXUIElement] ?? []{walk(child,depth+1)}
}
print(AXIsProcessTrusted())
for window in value(app,"AXWindows") as? [AXUIElement] ?? []{walk(window)}
