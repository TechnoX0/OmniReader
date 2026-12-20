# Creates the key that signs the Android app, once. Run it with:
#
#   npm run android:keystore
#
# It asks you to choose a password, creates the key file in
# %USERPROFILE%\.omnireader-signing\, and writes src-tauri\gen\android\key.properties
# (not committed to git) so release builds are signed automatically.
#
# KEEP THE KEY FILE AND ITS PASSWORD SAFE. Android only lets an app be updated
# by an APK signed with the same key. If you lose them, the app has to be
# uninstalled (losing its data) before a new build can be installed. Copy the
# folder somewhere private, such as a password manager's attachments or a USB stick.

$ErrorActionPreference = "Stop"

$jbr = if ($env:ANDROID_STUDIO_JBR) { $env:ANDROID_STUDIO_JBR } else { "C:\Program Files\Android\Android Studio\jbr" }
$keytool = Join-Path $jbr "bin\keytool.exe"
if (-not (Test-Path $keytool)) {
    throw "keytool wasn't found at $keytool. Install Android Studio, or set ANDROID_STUDIO_JBR to its jbr folder."
}

$dir = Join-Path $env:USERPROFILE ".omnireader-signing"
$store = Join-Path $dir "omnireader-release.jks"
$alias = "omnireader"
$props = Join-Path (Split-Path $PSScriptRoot -Parent) "src-tauri\gen\android\key.properties"

if (Test-Path $store) {
    throw "A key already exists at $store. Replacing it would stop updates to installed copies, so this script won't. Delete it yourself if you are sure."
}

function Read-Secret([string]$prompt) {
    $secure = Read-Host $prompt -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

$password = Read-Secret "Choose a password for the key (at least 8 characters)"
if ($password.Length -lt 8) { throw "The password must be at least 8 characters." }
if ($password -ne (Read-Secret "Type it again")) { throw "The passwords didn't match." }

New-Item -ItemType Directory -Force $dir | Out-Null

# 10,000 days is about 27 years; Google Play wants a key valid past 2033
& $keytool -genkeypair -v -keystore $store -alias $alias -keyalg RSA -keysize 2048 -validity 10000 `
    -storepass $password -keypass $password -dname "CN=OmniReader, O=OmniReader"
if ($LASTEXITCODE -ne 0) { throw "keytool failed." }

# Gradle reads forward slashes in a properties file
$lines = @(
    ("storeFile=" + $store.Replace("\", "/")),
    "storePassword=$password",
    "keyAlias=$alias",
    "keyPassword=$password"
)
Set-Content -Path $props -Value $lines -Encoding ascii

Write-Host ""
Write-Host "Done. Key saved at: $store"
Write-Host "Build the signed app with:  npm run android:release"
Write-Host "Back up the folder $dir now."

# The release workflow on GitHub signs with this same key, so it needs it as two secrets. This copies the
# first one to the clipboard so you can paste it into GitHub (Settings > Secrets and variables > Actions):
#   ANDROID_KEYSTORE_BASE64    the key file, which is copied for you now
#   ANDROID_KEYSTORE_PASSWORD  the password you just chose
[Convert]::ToBase64String([IO.File]::ReadAllBytes($store)) | Set-Clipboard
Write-Host ""
Write-Host "The key file is on your clipboard as text. Paste it into a new GitHub secret named ANDROID_KEYSTORE_BASE64,"
Write-Host "then add ANDROID_KEYSTORE_PASSWORD with the password you chose."
