# Reads and uses the windows of other programs through UI Automation, the interface that Windows
# offers to screen readers. One request comes in on standard input as JSON, one answer goes out.
# It never moves the mouse or types keys, so it cannot hit a window that the owner did not mean.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
# It has to be compiled: called from a script, Windows leaves out what older programs show, and a
# password box then looks like a label with the password as its name.
Add-Type -ReferencedAssemblies ([string[]]@(
    [Windows.Automation.AutomationElement].Assembly.Location,
    [Windows.Automation.ControlType].Assembly.Location,
    'WindowsBase'
  )) -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using System.Threading;
using System.Windows.Automation;

public class Refused : Exception { public Refused(string message) : base(message) { } }

public class Part {
  public string @ref; public int depth; public string kind; public string name; public string value;
  public List<string> states = new List<string>();
}

public class Program {
  public string path = ""; public List<string> names = new List<string>(); public string signer = "";
}
public class Win : Program { public string id; public string title; }

public static class Apps {
  const int MaxParts = 700, MaxText = 4000, MaxSearch = 5000, PasswordStyle = 0x20;
  static readonly TreeWalker Walker = TreeWalker.ControlViewWalker;
  public static bool More;

  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int index);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string title);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int process);

  static string ProgramPath(int id) {
    try { using (var process = Process.GetProcessById(id)) return process.MainModule.FileName; }
    catch { return ""; }
  }

  static readonly Dictionary<string, Program> Known = new Dictionary<string, Program>();

  // What the maker wrote into the file, which a new file name does not change. A file may have none.
  public static T Describe<T>(T program, string path) where T : Program {
    Program known;
    if (!Known.TryGetValue(path, out known)) {
      known = new Program();
      try {
        var version = FileVersionInfo.GetVersionInfo(path);
        foreach (var name in new[] { version.OriginalFilename, version.InternalName, version.FileDescription, version.ProductName })
          if (!string.IsNullOrWhiteSpace(name)) known.names.Add(name.Trim());
      } catch (Exception) { }
      try { known.signer = X509Certificate.CreateFromSignedFile(path).Subject; }
      catch (Exception) { }
      Known[path] = known;
    }
    program.path = path; program.names = known.names; program.signer = known.signer;
    return program;
  }

  // Store apps live in a window of the system. The program itself is behind a part of that window.
  // Windows puts them to sleep in the background, and that part is then a window of its own.
  static bool IsFrame(string path) {
    return path.EndsWith("\\ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase);
  }

  static string PathOfSleeping(string title) {
    var part = FindWindowEx(IntPtr.Zero, IntPtr.Zero, "Windows.UI.Core.CoreWindow", title);
    int id;
    return part != IntPtr.Zero && GetWindowThreadProcessId(part, out id) != 0 ? ProgramPath(id) : "";
  }

  static void Wake(AutomationElement window) {
    var state = Get<WindowPattern>(window, WindowPattern.Pattern);
    if (state == null) return;
    state.SetWindowVisualState(WindowVisualState.Minimized);
    Thread.Sleep(400);
    state.SetWindowVisualState(WindowVisualState.Normal);
    for (int i = 0; i < 20 && PathOf(window) == ""; i++) Thread.Sleep(150);
    Thread.Sleep(300);
  }

  static string PathOf(AutomationElement window) {
    int id = window.Current.ProcessId;
    string path = ProgramPath(id);
    if (!IsFrame(path)) return path;
    for (var child = Walker.GetFirstChild(window); child != null; child = Walker.GetNextSibling(child))
      if (child.Current.ProcessId != id) return ProgramPath(child.Current.ProcessId);
    return "";
  }

  public static List<Win> Windows() {
    var found = new List<Win>();
    for (var window = Walker.GetFirstChild(AutomationElement.RootElement); window != null; window = Walker.GetNextSibling(window)) {
      try {
        var now = window.Current;
        if (now.NativeWindowHandle == 0 || string.IsNullOrEmpty(now.Name)) continue;
        string path = PathOf(window);
        if (path == "") path = PathOfSleeping(now.Name);
        if (path != "") found.Add(Describe(new Win { id = now.NativeWindowHandle.ToString(), title = now.Name }, path));
      } catch (ElementNotAvailableException) { }
    }
    return found;
  }

  static T Get<T>(AutomationElement element, AutomationPattern pattern) where T : BasePattern {
    object found;
    return element.TryGetCurrentPattern(pattern, out found) ? (T)found : null;
  }

  static string RefOf(AutomationElement element) { return string.Join(".", element.GetRuntimeId()); }

  static string Cut(string text) {
    if (text == null) return "";
    return text.Length > MaxText ? text.Substring(0, MaxText) + " [Cut]" : text;
  }

  // A program may not say that a box is for passwords, so the style of an own window counts too.
  static bool IsSecret(AutomationElement element) {
    var now = element.Current;
    if (now.IsPassword) return true;
    return now.NativeWindowHandle != 0
      && (now.ClassName ?? "").IndexOf("edit", StringComparison.OrdinalIgnoreCase) >= 0
      && (GetWindowLong(new IntPtr(now.NativeWindowHandle), -16) & PasswordStyle) != 0;
  }

  static string ValueOf(AutomationElement element) {
    var value = Get<ValuePattern>(element, ValuePattern.Pattern);
    if (value != null) return Cut(value.Current.Value);
    var text = Get<TextPattern>(element, TextPattern.Pattern);
    return text == null ? null : Cut(text.DocumentRange.GetText(MaxText + 1));
  }

  static void Read(AutomationElement parent, int depth, List<Part> parts) {
    for (var element = Walker.GetFirstChild(parent); element != null; element = Walker.GetNextSibling(element)) {
      if (parts.Count >= MaxParts) { More = true; return; }
      try {
        var now = element.Current;
        if (now.IsOffscreen) continue;
        bool secret = IsSecret(element);
        var part = new Part {
          @ref = RefOf(element), depth = depth,
          kind = now.ControlType.ProgrammaticName.Replace("ControlType.", ""),
          name = secret ? "Password" : Cut(now.Name),
          value = secret ? null : ValueOf(element),
        };
        if (secret) part.states.Add("password");
        if (!now.IsEnabled) part.states.Add("disabled");
        var toggle = Get<TogglePattern>(element, TogglePattern.Pattern);
        if (toggle != null && toggle.Current.ToggleState == ToggleState.On) part.states.Add("on");
        var choice = Get<SelectionItemPattern>(element, SelectionItemPattern.Pattern);
        if (choice != null && choice.Current.IsSelected) part.states.Add("selected");
        parts.Add(part);
        if (!secret) Read(element, depth + 1, parts);
      } catch (ElementNotAvailableException) { }
    }
  }

  public static List<Part> Read(AutomationElement window) {
    var parts = new List<Part>();
    Read(window, 0, parts);
    return parts;
  }

  // The window is checked here again, right before it is read or used.
  public static AutomationElement Window(string id, string title, string[] allowed) {
    AutomationElement window;
    try { window = AutomationElement.FromHandle(new IntPtr(long.Parse(id))); }
    catch { throw new Refused("This window is closed. List the windows again."); }
    Predicate<string> isAllowed = (path) => path != ""
      && Array.Exists(allowed, (one) => string.Equals(one, path, StringComparison.OrdinalIgnoreCase));
    if (PathOf(window) == "" && window.Current.Name == title && isAllowed(PathOfSleeping(title))) Wake(window);
    if (!isAllowed(PathOf(window)))
      throw new Refused("The owner has not allowed the program of this window.");
    if (window.Current.Name != title)
      throw new Refused("The title of this window has changed. List the windows again.");
    // A minimized window shows next to nothing of what is in it.
    var shown = Get<WindowPattern>(window, WindowPattern.Pattern);
    if (shown != null && shown.Current.WindowVisualState == WindowVisualState.Minimized) {
      shown.SetWindowVisualState(WindowVisualState.Normal);
      Thread.Sleep(300);
    }
    return window;
  }

  // The same as the close button of the window, so the program can still ask to save.
  public static void Close(AutomationElement window) {
    var state = Get<WindowPattern>(window, WindowPattern.Pattern);
    if (state == null) throw new Refused("This window cannot be closed from here.");
    state.Close();
  }

  public static AutomationElement Find(AutomationElement window, string wanted, string name) {
    var open = new Stack<AutomationElement>();
    open.Push(window);
    for (int seen = 0; open.Count > 0 && seen < MaxSearch; seen++) {
      var element = open.Pop();
      try {
        if (RefOf(element) == wanted) {
          string now = IsSecret(element) ? "Password" : element.Current.Name;
          if ((now ?? "").Trim() != name.Trim())
            throw new Refused("This part has another name now. Read the window again.");
          if (!element.Current.IsEnabled) throw new Refused("This part is disabled.");
          return element;
        }
        for (var child = Walker.GetFirstChild(element); child != null; child = Walker.GetNextSibling(child))
          open.Push(child);
      } catch (ElementNotAvailableException) { }
    }
    throw new Refused("This part is gone. Read the window again.");
  }

  static void Started() { Console.Out.WriteLine("{\"started\":true}"); Console.Out.Flush(); }

  public static void Click(AutomationElement element) {
    var invoke = Get<InvokePattern>(element, InvokePattern.Pattern);
    if (invoke != null) { Started(); invoke.Invoke(); return; }
    var toggle = Get<TogglePattern>(element, TogglePattern.Pattern);
    if (toggle != null) { Started(); toggle.Toggle(); return; }
    var choice = Get<SelectionItemPattern>(element, SelectionItemPattern.Pattern);
    if (choice != null) { Started(); choice.Select(); return; }
    var expand = Get<ExpandCollapsePattern>(element, ExpandCollapsePattern.Pattern);
    if (expand == null) throw new Refused("This part cannot be clicked.");
    Started();
    if (expand.Current.ExpandCollapseState == ExpandCollapseState.Collapsed) expand.Expand(); else expand.Collapse();
  }

  public static void Fill(AutomationElement element, string text) {
    if (IsSecret(element)) throw new Refused("Only the owner types passwords.");
    var value = Get<ValuePattern>(element, ValuePattern.Pattern);
    if (value == null || value.Current.IsReadOnly) throw new Refused("This part does not take text.");
    Started();
    value.SetValue(text);
  }
}
'@

try {
  $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
  # What the Start menu offers, so that a program can be opened by its own name.
  if ($request.action -eq 'startable') {
    $programs = @(Get-StartApps | ForEach-Object { @{ name = $_.Name; id = $_.AppID } })
    ConvertTo-Json -Compress -Depth 4 @{ programs = $programs }
    exit 0
  }
  # The file behind an entry of the Start menu. A Store app has none, and its name cannot be changed.
  if ($request.action -eq 'identify') {
    $entry = (New-Object -ComObject Shell.Application).NameSpace('shell:AppsFolder').ParseName($request.id)
    $path = if ($entry) { [string]$entry.ExtendedProperty('System.Link.TargetParsingPath') } else { '' }
    $program = if ($path) { [Apps]::Describe([Program]::new(), $path) } else { [Program]::new() }
    ConvertTo-Json -Compress -Depth 4 @{ program = $program }
    exit 0
  }
  if ($request.action -eq 'windows') {
    ConvertTo-Json -Compress -Depth 4 @{ windows = @([Apps]::Windows()) }
    exit 0
  }
  $window = [Apps]::Window($request.window, $request.title, [string[]]@($request.allowed))
  if ($request.action -eq 'read') {
    $parts = @([Apps]::Read($window))
    ConvertTo-Json -Compress -Depth 5 @{ parts = $parts; more = [Apps]::More }
    exit 0
  }
  if ($request.action -eq 'close') {
    [Apps]::Close($window)
    '{"done":true}'
    exit 0
  }
  $part = [Apps]::Find($window, $request.ref, $request.name)
  if ($request.action -eq 'click') { [Apps]::Click($part) }
  elseif ($request.action -eq 'fill') { [Apps]::Fill($part, $request.text) }
  else { throw 'There is no such action.' }
  '{"done":true}'
} catch {
  $problem = $_.Exception
  while ($problem.InnerException) { $problem = $problem.InnerException }
  if ($problem -is [Refused]) { ConvertTo-Json -Compress @{ refused = $problem.Message }; exit 0 }
  [Console]::Error.WriteLine($problem.Message)
  exit 1
}
