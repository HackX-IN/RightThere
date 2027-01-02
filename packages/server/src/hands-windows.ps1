# Uses one window with the mouse and the keyboard, takes pictures of it, and notices the owner's own
# hands. It stays open while a bot may act: one request on each line of standard input, one answer on
# each line of standard output, and a line for each time the owner touches something. Pictures go out
# as text and are never written anywhere.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Drawing
Add-Type -ReferencedAssemblies ([string[]]@(
    [Windows.Automation.AutomationElement].Assembly.Location,
    [Windows.Automation.ControlType].Assembly.Location,
    'WindowsBase',
    'System.Drawing'
  )) -Path "$PSScriptRoot\apps-windows.cs", "$PSScriptRoot\hands-windows.cs"

[Hands]::Listen()
[Hands]::Say('{"ready":true}')
try {
  while ($null -ne ($line = [Hands]::Next())) {
    $r = $line | ConvertFrom-Json
    $answer = '{"done":true}'
    [Hands]::Sent = 0
    try {
      $action = $r.action
      if ($action -eq 'watch') { [Hands]::Watch() }
      elseif ($action -eq 'unwatch') { [Hands]::Release(); [Hands]::Unwatch() }
      elseif ($action -eq 'arm') { [Hands]::Arm() }
      else {
        $looks = $action -in 'capture', 'at', 'focused'
        $w = [Hands]::Target($r.window, [string[]]@($r.allowed), -not $looks)
        $bounds = [int[]]@($r.bounds)
        if ($action -eq 'capture') {
          $region = if ($r.region) { [int[]]@($r.region) } else { $null }
          $answer = [Hands]::Capture($w, $region, $r.maxSide, $r.maxPixels)
        }
        elseif ($action -eq 'at') { $answer = [Hands]::At($w, $bounds, $r.x, $r.y) }
        elseif ($action -eq 'focused') { $answer = [Hands]::Focused($w) }
        elseif ($action -eq 'front') { }
        elseif ($action -eq 'move') { [Hands]::Point($w, $bounds, $r.x, $r.y) }
        elseif ($action -eq 'click') { [Hands]::Click($w, $bounds, $r.x, $r.y, $r.button, $r.count, [int[]]@($r.with)) }
        elseif ($action -eq 'drag') { [Hands]::Drag($w, $bounds, $r.x, $r.y, $r.toX, $r.toY) }
        elseif ($action -eq 'scroll') { [Hands]::Scroll($w, $bounds, $r.x, $r.y, $r.right, $r.down) }
        elseif ($action -eq 'type') { [Hands]::Type($w, $r.text) }
        elseif ($action -eq 'press') { [Hands]::Press($w, [int[]]@($r.keys), $r.ms) }
        else { throw 'There is no such action.' }
      }
    } catch {
      $problem = $_.Exception
      while ($problem.InnerException) { $problem = $problem.InnerException }
      if ($problem -is [Taken]) { $answer = if ([Hands]::Sent) { '{"taken":true}' } else { '{"taken":true,"untouched":true}' } }
      elseif ($problem -is [Refused]) { $answer = ConvertTo-Json -Compress @{ refused = $problem.Message; untouched = [Hands]::Sent -eq 0 } }
      else { $answer = '{"failed":true}'; [Console]::Error.WriteLine($problem.Message) }
    }
    [Hands]::Say('{"id":' + [int]$r.id + ',"answer":' + $answer + '}')
  }
} finally {
  # Also when RightThere is gone: no key may stay down.
  [Hands]::Release()
  [Hands]::Unwatch()
}
