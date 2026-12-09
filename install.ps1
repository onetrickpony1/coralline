# Installs Coralline from the latest GitHub release, or updates it: run the same line again.
#   powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/onetrickpony1/coralline/main/install.ps1 | iex"
# Uninstall (also in Settings > Apps):
#   powershell -ExecutionPolicy ByPass -c "& ([scriptblock]::Create((irm https://raw.githubusercontent.com/onetrickpony1/coralline/main/install.ps1))) -Uninstall"
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'  # the progress bar makes Invoke-WebRequest very slow

$repo = 'onetrickpony1/coralline'
$dir = Join-Path $env:LOCALAPPDATA 'Programs\coralline'
$exe = Join-Path $dir 'coralline.exe'
# CORALLINE_DOWNLOAD_URL: a folder with the release's files instead of the latest release (for testing the installer)
$download = if ($env:CORALLINE_DOWNLOAD_URL) { $env:CORALLINE_DOWNLOAD_URL } else { "https://github.com/$repo/releases/latest/download" }
$asset = 'coralline-windows-x86_64.zip'

# Adds or removes a folder in the user's PATH. The value is read and written in the registry as it is stored
# (REG_EXPAND_SZ, with entries such as %USERPROFILE%\... left unexpanded): the .NET environment functions would
# expand every entry and store the result as a plain string.
function Update-UserPath {
	param([string]$add, [string]$remove)
	$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
	try {
		$raw = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
		$same = { param($entry, $folder) $folder -and [Environment]::ExpandEnvironmentVariables($entry).TrimEnd('\') -eq $folder.TrimEnd('\') }
		# Only our own entry is added or removed: empty entries (a trailing ";") stay, so uninstalling gives back the
		# exact value there was before
		$entries = [Collections.Generic.List[string]]@($raw -split ';' | Where-Object { -not (& $same $_ $remove) })
		if ($add -and -not ($entries | Where-Object { & $same $_ $add })) {
			if ($entries.Count -eq 1 -and -not $entries[0]) { $entries[0] = $add }
			elseif ($entries.Count -gt 0 -and -not $entries[$entries.Count - 1]) { $entries.Insert($entries.Count - 1, $add) }
			else { $entries.Add($add) }
		}
		$new = $entries -join ';'
		if ($new -eq $raw) { return }
		if ($new) {
			$key.SetValue('Path', $new, [Microsoft.Win32.RegistryValueKind]::ExpandString)
		} else {
			$key.DeleteValue('Path', $false)
		}
	} finally {
		$key.Close()
	}
	# Tell Windows the environment changed, so new terminals see it: setting a variable through .NET sends that
	# message, and this one is removed again straight away.
	[Environment]::SetEnvironmentVariable('CORALLINE_INSTALL', '1', 'User')
	[Environment]::SetEnvironmentVariable('CORALLINE_INSTALL', $null, 'User')
}

# Removes everything Coralline and this installer put on the computer, including the settings. install.ps1 also
# saves it (with Update-UserPath) as uninstall.ps1 next to the program, which Settings > Apps runs.
function Remove-Coralline {
	$ErrorActionPreference = 'Stop'
	if (Get-Process -Name coralline -ErrorAction SilentlyContinue) {
		Write-Host 'Coralline is open. Close it, then run this again.'
		return
	}
	$local = $env:LOCALAPPDATA
	$programs = [Environment]::GetFolderPath('Programs')
	$folder = Join-Path $local 'Programs\coralline'
	$gone = @(
		$folder,                                                                              # the program
		(Join-Path $programs 'Coralline.lnk'),                                                # Start menu shortcut
		(Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Coralline.lnk'),  # taskbar pin
		(Join-Path $local 'coralline'),                                                       # theme icons and the figures cache
		(Join-Path $local 'io.github.onetrickpony1.coralline'),                               # settings (the WebView's data)
		(Join-Path $env:APPDATA 'io.github.onetrickpony1.coralline')
	)
	foreach ($path in $gone) {
		if (Test-Path -LiteralPath $path) {
			Remove-Item -LiteralPath $path -Recurse -Force
			Write-Host "Removed $path"
		}
	}
	# R's temporary folders for users whose folder names have a space (figures, src-tauri/src/runner.rs), shared by
	# every user of the computer: only what is left of this user's
	$rtmp = Join-Path $env:ProgramData 'coralline-tmp'
	if (Test-Path -LiteralPath $rtmp) {
		Get-ChildItem -LiteralPath $rtmp -Directory -ErrorAction SilentlyContinue | Where-Object { (Get-Acl -LiteralPath $_.FullName -ErrorAction SilentlyContinue).Owner -eq [Security.Principal.WindowsIdentity]::GetCurrent().Name } |
			Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
		Remove-Item -LiteralPath $rtmp -ErrorAction SilentlyContinue   # only if nothing else is in it
	}
	Update-UserPath -remove $folder
	$entry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Coralline'
	# The shared .jasp keys the installer had to create (recorded in the uninstall entry), read before it goes
	$created = @((Get-ItemProperty -LiteralPath $entry -Name 'CorallineCreatedKeys' -ErrorAction SilentlyContinue).CorallineCreatedKeys -split ';' | Where-Object { $_ })
	Remove-Item -Path $entry -Recurse -Force -ErrorAction SilentlyContinue
	# Open With for .jasp files: only Coralline's own keys and value, JASP's and other programs' stay
	Remove-Item -Path 'HKCU:\Software\Classes\Coralline.jasp' -Recurse -Force -ErrorAction SilentlyContinue
	Remove-Item -Path 'HKCU:\Software\Classes\Applications\coralline.exe' -Recurse -Force -ErrorAction SilentlyContinue
	Remove-ItemProperty -Path 'HKCU:\Software\Classes\.jasp\OpenWithProgids' -Name 'Coralline.jasp' -Force -ErrorAction SilentlyContinue
	# A shared key goes only when the installer created it and nothing else is in it now
	foreach ($key in '.jasp\OpenWithProgids', '.jasp') {
		$path = "HKCU:\Software\Classes\$key"
		if ($created -contains $key -and (Test-Path -LiteralPath $path)) {
			$item = Get-Item -LiteralPath $path
			if ($item.ValueCount -eq 0 -and $item.SubKeyCount -eq 0) { Remove-Item -LiteralPath $path -Force }
		}
	}
	Write-Host 'Coralline is uninstalled.'
}

if ($Uninstall) {
	Remove-Coralline
	return
}

if (Get-Process -Name coralline, japasp -ErrorAction SilentlyContinue) {
	Write-Host "Coralline (or the old jAPAsp) is open. Close it, then run this again."
	return
}

$tmp = Join-Path ([IO.Path]::GetTempPath()) ('coralline-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
	Write-Host 'Downloading Coralline'
	$zip = Join-Path $tmp 'coralline.zip'
	try {
		try {
			Invoke-WebRequest -UseBasicParsing "$download/$asset" -OutFile $zip
		} catch {
			# Releases up to 0.1.0 were named japasp-*: fall back to that name until a Coralline release is out
			$asset = 'japasp-windows-x86_64.zip'
			Invoke-WebRequest -UseBasicParsing "$download/$asset" -OutFile $zip
		}
	} catch {
		Write-Host "Couldn't download Coralline. Check your internet connection. If it works, there may be no release yet: see https://github.com/$repo/releases"
		return
	}

	# Check the download against the release's checksums (older releases have none)
	$sums = Join-Path $tmp 'SHA256SUMS'
	$haveSums = $true
	try { Invoke-WebRequest -UseBasicParsing "$download/SHA256SUMS" -OutFile $sums } catch { $haveSums = $false }
	if ($haveSums) {
		$want = Get-Content $sums | ForEach-Object { $hash, $name = $_ -split '\s+', 2; if ($name -eq $asset -or $name -eq "*$asset") { $hash } } | Select-Object -First 1
		if (-not $want) {
			Write-Host "The release's SHA256SUMS doesn't list $asset, so the download can't be checked. Nothing was installed."
			return
		}
		$got = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash
		if ($got -ne $want) {
			Write-Host "The download of $asset is damaged or isn't the release's own file: its SHA-256 checksum doesn't match the release's SHA256SUMS. Nothing was installed. Run this again; if it keeps happening, report it at https://github.com/$repo/issues"
			return
		}
		Write-Host 'Download checked against the release checksums'
	}

	Expand-Archive -Path $zip -DestinationPath $tmp -Force
	New-Item -ItemType Directory -Force -Path $dir | Out-Null
	$new = Join-Path $tmp 'coralline.exe'
	if (-not (Test-Path $new)) { $new = Join-Path $tmp 'japasp.exe' }
	Copy-Item $new $exe -Force
} finally {
	Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}

# Up to 0.1.0 the app was called jAPAsp: remove that install, its shortcut and its PATH entry.
# Its settings move over when Coralline starts.
$oldDir = Join-Path $env:LOCALAPPDATA 'Programs\japasp'
if (Test-Path (Join-Path $oldDir 'japasp.exe')) {
	Remove-Item (Join-Path $oldDir 'japasp.exe') -Force -ErrorAction SilentlyContinue
	Remove-Item $oldDir -ErrorAction SilentlyContinue  # only if nothing else is in it
	Remove-Item (Join-Path ([Environment]::GetFolderPath('Programs')) 'jAPAsp.lnk') -Force -ErrorAction SilentlyContinue
	Update-UserPath -remove $oldDir
	Write-Host 'Removed the old jAPAsp install'
}

# Start menu shortcut
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Coralline.lnk'
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($shortcut)
$link.TargetPath = $exe
$link.WorkingDirectory = $dir
$link.Description = 'Copy JASP tables and plots as APA 7 tables and figures'
$link.Save()

# Lets you type "coralline" in a new terminal
Update-UserPath -add $dir

# Open With for .jasp files (right-click > Open with > Coralline). JASP stays the app a double-click opens: the
# .jasp key's default isn't changed, Coralline is only added to its list.
$classes = 'HKCU:\Software\Classes'
$open = "`"$exe`" `"%1`""
New-Item -Path "$classes\Coralline.jasp\shell\open\command" -Force | Out-Null
Set-Item -Path "$classes\Coralline.jasp" -Value 'JASP file'
New-ItemProperty -Path "$classes\Coralline.jasp" -Name 'FriendlyTypeName' -Value 'JASP file' -PropertyType String -Force | Out-Null
New-Item -Path "$classes\Coralline.jasp\DefaultIcon" -Force | Out-Null
Set-Item -Path "$classes\Coralline.jasp\DefaultIcon" -Value "`"$exe`",0"
Set-Item -Path "$classes\Coralline.jasp\shell\open\command" -Value $open
# .jasp and .jasp\OpenWithProgids are shared with JASP and other programs: made only when missing (New-Item -Force
# would delete an existing key with every value in it), and remembered, so uninstalling removes only those, and only
# when they are empty again. Coralline's own keys above and below are simply rewritten.
$entry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Coralline'
$created = @((Get-ItemProperty -LiteralPath $entry -Name 'CorallineCreatedKeys' -ErrorAction SilentlyContinue).CorallineCreatedKeys -split ';' | Where-Object { $_ })
foreach ($key in '.jasp', '.jasp\OpenWithProgids') {
	if (-not (Test-Path -LiteralPath "$classes\$key")) {
		New-Item -Path "$classes\$key" | Out-Null
		if ($created -notcontains $key) { $created += $key }
	}
}
New-ItemProperty -LiteralPath "$classes\.jasp\OpenWithProgids" -Name 'Coralline.jasp' -Value '' -PropertyType String -Force | Out-Null
New-Item -Path "$classes\Applications\coralline.exe\shell\open\command" -Force | Out-Null
New-ItemProperty -Path "$classes\Applications\coralline.exe" -Name 'FriendlyAppName' -Value 'Coralline' -PropertyType String -Force | Out-Null
Set-Item -Path "$classes\Applications\coralline.exe\shell\open\command" -Value $open
New-Item -Path "$classes\Applications\coralline.exe\SupportedTypes" -Force | Out-Null
New-ItemProperty -Path "$classes\Applications\coralline.exe\SupportedTypes" -Name '.jasp' -Value '' -PropertyType String -Force | Out-Null

# The uninstaller, listed in Settings > Apps
$uninstaller = Join-Path $dir 'uninstall.ps1'
$script = "function Update-UserPath {$(${function:Update-UserPath})}`r`nfunction Remove-Coralline {$(${function:Remove-Coralline})}`r`nRemove-Coralline`r`nRead-Host 'Press Enter to close'`r`n"
Set-Content -LiteralPath $uninstaller -Encoding UTF8 -Value $script
New-Item -Path $entry -Force | Out-Null
$version = (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion
$values = @{
	DisplayName = 'Coralline'
	DisplayIcon = $exe
	InstallLocation = $dir
	UninstallString = "powershell.exe -NoProfile -ExecutionPolicy ByPass -File `"$uninstaller`""
	URLInfoAbout = "https://github.com/$repo"
}
if ($version) { $values.DisplayVersion = $version }
if ($created.Count -gt 0) { $values.CorallineCreatedKeys = $created -join ';' }
foreach ($name in $values.Keys) { New-ItemProperty -Path $entry -Name $name -Value $values[$name] -PropertyType String -Force | Out-Null }
foreach ($name in 'NoModify', 'NoRepair') { New-ItemProperty -Path $entry -Name $name -Value 1 -PropertyType DWord -Force | Out-Null }
New-ItemProperty -Path $entry -Name 'EstimatedSize' -Value ([int]((Get-Item -LiteralPath $exe).Length / 1KB)) -PropertyType DWord -Force | Out-Null

Write-Host "Installed Coralline in $dir"
Write-Host 'Start it from the Start menu.'
