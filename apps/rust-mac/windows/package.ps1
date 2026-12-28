$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location "$PSScriptRoot/.."
$version = (Select-String -Path Cargo.toml -Pattern '^version = "(.+)"').Matches[0].Groups[1].Value
$work = Join-Path $PWD "build/windows-$([guid]::NewGuid())"
$package = "$work/QiluGouji"
New-Item -ItemType Directory -Force "$package/assets",dist | Out-Null
node prepare.mjs "$package/assets"
node menus.mjs "$package/assets/game.js"
Copy-Item ../android/QuickJS-LICENSE.txt "$package/assets/"

# Embed a PNG icon directory in the executable using the Windows SDK.
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Bitmap]::new("$package/assets/logo.png")
$ico = [System.IO.BinaryWriter]::new([IO.File]::Create("$work/game.ico"))
$sizes = 16,32,48,64,128,256
$ico.Write([uint16]0)
$ico.Write([uint16]1)
$ico.Write([uint16]$sizes.Count)
$offset = 6+16*$sizes.Count
foreach ($n in $sizes) {
    $img = [System.Drawing.Bitmap]::new($src,$n,$n)
    $png = [IO.MemoryStream]::new()
    $img.Save($png,[System.Drawing.Imaging.ImageFormat]::Png)
    $ico.Write([byte]($n % 256))
    $ico.Write([byte]($n % 256))
    $ico.Write([uint16]0)
    $ico.Write([uint16]1)
    $ico.Write([uint16]32)
    $ico.Write([uint32]$png.Length)
    $ico.Write([uint32]$offset)
    $pos = $ico.BaseStream.Position
    $ico.BaseStream.Position = $offset
    $ico.Write($png.ToArray())
    $offset += $png.Length
    $ico.BaseStream.Position = $pos
    $png.Dispose()
    $img.Dispose()
}
$ico.Dispose()
$src.Dispose()
$rc = (Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\rc.exe" | Sort-Object FullName | Select-Object -Last 1).FullName
Push-Location $work
'1 ICON "game.ico"' | Set-Content game.rc -Encoding ascii
& $rc /nologo game.rc
Pop-Location
$env:QILU_ICON_RES = "$work/game.res"
$env:CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS = '-C target-feature=+crt-static'
cargo build --release --locked --target x86_64-pc-windows-msvc
Copy-Item target/x86_64-pc-windows-msvc/release/qilu-metal.exe "$package/QiluGouji.exe"
$zip = "$PWD/dist/QiluGouji-$version-Windows-x64.zip"
Compress-Archive -Path $package -DestinationPath $zip -Force
# Run the extracted GUI binary with an isolated save and the real GPU renderer.
$qa = "$work/解压测试"
Expand-Archive $zip -DestinationPath $qa
node --import tsx --input-type=module -e "import { fixtureSave } from './tests/fixture.ts'; import fs from 'node:fs'; fs.writeFileSync('build/six.json', fixtureSave(true))"
node bench/events.mjs "$qa" "$qa/QiluGouji/assets/game.js"
New-Item -ItemType File "$qa/smoke" | Out-Null
$env:TEMP=$qa
$env:TMP=$qa
$process=Start-Process "$qa/QiluGouji/QiluGouji.exe" -ArgumentList '--bench',"`"$qa`"" -PassThru -Wait
if($process.ExitCode -ne 0) {
    if(Test-Path "$qa/QiluGouji-error.log"){ Get-Content "$qa/QiluGouji-error.log" }
    throw "Desktop verification failed: $($process.ExitCode)"
}
foreach($name in 'lobby','table','settings','resume') {
    $shot = Get-Item "$qa/rust-$name.png"
    if($shot.Length -lt 100000){throw "Unexpected image size: $name"}
    Copy-Item $shot.FullName dist
}
Get-Item "$qa/smoke.json"
Get-FileHash $zip
