# Runs "tauri android dev" or "tauri android build" with the settings this
# machine needs, for this one run only. Nothing global is changed.
#
#   npm run android:build          debug APK for 64-bit phones
#   npm run android:release        signed, smaller APK for installing (run android:keystore once first)
#   npm run android:dev            run on a connected phone or emulator
#   npm run android:build -- --apk --target aarch64 --target armv7   (own arguments)
#
# Why each override is here:
#  - RUSTFLAGS: a global "+crt-static" setting (made for Windows desktop builds)
#    makes cargo drop the library Android needs.
#  - Gradle's Java: Gradle 8 can't run on JDK 25, and a global
#    ~/.gradle/gradle.properties may force one. Android Studio's own JDK works.

param(
    [Parameter(Position = 0)]
    [ValidateSet("dev", "build", "release")]
    [string]$Mode = "build",

    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ExtraArgs
)

$ErrorActionPreference = "Stop"

# Android Studio's bundled JDK. Short (8.3) form, because a space in the path
# breaks the Gradle option below.
$jbr = if ($env:ANDROID_STUDIO_JBR) { $env:ANDROID_STUDIO_JBR } else { "C:\Program Files\Android\Android Studio\jbr" }
if (-not (Test-Path $jbr)) {
    throw "Android Studio's JDK wasn't found at $jbr. Set ANDROID_STUDIO_JBR to its folder."
}
$shortJbr = (New-Object -ComObject Scripting.FileSystemObject).GetFolder($jbr).ShortPath

$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA "Android\Sdk" }
if (-not (Test-Path $sdk)) {
    throw "The Android SDK wasn't found at $sdk. Install it from Android Studio, or set ANDROID_HOME."
}
$ndk = if ($env:NDK_HOME) { $env:NDK_HOME } else {
    $newest = Get-ChildItem (Join-Path $sdk "ndk") -Directory -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending | Select-Object -First 1
    if (-not $newest) { throw "No NDK found in $sdk\ndk. Install one from Android Studio's SDK Manager." }
    $newest.FullName
}

Remove-Item Env:RUSTFLAGS -ErrorAction SilentlyContinue
$env:JAVA_HOME = $shortJbr
$env:GRADLE_OPTS = "-Dorg.gradle.java.home=" + $shortJbr.Replace("\", "/")
$env:ANDROID_HOME = $sdk
$env:NDK_HOME = $ndk

$root = Split-Path $PSScriptRoot -Parent
$release = $Mode -eq "release"
if ($release) {
    $Mode = "build"
    if (-not $ExtraArgs) { $ExtraArgs = @("--apk", "--target", "aarch64") }
    if (-not (Test-Path (Join-Path $root "src-tauri\gen\android\key.properties"))) {
        Write-Warning "No signing key yet, so the APK will be unsigned and a phone won't install it. Run: npm run android:keystore"
    }
} elseif ($Mode -eq "build" -and -not $ExtraArgs) {
    $ExtraArgs = @("--debug", "--apk", "--target", "aarch64")
}

Set-Location $root
Write-Host "tauri android $Mode $ExtraArgs  (Java: $shortJbr)"
npm run tauri android $Mode -- @ExtraArgs
$code = $LASTEXITCODE
if ($release -and $code -eq 0) {
    $apk = Get-ChildItem (Join-Path $root "src-tauri\gen\android\app\build\outputs\apk") -Recurse -Filter "*release*.apk" |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($apk) { Write-Host ("`nBuilt {0}  ({1:N1} MB)" -f $apk.FullName, ($apk.Length / 1MB)) }
}

exit $code
