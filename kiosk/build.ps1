# Builds kiosk\build\home-dashboard.apk without Gradle, bundling ..\dashboard as the fallback page.
#   powershell -ExecutionPolicy Bypass -File .\build.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$root = Split-Path $PSScriptRoot
$env:JAVA_HOME = (Get-ChildItem "C:\Program Files\Microsoft" -Directory -Filter "jdk-17*" | Select-Object -First 1).FullName
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
$sdk = Join-Path $root 'tools\android-sdk'
$bt  = "$sdk\build-tools\34.0.0"
$jar = "$sdk\platforms\android-34\android.jar"
$ks  = Join-Path $root 'tools\kiosk-signing.keystore'

function Run($exe, [string[]]$a) {
  & $exe @a
  if ($LASTEXITCODE -ne 0) { throw "$exe failed ($LASTEXITCODE)" }
}

if (Test-Path build) { Remove-Item build -Recurse -Force }
New-Item -ItemType Directory build\classes, build\assets\site | Out-Null
Copy-Item -Recurse -Path (Join-Path $root 'dashboard\*') -Destination build\assets\site
Copy-Item -Recurse -Path assets\certs -Destination build\assets\certs

Run "$bt\aapt2.exe" @('link', '-o', 'build\base.apk', '-I', $jar, '--manifest', 'AndroidManifest.xml',
  '-A', 'build\assets', '--min-sdk-version', '23', '--target-sdk-version', '23',
  '--version-code', '1', '--version-name', '1.0')

$src = @(Get-ChildItem src -Recurse -Filter *.java | ForEach-Object FullName)
Run 'javac' (@('-nowarn', '-source', '8', '-target', '8', '-classpath', $jar, '-d', 'build\classes') + $src)

$classes = @(Get-ChildItem build\classes -Recurse -Filter *.class | ForEach-Object FullName)
Run "$bt\d8.bat" (@('--min-api', '23', '--lib', $jar, '--output', 'build') + $classes)

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open((Resolve-Path build\base.apk), 'Update')
# aapt2 on Windows can store nested asset paths with backslashes; Android needs forward slashes.
foreach ($e in @($zip.Entries | Where-Object { $_.FullName.Contains('\') })) {
  $n = $zip.CreateEntry($e.FullName.Replace('\', '/'))
  $in = $e.Open(); $out = $n.Open(); $in.CopyTo($out); $out.Dispose(); $in.Dispose()
  $e.Delete()
}
[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Resolve-Path build\classes.dex), 'classes.dex') | Out-Null
$zip.Dispose()

Run "$bt\zipalign.exe" @('-f', '4', 'build\base.apk', 'build\aligned.apk')

if (-not (Test-Path $ks)) {
  Run 'keytool' @('-genkeypair', '-keystore', $ks, '-storepass', 'homeframe', '-keypass', 'homeframe', '-alias', 'kiosk',
    '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=Home Dashboard,O=Home,C=US')
}
Run "$bt\apksigner.bat" @('sign', '--ks', $ks, '--ks-pass', 'pass:homeframe', '--key-pass', 'pass:homeframe',
  '--out', 'build\home-dashboard.apk', 'build\aligned.apk')
Write-Output "Built kiosk\build\home-dashboard.apk"
