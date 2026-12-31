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
  )) -Path "$PSScriptRoot\apps-windows.cs"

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
  if ($request.action -eq 'place') { [Apps]::ReadyToPlace($request.window) }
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
  $part = [Apps]::Find($window, $request.ref, $request.name, $request.action -eq 'place')
  if ($request.action -eq 'place') {
    ConvertTo-Json -Compress @{ bounds = [Apps]::Place($window, $part) }
    exit 0
  }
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
