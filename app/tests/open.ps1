# Opens Moonwalk on a real Windows desktop, takes pictures, and checks its size and memory.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Picture($name) {
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $image = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($image)
  $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $image.Save("$PSScriptRoot/$name.png")
}
function Memory {
  $all = Get-CimInstance Win32_Process
  $ids = @($app.Id)
  do { $n = $ids.Count; $ids = @($all | Where-Object { $_.ProcessId -in $ids -or $_.ParentProcessId -in $ids } | ForEach-Object ProcessId) } while ($ids.Count -gt $n)
  $parts = Get-Process -Id $ids -ErrorAction SilentlyContinue
  "{0:n0} MB private across {1} processes; Moonwalk itself {2:n0} MB" -f (($parts | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB), $parts.Count, ((Get-Process -Id $app.Id).PrivateMemorySize64 / 1MB)
}
"Size: {0:n1} MB" -f ((Get-Item target/release/moonwalk.exe).Length / 1MB)
foreach ($time in 'First', 'Second') {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $app = Start-Process target/release/moonwalk.exe -PassThru
  do { Start-Sleep -Milliseconds 10; $app.Refresh() } while (!$app.MainWindowHandle -and !$app.HasExited -and $clock.ElapsedMilliseconds -lt 20000)
  "$time opening: on screen after $($clock.ElapsedMilliseconds) ms"
  if ($time -eq 'First') { Start-Sleep 8; Stop-Process $app -Force; Start-Sleep 2 }
}
Start-Sleep -Milliseconds 500; Picture '1-splash'
Start-Sleep 10; Picture '2-door'
if ($app.HasExited) { throw "Moonwalk closed itself with code $($app.ExitCode)" }
"Login screen: $(Memory)"
Stop-Process $app -Force; Start-Sleep 2

# Now with a pretend microphone, driven from outside.
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9222 --use-fake-device-for-media-stream'
$app = Start-Process target/release/moonwalk.exe -PassThru
node tests/click.mjs
$result = $LASTEXITCODE
Start-Sleep 1; Picture '3-driven'
Stop-Process $app -Force
if ($result) { throw 'The driven test failed.' }
