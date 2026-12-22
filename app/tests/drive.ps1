# Drives the test version of Moonwalk from outside, with a pretend microphone.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Picture($name) {
  Start-Sleep 1
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $image = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  [System.Drawing.Graphics]::FromImage($image).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $image.Save("$PSScriptRoot/$name.png")
}
$app = Start-Process target/release/moonwalk.exe -PassThru
node tests/click.mjs
$result = $LASTEXITCODE
Picture '3-driven'
Stop-Process $app -Force
if ($result) { throw 'The driven test failed.' }

# And again as the gift edition. It has never been opened here, so it comes wrapped.
Start-Sleep 3
Remove-Item "$env:APPDATA/com.dotmoon.moonwalk/settings.json" -ErrorAction SilentlyContinue
$env:MOONWALK_GIFT = 'yes'
$app = Start-Process target/release/moonwalk.exe -PassThru
node tests/click.mjs wrapped
$result = $LASTEXITCODE
Picture '4-gift'
if (!$result) { node tests/click.mjs open; $result = $LASTEXITCODE; Picture '5-gift-opened' }
Stop-Process $app -Force
if ($result) { throw 'The gift would not open.' }
