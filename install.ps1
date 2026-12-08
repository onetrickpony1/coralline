# Installs Coralline from the latest GitHub release, or updates it: run the same line again.
#   powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/onetrickpony1/coralline/main/install.ps1 | iex"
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
		$entries = @($raw -split ';' | Where-Object { $_ -and -not (& $same $_ $remove) })
		if ($add -and -not ($entries | Where-Object { & $same $_ $add })) { $entries += $add }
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
$link.Description = 'Copy JASP tables as APA 7 tables'
$link.Save()

# Lets you type "coralline" in a new terminal
Update-UserPath -add $dir

Write-Host "Installed Coralline in $dir"
Write-Host 'Start it from the Start menu.'
