# Foyer with the Master prompt bar, for the T3 Code desktop app on Windows. This file is the installer and the t3-foyer command.
#   irm https://github.com/PicPoketer/fluffy-octo-enigma/raw/HEAD/foyer/install.ps1 | iex
# It is Foyer's own installer (https://github.com/git-pi-e/t3-foyer, MIT), except that it gets its builds from this repository.
#
# It downloads a finished build and writes to three places in your user folder:
#   .t3\frontends\t3-foyer   the frontend
#   .t3\userdata\themes      four theme files
#   .t3-foyer                this command, and the build before, for t3-foyer rollback
# It also adds .t3-foyer\bin to your PATH. It never opens or restarts T3 Code, and it never switches the frontend.
# `t3-foyer uninstall` takes all of it out again. Windows PowerShell reads this file without a mark for its encoding, so it is plain ASCII.
& {
  param([string]$Self, [string[]]$Given)
  $ErrorActionPreference = 'Stop'

  $Releases = if ($env:FOYER_RELEASES) { $env:FOYER_RELEASES } else { 'https://github.com/PicPoketer/fluffy-octo-enigma/releases/download' }
  $T3 = if ($env:T3CODE_HOME) { $env:T3CODE_HOME } else { Join-Path $env:USERPROFILE '.t3' }
  $Target = Join-Path $T3 'frontends\t3-foyer'
  $Themes = Join-Path $T3 'userdata\themes'
  $Kept = Join-Path $env:USERPROFILE '.t3-foyer'
  $Bin = Join-Path $Kept 'bin'
  $Previous = Join-Path $Kept 'previous'
  $Left = Join-Path $Kept 'left'
  $Task = 'Foyer for T3 Code'
  $Marker = '.foyer-build.json'
  $Tools = Join-Path $env:SystemRoot 'System32'

  # T3 Code writes this command each time it starts, on every system, and it knows where the app is.
  function Get-T3Version {
    $t3 = Join-Path $T3 'bin\t3.cmd'
    if (-not (Test-Path $t3)) { throw 'T3 Code was not found. Install it from https://t3.codes, open it once, and run this again.' }
    $said = "$(& $t3 --version)"
    if ($said -notmatch 't3 v(\S+)') { throw 'T3 Code did not say which version it is. Open it once, and run this again.' }
    $Matches[1]
  }

  function Get-BuiltFor([string]$Folder) {
    $file = Join-Path $Folder $Marker
    if (Test-Path $file) { (Get-Content $file -Raw | ConvertFrom-Json).t3 }
  }

  function Test-Shown {
    $file = Join-Path $T3 'userdata\desktop-settings.json'
    if (-not (Test-Path $file)) { return $false }
    $shown = (Get-Content $file -Raw -Encoding UTF8 | ConvertFrom-Json).customFrontend.directory
    # T3 writes down the real path, which differs when a folder on the way is a link.
    [bool]$shown -and ($shown.TrimEnd('\') -eq $Target -or $shown.TrimEnd('\') -like '*\frontends\t3-foyer')
  }

  function Test-OurTheme([string]$File) {
    (Get-Content $File -Raw -Encoding UTF8).Contains('/* Made by Foyer. */')
  }

  # An open window holds files of the old build, so its folder cannot be swapped as a whole.
  # T3 Code reloads when index.html changes, so that one comes last, and only then do the old files go.
  # The marker comes last too. A copy that stopped halfway then fits no version, and the next update does it again.
  function Copy-Build([string]$From, [string]$To) {
    foreach ($step in @(@('/E', '/XF', 'index.html', $Marker), @('/MIR'))) {
      & "$Tools\robocopy.exe" $From $To @step /R:3 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
      if ($LASTEXITCODE -ge 8) { throw "$To could not be written. Close T3 Code and run this again." }
    }
  }

  function Publish-Build([string]$From) {
    if ((Test-Path $Target) -and -not (Test-Path (Join-Path $Target $Marker))) { throw "$Target was not made by Foyer, so it stays as it is." }
    New-Item -ItemType Directory -Force $Kept | Out-Null
    # Getting the same build again, or mending half a copy, must not cost the one that rollback goes to.
    if ((Get-BuiltFor $Target) -and (Get-Content "$Target\$Marker" -Raw) -ne (Get-Content "$From\$Marker" -Raw)) { Copy-Build $Target $Previous }
    New-Item -ItemType Directory -Force $Target | Out-Null
    Set-Content (Join-Path $Target $Marker) '{}'
    Copy-Build $From $Target
  }

  function Invoke-Foyer([string]$Version, [bool]$AllThemes) {
    $part = Join-Path $Kept "part-$PID"
    New-Item -ItemType Directory -Force $part | Out-Null
    try {
      Write-Output "Getting Foyer for T3 Code $Version, about 85 MB"
      if (Test-Shown) { Write-Output 'T3 Code reloads its window when this is done. Send or save unsent text now.' }
      & "$Tools\curl.exe" -fsSL -o "$part\foyer.tar.gz" "$Releases/t3-v$Version/t3-foyer.tar.gz"
      if ($LASTEXITCODE -in 22, 37) { throw "There is no Foyer for T3 Code $Version. Its builds are made at https://github.com/PicPoketer/fluffy-octo-enigma/actions/workflows/foyer.yml, where Run workflow makes one for this version. Nothing was changed." }
      if ($LASTEXITCODE -ne 0) { throw 'The download did not finish. Check the connection and run this again. Nothing was changed.' }
      # Without a path, because tar loses letters that the system's code page does not have.
      Push-Location $part
      try { & "$Tools\tar.exe" -xzf foyer.tar.gz } finally { Pop-Location }
      if ($LASTEXITCODE -ne 0 -or -not (Test-Path "$part\build\index.html") -or (Get-BuiltFor "$part\build") -ne $Version) {
        throw "The download is not a build of Foyer for T3 Code $Version, so it was not used."
      }
      Publish-Build "$part\build"
      if (Test-Path $Left) { Remove-Item $Left }
      # An update leaves out the themes that someone removed.
      New-Item -ItemType Directory -Force $Themes | Out-Null
      foreach ($file in Get-ChildItem "$part\themes\*.json") {
        $theme = Join-Path $Themes $file.Name
        if (Test-Path $theme) {
          if (-not (Test-OurTheme $theme)) { Write-Output "$theme is not Foyer's, so it stays."; continue }
        } elseif (-not $AllThemes) { continue }
        Copy-Item $file.FullName "$theme.tmp" -Force
        Move-Item "$theme.tmp" $theme -Force
      }
      New-Item -ItemType Directory -Force $Bin | Out-Null
      # Only the .cmd is on the PATH. PowerShell would pick a .ps1 beside it, and refuse to run that on most computers.
      Copy-Item "$part\install.ps1" "$Kept\t3-foyer.ps1" -Force
      # The goto ends the file before PowerShell starts, because uninstall takes it away while it runs.
      Set-Content "$Bin\t3-foyer.cmd" "@(goto) 2>nul & powershell -NoProfile -ExecutionPolicy Bypass -File `"%~dp0..\t3-foyer.ps1`" %*" -Encoding ASCII
    } finally {
      Remove-Item $part -Recurse -Force
    }
  }

  function Set-OnPath([bool]$Wanted) {
    # As it is written, because [Environment] would replace each %NAME% in it for good.
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
    $path = $key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
    $others = @("$path" -split ';' | Where-Object { $_ -and $_ -ne $Bin })
    $next = if ($Wanted) { $others + $Bin } else { $others }
    if (($next -join ';') -ne $path) {
      $key.SetValue('Path', ($next -join ';'), 'ExpandString')
      # Only this tells open programs that the variables changed.
      [Environment]::SetEnvironmentVariable('T3_FOYER_CHANGED', '1', 'User')
      [Environment]::SetEnvironmentVariable('T3_FOYER_CHANGED', $null, 'User')
    }
    $key.Close()
  }

  function Install-Foyer {
    Invoke-Foyer (Get-T3Version) $true
    Set-OnPath $true
    if (Test-Shown) { Write-Output 'Foyer is up to date.'; return }
    Write-Output @"

Foyer is ready. Three clicks are left, and they are yours:

  1. Send or save any unsent text in T3 Code. Then press Alt and choose View > Use Custom Frontend...
  2. Paste this path and choose Trust and Use.
     $Target
  3. Open Customize Foyer > Look, and pick a look.

Later, in a new terminal:
  t3-foyer update     get the newest Foyer that fits your T3 Code
  t3-foyer rollback   go back one build
  t3-foyer uninstall  take it all out
"@
  }

  function Update-Foyer([bool]$IfNeeded) {
    if ($IfNeeded -and -not (Test-Shown)) { Write-Output 'T3 Code is showing another frontend, so Foyer was not updated.'; return }
    $version = Get-T3Version
    if ($IfNeeded) {
      if ((Get-BuiltFor $Target) -eq $version) { return }
      # Someone who went back from this build does not get it again by itself.
      if ((Test-Path $Left) -and (Get-Content $Left) -eq $version) { return }
    }
    Invoke-Foyer $version $false
    Write-Output "Foyer now fits T3 Code $version."
  }

  function Undo-Foyer {
    if (-not (Test-Path (Join-Path $Previous $Marker))) { throw 'There is no earlier build to go back to.' }
    $version = Get-BuiltFor $Target
    $part = Join-Path $Kept "part-$PID"
    try {
      Copy-Build $Previous $part
      Publish-Build $part
    } finally {
      if (Test-Path $part) { Remove-Item $part -Recurse -Force }
    }
    Set-Content $Left $version
    Write-Output "Went back to the build for T3 Code $(Get-BuiltFor $Target)."
  }

  function Set-AutoUpdate([string]$Mode) {
    if ($Mode -notin 'on', 'off') { throw 'Use t3-foyer auto-update on, or t3-foyer auto-update off.' }
    Get-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false
    if ($Mode -eq 'on') {
      if (-not (Test-Path "$Kept\t3-foyer.ps1")) { throw 'Auto-update runs the t3-foyer command, which is not there. Run the installer first.' }
      $action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$Kept\t3-foyer.ps1`" update --if-needed"
      $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Hours 1)
      $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
      Register-ScheduledTask -TaskName $Task -Action $action -Trigger $trigger -Settings $settings | Out-Null
    }
    Write-Output "Auto-update is $Mode."
  }

  function Show-Status {
    $built = Get-BuiltFor $Target
    $auto = Get-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue
    Write-Output "T3 Code installed   $(Get-T3Version)"
    Write-Output "Foyer built for     $(if ($built) { $built } else { 'nothing yet' })"
    Write-Output "T3 Code is showing  $(if (Test-Shown) { 'Foyer' } else { 'another frontend' })"
    Write-Output "Auto-update         $(if ($auto) { 'on' } else { 'off' })"
  }

  function Uninstall-Foyer {
    if (Test-Shown) { throw 'T3 Code is showing Foyer. Choose View > Restore Bundled Frontend first, and then run this again. Nothing was removed.' }
    Get-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false
    # By name, because a copy that someone changed still carries Foyer's mark.
    foreach ($name in 'foyer', 'foyer-coast', 'foyer-valley', 'foyer-orbit') {
      $theme = Join-Path $Themes "$name.json"
      if ((Test-Path $theme) -and (Test-OurTheme $theme)) { Remove-Item $theme }
    }
    if (Test-Path (Join-Path $Target $Marker)) { Remove-Item $Target -Recurse -Force }
    Set-OnPath $false
    if (Test-Path $Kept) { Remove-Item $Kept -Recurse -Force }
    Write-Output "Foyer is gone. Your threads and T3 Code's settings stayed."
  }

  $usage = @'
t3-foyer <command>

  update              Get the newest Foyer that fits your T3 Code. It reloads the window
  auto-update on|off  Do that by itself whenever T3 Code updates
  rollback            Go back to the build before
  status              Show which versions are here
  uninstall           Take Foyer out

Foyer's settings are in the app: open Customize Foyer in the sidebar.
'@

  $asked = if ($Given) { $Given[0] } elseif ($Self -like '*t3-foyer.ps1') { 'help' } else { 'install' }
  try {
    switch ($asked) {
      'install' { Install-Foyer }
      'update' { Update-Foyer ($Given -contains '--if-needed') }
      'auto-update' { Set-AutoUpdate $Given[1] }
      'rollback' { Undo-Foyer }
      'status' { Show-Status }
      'uninstall' { Uninstall-Foyer }
      default { Write-Output $usage }
    }
  } catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    # Piped into a shell, `exit` would close the person's window.
    if ($Self) { exit 1 }
  }
} $PSCommandPath $args
