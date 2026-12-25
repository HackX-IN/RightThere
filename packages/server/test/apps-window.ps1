# A small window with every kind of part, for apps-live.ts. It closes by itself.
Add-Type -AssemblyName System.Windows.Forms
$form = [Windows.Forms.Form]@{ Text = 'RightThere test window'; Width = 360; Height = 260; StartPosition = 'Manual' }
$note = [Windows.Forms.TextBox]@{ AccessibleName = 'Note'; Left = 20; Top = 20; Width = 280; Text = 'before' }
$secret = [Windows.Forms.TextBox]@{ AccessibleName = 'Password'; Left = 20; Top = 50; Width = 280; Text = 'hunter2'; UseSystemPasswordChar = $true }
$box = [Windows.Forms.CheckBox]@{ Text = 'Remember'; Left = 20; Top = 80 }
$save = [Windows.Forms.Button]@{ Text = 'Save'; Left = 20; Top = 120 }
$off = [Windows.Forms.Button]@{ Text = 'Delete'; Left = 120; Top = 120; Enabled = $false }
$state = [Windows.Forms.Label]@{ Text = 'Nothing saved'; Left = 20; Top = 160; Width = 280 }
$save.add_Click({ $state.Text = "Saved: $($note.Text)" })
$form.Controls.AddRange(@($note, $secret, $box, $save, $off, $state))
$timer = [Windows.Forms.Timer]@{ Interval = 50000 }
$timer.add_Tick({ $form.Close() })
$timer.Start()
[Windows.Forms.Application]::Run($form)
