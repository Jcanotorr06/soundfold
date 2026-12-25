$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

if (!$env:JAVA_HOME) { $env:JAVA_HOME = 'C:/Program Files/Android/Android Studio/jbr' }
if (!$env:ANDROID_HOME) { $env:ANDROID_HOME = 'C:/Android/Sdk' }
$env:EXPO_TV = '1'
$env:NODE_ENV = 'production'

npm.cmd exec -- expo prebuild --platform android --no-install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Set-Location -LiteralPath android
./gradlew.bat :app:assembleRelease '-PreactNativeArchitectures=armeabi-v7a,arm64-v8a,x86_64' --max-workers=4 --build-cache --console=plain
exit $LASTEXITCODE
