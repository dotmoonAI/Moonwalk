# A small window for the tests to work in.
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object Windows.Forms.Form -Property @{ Text = 'Moonwalk test'; Width = 420; Height = 300; TopMost = $true }
$name = New-Object Windows.Forms.TextBox -Property @{ AccessibleName = 'Name'; Left = 20; Top = 20; Width = 200 }
$pin = New-Object Windows.Forms.TextBox -Property @{ AccessibleName = 'Pin'; Left = 20; Top = 60; Width = 200; UseSystemPasswordChar = $true; Text = 'hunter2' }
$tick = New-Object Windows.Forms.CheckBox -Property @{ Text = 'Loud'; Left = 20; Top = 100 }
$go = New-Object Windows.Forms.Button -Property @{ Text = 'Greet'; Left = 20; Top = 140 }
$out = New-Object Windows.Forms.Label -Property @{ Text = 'waiting'; Left = 20; Top = 190; Width = 300 }
$go.Add_Click({ $out.Text = "Hello $($name.Text) $($tick.Checked)" })
# Windows only lets a window come forward right after a key.
$f.Controls.AddRange(@($name, $pin, $tick, $go, $out)); $f.Add_Shown({ [Windows.Forms.SendKeys]::SendWait('%'); $f.Activate(); [void]$name.Focus() }); [void]$f.ShowDialog()
