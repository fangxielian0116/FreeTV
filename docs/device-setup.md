# Android 构建与测试

工程使用本机 HBuilderX 5.26、GSYVideoPlayer 14.0.0 和其配套 Media3 1.10.1。保留 AppID `__UNI__E70B510`、包名 `com.fxl.freetv.demo`、已有签名及 Android 6.0 最低要求。

## 构建

```powershell
npm.cmd ci
node scripts/prepare-native-check.mjs
npm.cmd run typecheck
npm.cmd test
npm.cmd run build:h5
npm.cmd run build:android
.\scripts\check-native.ps1
npm.cmd run pack:android
```

`pack:android` 使用 [Gradle 离线打包](build.md#gradle-离线打包)，读取 `.signing/android-test.json` 中的原签名。手机 APK 与 `offline-build-receipt.json` 输出到 `artifacts/offline/phone/`。

用 `scripts/check-phone-release.ps1` 验证 APK 校验值、覆盖安装和运行行为。

## 模拟器与真机

统一使用 `.tools/AndroidSDK/platform-tools/adb.exe`，避免系统 PATH 中的旧版 ADB 干扰设备连接。

```powershell
.\scripts\start-android-emulator.ps1 -Headless
.\scripts\run-android.ps1 -Apk 'artifacts\offline\phone\FreeTV-0.3.5-phone.apk'
```

手机和 TV 启动脚本默认使用 `swiftshader` 软件渲染。本机宿主 GPU 曾持续出现 `glDeleteSync: error null ctx`，并导致旋转和视频分配表面时停顿；软件渲染仅影响模拟器，不改变 APK 硬件加速。切换渲染方式需先关闭本项目模拟器，再使用 `-ColdBoot -Gpu swiftshader` 冷启动，已有数据保留。真机需本人确认 USB 调试授权，随后使用相同的安装脚本并指定设备编号。

## 原生播放测试

```powershell
node scripts/prepare-player-fixtures.mjs
node scripts/player-fixtures.mjs
node scripts/build-player-checks.mjs
```

测试服务只监听本机，素材是 FFmpeg 生成的合成 HLS。测试 APK 不增加正式 APK 的导出调试入口。通过 `adb reverse tcp:8754 tcp:8754` 连接本机服务，安装测试 APK，再执行 `am instrument -w com.fxl.freetv.test/com.fxl.freetv.test.PlayerChecks`。

测试覆盖真实解码、首帧、原生换源面板、候选选择事件、取消后的原来源恢复、迟到会话拒绝和手动续接进度。应用不再进行备用源自动探测和自动接力；片源画质、速度由开发脚本离线测试，见 [播放器与开发测速](playback.md)。
