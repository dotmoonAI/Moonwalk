# Drives the test version of Moonwalk from outside, with a pretend microphone.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$app = Start-Process target/release/moonwalk.exe -PassThru
node tests/click.mjs
$result = $LASTEXITCODE
Start-Sleep 1
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$image = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($image).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$image.Save("$PSScriptRoot/3-driven.png")
Stop-Process $app -Force
if ($result) { throw 'The driven test failed.' }
