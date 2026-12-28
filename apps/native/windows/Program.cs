using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Media;
using System.Runtime.InteropServices;
using System.Reflection;
using System.Text.Json;
using System.Threading.Channels;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class TableWindow : Form
{
    private readonly Channel<string> inbox = Channel.CreateUnbounded<string>();
    private readonly Dictionary<string, Bitmap> images = new();
    private readonly Dictionary<(float, FontStyle), Font> fonts = new();
    private readonly System.Windows.Forms.Timer timer = new();
    private readonly System.Windows.Forms.Timer display = new();
    private bool painting, sleeping;
    private readonly SoundPlayer player = new();
    private readonly Dictionary<string, byte[]> clips = new();
    private readonly System.Windows.Forms.Timer restoreMusic = new();
    private string song = "", songFile = "";
    [DllImport("winmm.dll", CharSet = CharSet.Unicode, EntryPoint = "mciSendStringW", ExactSpelling = true)]
    private static extern int Command(string command, IntPtr result = default, int length = 0, IntPtr callback = default);
    private void StopMusic()
    {
        restoreMusic.Stop();
        if (songFile.Length > 0)
        {
            Command("close qiluMusic");
            try { File.Delete(songFile); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
        songFile = ""; song = "";
    }
    private void SetMusic(string name)
    {
        if (name == song) return;
        StopMusic();
        if (name != "lake" && name != "table") return;
        song = name;
        songFile = Path.Combine(Path.GetTempPath(), "qilu-" + Guid.NewGuid() + ".mp3");
        using (var src = Asset(name + ".mp3"))
        using (var dst = new FileStream(songFile, FileMode.CreateNew, FileAccess.Write)) src.CopyTo(dst);
        if (Command($"open \"{songFile}\" type mpegvideo alias qiluMusic") == 0)
        {
            Command("setaudio qiluMusic volume to 160");
            Command("play qiluMusic repeat");
        }
    }
    // Mix contiguous 24 kHz mono clips before handing them to SoundPlayer.
    private byte[]? Mix(JsonElement data)
    {
        if (!data.TryGetProperty("mix", out var parts) || parts.GetArrayLength() == 0) return null;
        byte[]? buffer = null;
        foreach (var p in parts.EnumerateArray())
        {
            var name = p[0].GetString()!;
            if (!clips.TryGetValue(name, out var wav))
            {
                using var content = Asset(name + ".wav");
                wav = new byte[content.Length];
                content.ReadExactly(wav);
                clips[name] = wav;
            }
            var at = p[1].GetInt32();
            var gain = p[2].GetDouble();
            var n = (wav.Length - 44) / 2 - p[3].GetInt32();
            buffer ??= wav[..44];
            if (buffer.Length < 44 + 2 * (at + n)) Array.Resize(ref buffer, 44 + 2 * (at + n));
            var source = MemoryMarshal.Cast<byte, short>(wav.AsSpan(44));
            var target = MemoryMarshal.Cast<byte, short>(buffer.AsSpan(44));
            for (int i = 0; i < n; i++) target[i + at] = (short)Math.Clamp(target[i + at] + (int)Math.Round(source[i] * gain), -32768, 32767);
        }
        if (buffer != null)
        {
            BitConverter.TryWriteBytes(buffer.AsSpan(4), buffer.Length - 8);
            BitConverter.TryWriteBytes(buffer.AsSpan(40), buffer.Length - 44);
        }
        return buffer;
    }
    private string turn = "", background = "";
    private JsonElement frame;
    private string status = "齐鲁够级  ·  正在摆桌";
    private bool ready;

    private static Stream Asset(string name) =>
        Assembly.GetExecutingAssembly().GetManifestResourceStream(name) ?? throw new FileNotFoundException(name);

    internal TableWindow()
    {
        Text = "齐鲁够级 · 单机版";
        Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!);
        BackColor = Color.FromArgb(9, 45, 44);
        ClientSize = new Size(1200, 750);
        MinimumSize = new Size(820, 550);
        DoubleBuffered = true;
        ResizeRedraw = true;
        restoreMusic.Tick += (_, _) => { restoreMusic.Stop(); if (song != "") Command("setaudio qiluMusic volume to 160"); };
        StartPosition = FormStartPosition.CenterScreen;
        timer.Tick += (_, _) => { timer.Stop(); SendEvent("tick"); };
        display.Tick += (_, _) =>
        {
            display.Stop();
            if (sleeping || painting || ClientSize.Width <= 0 || ClientSize.Height <= 0) return;
            painting = true;
            SendEvent("frame");
        };
        Shown += (_, _) => { ready = true; SendEvent("load"); _ = Task.Run(RunEngine); };
        Resize += (_, _) => SendEvent("resize");
        Deactivate += (_, _) => { sleeping = true; display.Stop(); timer.Stop(); player.Stop(); StopMusic(); SendEvent("suspend"); };
        Activated += (_, _) => { sleeping = false; SendEvent("wake"); };
        MouseDown += (_, e) => SendEvent("down", e.Location);
        MouseMove += (_, e) => { if (e.Button == MouseButtons.Left) SendEvent("drag", e.Location); };
        MouseUp += (_, e) => SendEvent("up", e.Location);
        KeyDown += (_, e) =>
        {
            if (!e.Alt && !e.Control && e.KeyCode is Keys.Escape or Keys.Enter or Keys.H or Keys.G or Keys.Z or Keys.P or Keys.M)
            {
                SendEvent(e.KeyCode == Keys.Enter ? "key:enter" : "key:" + e.KeyCode.ToString().ToLowerInvariant()); e.SuppressKeyPress = true;
            }
        };
        FormClosed += (_, _) => { ready = false; display.Stop(); timer.Stop(); inbox.Writer.TryComplete(); StopMusic(); player.Stop(); player.Stream?.Dispose(); player.Dispose(); restoreMusic.Dispose(); };
    }

    private void SendEvent(string kind, Point pt = default)
    {
        if (!ready || ClientSize.Width <= 0 || ClientSize.Height <= 0) return;
        inbox.Writer.TryWrite(JsonSerializer.Serialize(new object[] { kind, ClientSize.Width, ClientSize.Height, pt.X, pt.Y, "", new int[4], Environment.TickCount64, DeviceDpi / 96.0 }));
    }

    // One ordered worker owns the interpreter. The UI thread never runs a bot.
    private async Task RunEngine()
    {
        try
        {
            using var js = new Jint.Engine();
            using var reader = new StreamReader(Asset("game.js"));
            js.Execute(reader.ReadToEnd());
            var send = js.Evaluate("Qilu.dispatch");
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "QiluGouji");
            string path = Path.Combine(dir, "solo.json");
            Directory.CreateDirectory(dir);
            await foreach (var input in inbox.Reader.ReadAllAsync())
            {
                string message = input;
                if (input.StartsWith("[\"load\"") && File.Exists(path))
                {
                    var fields = JsonSerializer.Deserialize<JsonElement[]>(input)!;
                    fields[5] = JsonSerializer.SerializeToElement(File.ReadAllText(path));
                    message = JsonSerializer.Serialize(fields);
                }
                var next = JsonSerializer.Deserialize<JsonElement>(js.Invoke(send, message).ToString());
                if (next.TryGetProperty("save", out var save))
                {
                    try
                    {
                        File.WriteAllText(path + ".new", save.GetString());
                        File.Move(path + ".new", path, true);
                    }
                    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                    {
                        BeginInvoke(() => SendEvent("saveError"));
                    }
                }
                var wav = Mix(next);
                if (!IsDisposed) BeginInvoke(() => ShowFrame(next, wav));
            }
        }
        catch (Exception e)
        {
            if (!IsDisposed) BeginInvoke(() => { status = "无法载入牌局  " + e.Message; Invalidate(); });
        }
    }

    private void ShowFrame(JsonElement value, byte[]? wav)
    {
        status = "";
        frame = value;
        bool repaintOnly = frame.GetProperty("repaintOnly").GetBoolean();
        if (repaintOnly) painting = false;
        int redraw = frame.GetProperty("redraw").GetInt32();
        display.Stop();
        if (!sleeping && !painting && redraw > 0)
        {
            display.Interval = redraw;
            display.Start();
        }
        Invalidate();
        if (repaintOnly || sleeping) return;
        int ms = frame.GetProperty("after").GetInt32();
        string id = frame.GetProperty("turn").GetString()!;
        if (ms == 0 || id != turn) timer.Stop();
        if (ms > 0 && !timer.Enabled) { timer.Interval = ms; timer.Start(); }
        turn = id;
        try
        {
            if (frame.GetProperty("stopAudio").GetBoolean()) player.Stop();
            SetMusic(frame.GetProperty("music").GetString() ?? "");
            if (wav != null)
            {
                player.Stop(); player.Stream?.Dispose(); player.Stream = new MemoryStream(wav); player.Play();
                if (song != "")
                {
                    Command("setaudio qiluMusic volume to 64");
                    restoreMusic.Stop();
                    restoreMusic.Interval = wav.Length / 48 + 90;
                    restoreMusic.Start();
                }
            }
        }
        catch (Exception) {/* A missing audio device must not interrupt the hand. */}
    }

    private static Color ColorOf(JsonElement value)
    {
        var s = value.GetString()!;
        uint n = uint.Parse(s, NumberStyles.HexNumber);
        return Color.FromArgb(unchecked((int)(s.Length == 6 ? n | 0xff000000 : n)));
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        if (status != "") { g.DrawString(status, Font, Brushes.White, 20, 20); return; }
        float scale = frame.GetProperty("scale").GetSingle();
        g.ScaleTransform(scale, scale);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.InterpolationMode = InterpolationMode.Bilinear;
        g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
        using var style = new StringFormat
        {
            Alignment = StringAlignment.Center,
            LineAlignment = StringAlignment.Center,
            FormatFlags = StringFormatFlags.NoWrap
        };
        foreach (var item in frame.GetProperty("ops").EnumerateArray())
        {
            float x = item[1].GetSingle(), y = item[2].GetSingle(), w = item[3].GetSingle(), h = item[4].GetSingle();
            var s = item[5].GetString()!;
            switch (item[0].GetInt32())
            {
                case 0:
                    using (var brush = new SolidBrush(ColorOf(item[5])))
                    {
                        float d = item[6].GetSingle() * 2;
                        if (d == 0) g.FillRectangle(brush, x, y, w, h);
                        else
                        {
                            using var path = new GraphicsPath();
                            path.AddArc(x, y, d, d, 180, 90);
                            path.AddArc(x + w - d, y, d, d, 270, 90);
                            path.AddArc(x + w - d, y + h - d, d, d, 0, 90);
                            path.AddArc(x, y + h - d, d, d, 90, 90);
                            path.CloseFigure();
                            g.FillPath(brush, path);
                        }
                    }
                    break;
                case 1:
                    if (!images.TryGetValue(s, out var bitmap))
                    {
                        if (s.EndsWith(".jpg"))
                        {
                            if (images.Remove(background, out var old)) old.Dispose();
                            background = s;
                        }
                        using var stream = Asset(s);
                        using var original = Image.FromStream(stream);
                        images[s] = bitmap = new Bitmap(original);
                    }
                    var alpha = item[6].GetSingle();
                    var angle = item.GetArrayLength() > 7 ? item[7].GetSingle() : 0f;
                    if (angle == 0 && alpha == 1) g.DrawImage(bitmap, x, y, w, h);
                    else
                    {
                        var saved = g.Save();
                        if (angle != 0)
                        {
                            g.TranslateTransform(x + w / 2, y + h / 2);
                            g.RotateTransform(angle * 180f / MathF.PI);
                            g.TranslateTransform(-x - w / 2, -y - h / 2);
                        }
                        using var attr = new ImageAttributes();
                        attr.SetColorMatrix(new ColorMatrix { Matrix33 = alpha });
                        var dst = Rectangle.Round(new RectangleF(x, y, w, h));
                        if (dst.Width > 0 && dst.Height > 0) g.DrawImage(bitmap, dst, 0, 0, bitmap.Width, bitmap.Height, GraphicsUnit.Pixel, attr);
                        g.Restore(saved);
                    }
                    break;
                case 2:
                    var weight = item[7].GetInt32() == 1 ? FontStyle.Bold : FontStyle.Regular;
                    Font Choose(float px)
                    {
                        if (!fonts.TryGetValue((px, weight), out var font))
                            fonts[(px, weight)] = font = new Font("Microsoft YaHei UI", px, weight, GraphicsUnit.Pixel);
                        return font;
                    }
                    var f = Choose(h);
                    var measured = g.MeasureString(s, f).Width;
                    if (measured > w) f = Choose(Math.Max(1, MathF.Floor(h * w / measured)));
                    using (var brush = new SolidBrush(ColorOf(item[6]))) g.DrawString(s, f, brush, new PointF(x, y), style);
                    break;
            }
        }
    }
    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        using var window = new TableWindow();
        Application.Run(window);
    }
}
