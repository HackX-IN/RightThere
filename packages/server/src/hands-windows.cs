// The mouse, the keyboard and pictures of one window, and the watch over the owner's own hands.
// Compiled by hands-windows.ps1 on the PowerShell of Windows itself: nothing newer than C# 5.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

/** The owner touched the mouse or a key, so nothing more may be sent. */
public class Taken : Exception { public Taken() : base("taken") { } }

public static class Hands {
  [StructLayout(LayoutKind.Sequential)] struct Place { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] struct Box { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential)]
  struct MouseHook { public Place Point; public uint Data; public uint Flags; public uint Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)]
  struct KeyHook { public uint Key; public uint Scan; public uint Flags; public uint Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)]
  struct Message { public IntPtr Window; public uint Id; public IntPtr W; public IntPtr L; public uint Time; public Place Point; public uint Private; }
  [StructLayout(LayoutKind.Sequential)]
  struct MouseInput { public int X; public int Y; public int Data; public uint Flags; public uint Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Sequential)]
  struct KeyInput { public ushort Key; public ushort Scan; public uint Flags; public uint Time; public IntPtr Extra; }
  [StructLayout(LayoutKind.Explicit)]
  struct Either { [FieldOffset(0)] public MouseInput Mouse; [FieldOffset(0)] public KeyInput Key; }
  [StructLayout(LayoutKind.Sequential)] struct Input { public uint Type; public Either Data; }

  delegate IntPtr Hook(int code, IntPtr what, IntPtr data);
  delegate bool EachWindow(IntPtr window, IntPtr data);

  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int kind, Hook hook, IntPtr module, uint thread);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr what, IntPtr data);
  [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
  [DllImport("user32.dll")] static extern int GetMessage(out Message message, IntPtr window, uint from, uint to);
  [DllImport("user32.dll")] static extern bool PostThreadMessage(uint thread, uint message, IntPtr w, IntPtr l);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, Input[] inputs, int size);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out Place place);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Box box);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int what, out Box box, int size);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr canvas, uint flags);
  [DllImport("user32.dll")] static extern bool EnumWindows(EachWindow each, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EachWindow each, IntPtr data);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint which);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Place place);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int process);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int index);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);

  // ---- The owner's hands ----

  const uint KeyUp = 0x80;
  // On all that RightThere sends. A mouse that is shared between computers and a remote desktop also
  // arrive as input made by a program, so the sign says whose it is and not the flag of Windows.
  static readonly IntPtr Own = new IntPtr(0x52544852);
  const int Escape = 0x1B, Nudge = 6;
  static volatile bool taken = true;
  static readonly object Speaking = new object();
  static readonly Hook OnMouse = MouseMoved, OnKey = KeyPressed;
  static uint watcher;
  static int moved, lastMove, lastSaid;
  static bool escapeDown;

  public static void Say(string line) {
    lock (Speaking) { Console.Out.WriteLine(line); Console.Out.Flush(); }
  }

  // Read apart from the work, so that a stop is heard in the middle of an action.
  static readonly BlockingCollection<string> Lines = new BlockingCollection<string>();
  public static void Listen() {
    var thread = new Thread(delegate() {
      string line;
      while ((line = Console.In.ReadLine()) != null) {
        if (line.StartsWith("{\"action\":\"halt\"")) { taken = true; Release(); }
        else Lines.Add(line);
      }
      // RightThere is gone.
      taken = true; Release();
      Lines.CompleteAdding();
    });
    thread.IsBackground = true;
    thread.Start();
  }
  public static string Next() {
    string line;
    return Lines.TryTake(out line, Timeout.Infinite) ? line : null;
  }

  // Only that something was touched, and whether it was Esc, ever leaves this method.
  static void Touched(bool escape, uint time) {
    taken = true;
    int now = Environment.TickCount;
    if (!escape && now - lastSaid < 50) return;
    lastSaid = now;
    int late = Math.Max(0, now - unchecked((int)time));
    // Windows drops a hook that is slow to return.
    ThreadPool.QueueUserWorkItem(delegate {
      Release();
      Say("{\"touch\":\"" + (escape ? "escape" : "input") + "\",\"late\":" + late + "}");
    });
  }

  static IntPtr MouseMoved(int code, IntPtr what, IntPtr data) {
    if (code >= 0) {
      var now = (MouseHook)Marshal.PtrToStructure(data, typeof(MouseHook));
      if (now.Extra != Own) {
        if (what.ToInt32() != 0x200) Touched(false, now.Time);
        else {
          // A desk that is bumped moves the mouse a little, too.
          Place at;
          GetCursorPos(out at);
          if (unchecked((int)now.Time - lastMove) > 500) moved = 0;
          lastMove = unchecked((int)now.Time);
          moved += Math.Abs(now.Point.X - at.X) + Math.Abs(now.Point.Y - at.Y);
          if (moved >= Nudge) Touched(false, now.Time);
        }
      }
    }
    return CallNextHookEx(IntPtr.Zero, code, what, data);
  }

  static IntPtr KeyPressed(int code, IntPtr what, IntPtr data) {
    if (code >= 0) {
      var now = (KeyHook)Marshal.PtrToStructure(data, typeof(KeyHook));
      if (now.Extra != Own) {
        bool up = (now.Flags & KeyUp) != 0, escape = now.Key == Escape;
        // A key that is held repeats itself, and that is not a second press.
        if (!up && !(escape && escapeDown)) Touched(escape, now.Time);
        if (escape) escapeDown = !up;
      }
    }
    return CallNextHookEx(IntPtr.Zero, code, what, data);
  }

  public static void Watch() {
    if (watcher != 0) return;
    var ready = new ManualResetEvent(false);
    bool works = false;
    var thread = new Thread(delegate() {
      SetThreadDpiAwarenessContext(new IntPtr(-4));
      IntPtr module = GetModuleHandle(null);
      IntPtr mouse = SetWindowsHookEx(14, OnMouse, module, 0), keys = SetWindowsHookEx(13, OnKey, module, 0);
      works = mouse != IntPtr.Zero && keys != IntPtr.Zero;
      moved = 0; escapeDown = false;
      if (works) watcher = GetCurrentThreadId();
      ready.Set();
      Message message;
      while (works && GetMessage(out message, IntPtr.Zero, 0, 0) > 0) { }
      if (mouse != IntPtr.Zero) UnhookWindowsHookEx(mouse);
      if (keys != IntPtr.Zero) UnhookWindowsHookEx(keys);
    });
    thread.IsBackground = true;
    thread.Priority = ThreadPriority.Highest;
    thread.Start();
    ready.WaitOne(5000);
    if (!works) throw new Exception("Windows gave no hook.");
  }

  public static void Unwatch() {
    taken = true;
    if (watcher != 0) PostThreadMessage(watcher, 0x12, IntPtr.Zero, IntPtr.Zero);
    watcher = 0;
  }

  // Said when the owner's hands have rested. Without the watch nothing may be sent.
  public static void Arm() { if (watcher != 0) taken = false; }

  static void Check() { if (taken || watcher == 0) throw new Taken(); }

  // ---- What the bot sends ----

  static readonly HashSet<ushort> KeysDown = new HashSet<ushort>();
  static readonly HashSet<uint> ButtonsDown = new HashSet<uint>();

  // How much of this action went out. A move of the mouse alone changes nothing.
  public static int Sent;

  static void Send(Input input) {
    if (input.Type == 0) input.Data.Mouse.Extra = Own;
    else input.Data.Key.Extra = Own;
    if (SendInput(1, new[] { input }, Marshal.SizeOf(typeof(Input))) != 1)
      throw new Refused("Windows does not let RightThere control this program. It may run as administrator.");
  }

  static void Mouse(uint flags, int data) {
    if (flags != 1) Sent++;
    var input = new Input { Type = 0 };
    input.Data.Mouse = new MouseInput { Flags = flags, Data = data };
    Send(input);
  }

  static void Key(ushort key, ushort scan, uint flags) {
    Sent++;
    var input = new Input { Type = 1 };
    input.Data.Key = new KeyInput { Key = key, Scan = scan, Flags = flags };
    Send(input);
  }

  // Buttons: 1 left, 2 right, 3 middle. The flag for "up" is twice the one for "down".
  static uint ButtonFlag(int button) { return button == 2 ? 0x8u : button == 3 ? 0x20u : 0x2u; }

  public static void Release() {
    lock (KeysDown) {
      foreach (var key in KeysDown) try { Key(key, 0, 2); } catch (Exception) { }
      KeysDown.Clear();
      foreach (var flag in ButtonsDown) try { Mouse(flag * 2, 0); } catch (Exception) { }
      ButtonsDown.Clear();
    }
  }

  static void Hold(ushort key) { lock (KeysDown) { Check(); KeysDown.Add(key); Key(key, 0, Extended(key)); } }
  static void Let(ushort key) { lock (KeysDown) { if (KeysDown.Remove(key)) Key(key, 0, 2 | Extended(key)); } }
  static void Down(uint flag) { lock (KeysDown) { Check(); ButtonsDown.Add(flag); Mouse(flag, 0); } }
  static void Up(uint flag) { lock (KeysDown) { if (ButtonsDown.Remove(flag)) Mouse(flag * 2, 0); } }
  static uint Extended(ushort key) { return (key >= 0x21 && key <= 0x28) || key == 0x2D || key == 0x2E ? 1u : 0u; }

  static void Move(int x, int y) {
    Check();
    // All screens together, from 0 to 65535. A screen left of the first one has negative places.
    int left = GetSystemMetrics(76), top = GetSystemMetrics(77);
    double width = GetSystemMetrics(78), height = GetSystemMetrics(79);
    Place before;
    GetCursorPos(out before);
    var input = new Input { Type = 0 };
    input.Data.Mouse = new MouseInput {
      X = (int)Math.Ceiling((x - left) * 65536.0 / width), Y = (int)Math.Ceiling((y - top) * 65536.0 / height),
      Flags = 0x8000 | 0x4000 | 0x1
    };
    Send(input);
    Thread.Sleep(15);
    Place at;
    GetCursorPos(out at);
    if (Math.Abs(at.X - x) > 2 || Math.Abs(at.Y - y) > 2) {
      Check();
      // Programs that share one mouse between computers hold the pointer still while it is on the other one.
      if (at.X == before.X && at.Y == before.Y) throw new Refused("Another program holds the mouse still, such as one that shares it with a second computer. Ask the owner to bring the mouse back to this computer. Do not try again before that.");
      throw new Refused("The mouse did not arrive there. Take a new screenshot.");
    }
  }

  // ---- One window ----

  static bool Owns(IntPtr window, IntPtr other) {
    if (other == IntPtr.Zero) return false;
    if (other == window || GetAncestor(other, 3) == window || GetAncestor(other, 2) == window) return true;
    // An open menu belongs to nobody, but to the same program.
    int mine, its;
    GetWindowThreadProcessId(window, out mine);
    GetWindowThreadProcessId(other, out its);
    var name = new StringBuilder(64);
    GetClassName(GetAncestor(other, 2), name, name.Capacity);
    return mine == its && name.ToString() == "#32768";
  }

  static Rectangle Shape(IntPtr window) {
    Box box;
    // Without the see-through edge around a window.
    if (DwmGetWindowAttribute(window, 9, out box, Marshal.SizeOf(typeof(Box))) != 0) GetWindowRect(window, out box);
    return Rectangle.FromLTRB(box.Left, box.Top, box.Right, box.Bottom);
  }

  // The window and what it opened over itself, such as menus and questions, the topmost first.
  static List<IntPtr> Layers(IntPtr window) {
    var found = new List<IntPtr>();
    EnumWindows(delegate(IntPtr one, IntPtr data) {
      if (one != window && IsWindowVisible(one) && !IsIconic(one) && Owns(window, one) && !Shape(one).IsEmpty) found.Add(one);
      return true;
    }, IntPtr.Zero);
    found.Add(window);
    return found;
  }

  static Rectangle Area(IntPtr window) {
    var area = Shape(window);
    foreach (var one in Layers(window)) area = Rectangle.Union(area, Shape(one));
    return area;
  }

  // Checked right before each use, because a window id can belong to another program by now.
  public static IntPtr Target(string id, string[] allowed, bool front) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    var window = new IntPtr(long.Parse(id));
    if (!IsWindow(window) || !IsWindowVisible(window)) throw new Refused("This window is closed.");
    string path = Apps.PathOf(AutomationElement.FromHandle(window));
    if (path == "" || !Array.Exists(allowed, one => string.Equals(one, path, StringComparison.OrdinalIgnoreCase)))
      throw new Refused("The owner has not allowed the program of this window.");
    if (!front) {
      if (IsIconic(window)) { ShowWindow(window, 4); Thread.Sleep(300); }
      return window;
    }
    for (int i = 0; i < 12 && !Owns(window, GetForegroundWindow()); i++) {
      Check();
      if (i == 0 && IsIconic(window)) ShowWindow(window, 9);
      // Windows lets only the program that had the last input bring a window to the front.
      if (i == 1) Mouse(1, 0);
      SetForegroundWindow(window);
      Thread.Sleep(40);
    }
    if (!Owns(window, GetForegroundWindow()))
      throw new Refused("This window could not be brought to the front. Another one is in the way.");
    return window;
  }

  static string Quote(string text) {
    var json = new StringBuilder("\"");
    foreach (char c in text ?? "") {
      if (c == '"' || c == '\\') json.Append('\\').Append(c);
      else if (c < ' ' || c > '~') json.Append("\\u").Append(((int)c).ToString("x4"));
      else json.Append(c);
    }
    return json.Append('"').ToString();
  }

  static string Bounds(Rectangle area) {
    return "[" + area.X + "," + area.Y + "," + area.Width + "," + area.Height + "]";
  }

  // Password boxes are painted over, wherever Windows can name them.
  static void Hide(IntPtr window, Graphics canvas, Rectangle area) {
    var secret = new List<Rectangle>();
    var boxes = AutomationElement.FromHandle(window).FindAll(TreeScope.Descendants,
      new PropertyCondition(AutomationElement.IsPasswordProperty, true));
    foreach (AutomationElement box in boxes) {
      var at = box.Current.BoundingRectangle;
      if (!at.IsEmpty) secret.Add(Rectangle.FromLTRB((int)at.Left, (int)at.Top, (int)at.Right, (int)at.Bottom));
    }
    EnumChildWindows(window, delegate(IntPtr child, IntPtr data) {
      var name = new StringBuilder(64);
      GetClassName(child, name, name.Capacity);
      if (name.ToString().IndexOf("edit", StringComparison.OrdinalIgnoreCase) >= 0 && (GetWindowLong(child, -16) & 0x20) != 0)
        secret.Add(Shape(child));
      return true;
    }, IntPtr.Zero);
    foreach (var one in secret) canvas.FillRectangle(Brushes.Black, one.X - area.X, one.Y - area.Y, one.Width, one.Height);
  }

  static Bitmap Picture(IntPtr window, out Rectangle area) {
    area = Area(window);
    if (area.Width < 1 || area.Height < 1 || area.Width > 16000 || area.Height > 16000)
      throw new Refused("This window has no picture.");
    var whole = new Bitmap(area.Width, area.Height, PixelFormat.Format32bppRgb);
    var layers = Layers(window);
    layers.Reverse();
    using (var canvas = Graphics.FromImage(whole)) {
      foreach (var layer in layers) {
        Box box;
        GetWindowRect(layer, out box);
        var shape = Shape(layer);
        if (box.Right <= box.Left || box.Bottom <= box.Top) continue;
        using (var one = new Bitmap(box.Right - box.Left, box.Bottom - box.Top, PixelFormat.Format32bppRgb)) {
          using (var its = Graphics.FromImage(one)) {
            IntPtr device = its.GetHdc();
            // Asks the window to draw itself, so nothing that lies over it can get in.
            bool drawn = PrintWindow(layer, device, 2);
            its.ReleaseHdc(device);
            if (!drawn) throw new Refused("This window does not let itself be shown.");
          }
          canvas.DrawImage(one, new Rectangle(shape.X - area.X, shape.Y - area.Y, shape.Width, shape.Height),
            new Rectangle(shape.X - box.Left, shape.Y - box.Top, shape.Width, shape.Height), GraphicsUnit.Pixel);
        }
        Hide(layer, canvas, area);
      }
    }
    return whole;
  }

  static Bitmap Scale(Bitmap from, Rectangle part, int width, int height) {
    var to = new Bitmap(width, height, PixelFormat.Format24bppRgb);
    using (var canvas = Graphics.FromImage(to)) {
      canvas.InterpolationMode = width < part.Width ? InterpolationMode.HighQualityBicubic : InterpolationMode.NearestNeighbor;
      canvas.PixelOffsetMode = PixelOffsetMode.Half;
      canvas.DrawImage(from, new Rectangle(0, 0, width, height), part, GraphicsUnit.Pixel);
    }
    return to;
  }

  // How bright each of 48 x 32 fields is. Enough to notice that a window looks different now.
  static string Look(Bitmap whole) {
    var hex = new StringBuilder(48 * 32 * 2);
    using (var small = Scale(whole, new Rectangle(0, 0, whole.Width, whole.Height), 48, 32))
      for (int y = 0; y < 32; y++)
        for (int x = 0; x < 48; x++) {
          var c = small.GetPixel(x, y);
          hex.Append(((c.R * 3 + c.G * 6 + c.B) / 10).ToString("x2"));
        }
    return hex.ToString();
  }

  public static string Capture(IntPtr window, int[] region, int maxSide, int maxPixels) {
    Rectangle area;
    using (var whole = Picture(window, out area)) {
      string said = "\"bounds\":" + Bounds(area) + ",\"look\":\"" + Look(whole) + "\"";
      if (maxSide == 0) return "{" + said + "}";
      var part = new Rectangle(0, 0, area.Width, area.Height);
      if (region != null) part = Rectangle.Intersect(part, new Rectangle(region[0], region[1], region[2], region[3]));
      if (part.Width < 1 || part.Height < 1) throw new Refused("This part is outside the window.");
      double factor = Math.Min(1.0, Math.Min((double)maxSide / Math.Max(part.Width, part.Height),
        Math.Sqrt((double)maxPixels / ((double)part.Width * part.Height))));
      int width = Math.Max(1, (int)(part.Width * factor)), height = Math.Max(1, (int)(part.Height * factor));
      using (var shown = Scale(whole, part, width, height))
      using (var file = new MemoryStream()) {
        shown.Save(file, ImageFormat.Png);
        return "{" + said + ",\"size\":[" + width + "," + height + "],\"image\":\"" + Convert.ToBase64String(file.ToArray()) + "\"}";
      }
    }
  }

  static void Same(IntPtr window, int[] bounds) {
    var area = Area(window);
    if (area.X != bounds[0] || area.Y != bounds[1] || area.Width != bounds[2] || area.Height != bounds[3])
      throw new Refused("The window has moved or changed its size. Take a new screenshot.");
  }

  // The part under a place or with the keyboard, and what it lies in, down to the button.
  static string Describe(AutomationElement element) {
    var names = new List<string>();
    string kind = "";
    bool secret = false, edits = false;
    for (int i = 0; i < 4 && element != null; i++) {
      var now = element.Current;
      string its = now.ControlType.ProgrammaticName.Replace("ControlType.", "");
      if (its == "Window" || its == "Pane" && i > 0) break;
      if (i == 0) { kind = its; edits = its == "Edit" || its == "Document"; secret = Apps.IsSecret(element); }
      // Its own name always comes first, also when it has none.
      if (!secret && (i == 0 || !string.IsNullOrEmpty(now.Name))) names.Add(now.Name == null ? "" : now.Name.Length > 200 ? now.Name.Substring(0, 200) : now.Name);
      if (its == "Button" || its == "MenuItem" || its == "Hyperlink" || its == "SplitButton" || its == "TabItem") break;
      element = TreeWalker.ControlViewWalker.GetParent(element);
    }
    return "{\"kind\":" + Quote(kind) + ",\"names\":[" + string.Join(",", names.ConvertAll<string>(Quote).ToArray())
      + "],\"edits\":" + (edits ? "true" : "false") + ",\"secret\":" + (secret ? "true" : "false") + "}";
  }

  static void Inside(IntPtr window, int x, int y) {
    if (!Owns(window, WindowFromPoint(new Place { X = x, Y = y })))
      throw new Refused("Something else is over the window at this place. Take a new screenshot.");
  }

  static AutomationElement Focus(IntPtr window) {
    var element = AutomationElement.FocusedElement;
    int its, mine;
    GetWindowThreadProcessId(window, out mine);
    its = element == null ? 0 : element.Current.ProcessId;
    // The frame of a Store app belongs to the system, and what is in it to the app.
    if (its != mine && Apps.PathOf(AutomationElement.FromHandle(window)) != Apps.ProgramPath(its))
      throw new Refused("The keyboard is not in this window. Click into it first.");
    return element;
  }

  static void NotSecret(IntPtr window) {
    var element = Focus(window);
    if (element != null && Apps.IsSecret(element)) throw new Refused("Only the owner types passwords.");
  }

  public static string At(IntPtr window, int[] bounds, int x, int y) {
    Same(window, bounds);
    Inside(window, x, y);
    return "{\"part\":" + Describe(Under(x, y)) + "}";
  }

  // In newer programs, such as Paint and Notepad, Windows only finds the empty pane around everything.
  // The last child is drawn on top, so that one is followed, also when an earlier one has a name.
  static AutomationElement Under(int x, int y) {
    var element = AutomationElement.FromPoint(new System.Windows.Point(x, y));
    if (element.Current.ControlType != ControlType.Pane) return element;
    for (int depth = 0; depth < 40; depth++) {
      AutomationElement top = null;
      foreach (AutomationElement child in element.FindAll(TreeScope.Children, Condition.TrueCondition)) {
        var now = child.Current;
        if (!now.IsOffscreen && now.BoundingRectangle.Contains(x, y)) top = child;
      }
      if (top == null) break;
      element = top;
    }
    return element;
  }

  public static string Focused(IntPtr window) { return "{\"part\":" + Describe(Focus(window)) + "}"; }

  public static void Click(IntPtr window, int[] bounds, int x, int y, int button, int count, int[] with) {
    Same(window, bounds); Inside(window, x, y); Move(x, y); Inside(window, x, y);
    uint flag = ButtonFlag(button);
    try {
      foreach (int key in with) Hold((ushort)key);
      for (int i = 0; i < count; i++) { Down(flag); Thread.Sleep(20); Up(flag); Thread.Sleep(40); }
    } finally { Release(); }
  }

  public static void Point(IntPtr window, int[] bounds, int x, int y) {
    Same(window, bounds); Inside(window, x, y); Move(x, y);
  }

  public static void Drag(IntPtr window, int[] bounds, int x, int y, int toX, int toY) {
    Same(window, bounds); Inside(window, x, y); Inside(window, toX, toY); Move(x, y);
    try {
      Down(2);
      Thread.Sleep(40);
      for (int i = 1; i <= 12; i++) Move(x + (toX - x) * i / 12, y + (toY - y) * i / 12);
      Thread.Sleep(40);
      Inside(window, toX, toY);
      Up(2);
    } finally { Release(); }
  }

  public static void Scroll(IntPtr window, int[] bounds, int x, int y, int right, int down) {
    Point(window, bounds, x, y);
    for (int i = 0; i < Math.Abs(down); i++) { Check(); Mouse(0x800, down > 0 ? -120 : 120); Thread.Sleep(15); }
    for (int i = 0; i < Math.Abs(right); i++) { Check(); Mouse(0x1000, right > 0 ? 120 : -120); Thread.Sleep(15); }
  }

  public static void Type(IntPtr window, string text) {
    NotSecret(window);
    foreach (char c in text) {
      Check();
      Key(0, c, 4);
      Key(0, c, 4 | 2);
      Thread.Sleep(4);
    }
  }

  public static void Press(IntPtr window, int[] keys, int ms) {
    NotSecret(window);
    try {
      foreach (int key in keys) Hold((ushort)key);
      for (int waited = 0; waited < ms; waited += 10) { Check(); Thread.Sleep(10); }
    } finally {
      for (int i = keys.Length - 1; i >= 0; i--) Let((ushort)keys[i]);
      Release();
    }
  }
}
