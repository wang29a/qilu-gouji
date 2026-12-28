using System.Text.Json;
using System.Diagnostics;
using var js = new Jint.Engine();
js.Execute(File.ReadAllText(args[0]));
var send = js.Evaluate("Qilu.dispatch");
JsonElement frame = default;
void call(string type, double x = 0, double y = 0)
{
    string input = JsonSerializer.Serialize(new object[] { type, 1080, 600, x, y });
    frame = JsonSerializer.Deserialize<JsonElement>(js.Invoke(send, input).ToString());
}
void click(string label)
{
    var b = frame.GetProperty("ops").EnumerateArray().First(t => t[5].GetString() == label);
    var scale = frame.GetProperty("scale").GetDouble();
    bool image = b[0].GetInt32() == 1;
    var x = (b[1].GetDouble() + (image ? b[3].GetDouble() / 2 : 0)) * scale;
    var y = (b[2].GetDouble() + (image ? b[4].GetDouble() / 2 : 0)) * scale;
    call("down", x, y); call("up", x, y);
}
call("load"); click("quick.png"); click("托管");
var ms = new List<double>();
for (int i = 0; i < 600 && frame.GetProperty("after").GetInt32() > 0; i++)
{
    var watch = Stopwatch.StartNew();
    call("tick"); ms.Add(watch.Elapsed.TotalMilliseconds);
}
ms.Sort(); Console.WriteLine("Jint steps=" + ms.Count + " p95=" + ms[(int)(ms.Count * 0.95)] + " max=" + ms.Last());
click("下一局");
Console.WriteLine("Round 2 OK");
