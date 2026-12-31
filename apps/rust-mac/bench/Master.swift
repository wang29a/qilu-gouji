import Foundation
import JavaScriptCore

// Use the same JS runtime as Mac.swift. Parse the states once, outside
// the timer. Alternate between engines so first-run costs are shared.
let inputs = Array(CommandLine.arguments.dropFirst())
let context = JSContext()!
context.exceptionHandler = { _, error in
  FileHandle.standardError.write(Data(("JS failure " + (error?.toString() ?? "") + "\n").utf8))
  exit(1)
}
func load(_ name: String) throws -> String {
  return try String(contentsOfFile: name, encoding: .utf8)
}
context.evaluateScript("const positions = " + (try load(inputs[0])))
let count = Int(context.evaluateScript("positions.length").toInt32())
let engines = try inputs.dropFirst().map { path -> JSValue in
  let source = try load(path)
  return context.evaluateScript("(function(){\n" + source +
    "\nreturn function(i){const s=positions[i]; return Bot.chooseBotAction(s,s.turnSubState.actor,Bot.level || 'master')} })()")!
}
for index in 0..<min(24,count) {
  for engine in engines { _ = engine.call(withArguments: [index]) }
}
for index in 0..<count {
  try autoreleasepool {
    let initial = context.evaluateScript("JSON.stringify(positions[\(index)])").toString()
    for offset in 0..<engines.count {
      let id = (index+offset) % engines.count
      let arguments: [Any] = [index]
      let start = DispatchTime.now().uptimeNanoseconds
      let action = engines[id].call(withArguments: arguments)!
      let ns = DispatchTime.now().uptimeNanoseconds-start
      precondition(context.evaluateScript("JSON.stringify(positions[\(index)])").toString() == initial)
      let result: [String:Any] = ["index":index,"engine":id,"ns":ns,"action":action.toDictionary()!]
      let bytes = try JSONSerialization.data(withJSONObject:result)
      print(String(decoding:bytes,as:UTF8.self))
    }
  }
}
