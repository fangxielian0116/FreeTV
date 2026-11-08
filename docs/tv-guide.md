# TV 版开发与验收

TV 目标为独立 APK，应用名称与手机版统一为 `FreeTV`。两端共用包名 `com.fxl.freetv.demo`、本机签名和版本清单，可覆盖各自的历史版本。两种界面通过构建常量隔离，不依赖国产电视是否声明 leanback。

## 构建

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build:tv
npm.cmd run build:tv:h5
npm.cmd run pack:tv
```

`pack:tv` 使用 [Gradle 离线打包](build.md#gradle-离线打包)，从共用的 `src/` 生成 TV 专用资源和 Kotlin 代码，应用横屏设置、TV 启动入口与 banner。APK 和 `offline-build-receipt.json` 输出到 `artifacts/offline/tv/`。开发时可用 `npm run dev:tv` 在 H5 中预览页面。

首页的搜索入口与 Logo、导航放在同一行，搜索入口和继续观看选中时只改变描边和背景。提交搜索后收起键盘，结果占据页面并将焦点移到第一张海报。可用“修改搜索”恢复当前关键词。播放器控制栏保留上一集、下一集及带当前倍率的倍速按钮，错误时增加重试。控制栏隐藏时，确认键暂停或继续，左右快进或快退，菜单键和上下键打开控制栏。返回键先收起控制栏，再返回详情选集。

## 模拟器

详情页初次打开后，焦点落在“继续观看”，没有历史时落在第一集。剧情简介放在选集上方，可用上下键滚动全文，到边缘后继续导航；追剧按钮采用紧凑尺寸。所有页面焦点仅改变背景和内描边，不放大元素，换源面板的焦点不会越出列表边界。原生换源面板的搜索、关闭和资源按钮使用同一套配色及焦点规则。

本机新增 `FreeTV_TV` AVD：官方 Android TV API 30 x86 镜像、`tv_1080p` 配置、2GB 内存、无触屏硬件、D-pad。使用独立设备端口 5556 与项目 ADB 服务 5038，不修改原有手机 AVD。

```powershell
.\scripts\start-tv-emulator.ps1 # 显示 TV 模拟器窗口
.\scripts\start-tv-emulator.ps1 -Headless
node scripts/player-fixtures.mjs
node scripts/build-player-checks.mjs
.\scripts\check-tv-release.ps1
```

启动脚本会等待 TV 开机并检查虚拟 Wi-Fi。此网络下默认 Google HTTPS 联网检测超时，会使 Android 11 将 `AndroidWifi` 标记为无互联网并禁止自动连接；脚本仅为 `FreeTV_TV` AVD 配置可达的华为 HTTP/HTTPS 204 检测地址，并在需要时重连，保留 HTTPS 联网校验。模拟器已运行时也可再次执行脚本修复连接，不修改电脑或实体电视的网络设置。

TV模拟器默认使用`swiftshader`软件渲染。本机以`host`渲染自测时出现过EGL初始化失败和白屏，软件渲染已通过本轮页面、焦点、滚动和播放换源检查。可用`-Gpu host`显式切回硬件渲染；这只影响模拟器，不改变正式APK的硬件加速设置。

播放器测试使用已有本机合成 HLS 素材，服务仅监听 127.0.0.1:8754。正式 APK 不包含测试入口；安装的测试 APK 使用同一签名访问目标应用。正式验收必须安装普通 `freetv-player-checks.apk`，不能使用带源码覆盖的 overlay 测试 APK。

测试脚本核对安装后 APK 哈希，验证覆盖安装，以及 720p/213dpi、1080p/320dpi、4K/640dpi 和 1080p/240dpi。所有页面操作均注入 Android 按键，长按确认键使用 D-pad 设备来源；截图输出至模拟器 Download/FreeTV。

## 热门片名

随包词库包含约 3,000 个片名，主要来自豆瓣公开电影与剧集分类的前三页。《临江仙》已核对爱奇艺片名。联网增量同步使用西瓜目录的实际更新时间，每轮先查最新一页，再继续补齐新增窗口和旧片。已有条目复用拼音索引，播放和进入后台时暂停请求并保留进度；请求失败保留已有收录，后续可继续，也可在设置里手动更新。

随包词库只含名称和类型。联网索引保存来源 ID、排序和目录更新时间，兼容原有豆瓣缓存，使用双快照校验和回退。累计收录不设条数上限、不按时间淘汰；限制的是每轮同步量：新增最多八页、旧片最多六页，连同定位请求合计最多 24 次，串行请求间隔至少两秒，未完成内容留到下轮。可运行 `node node_modules/tsx/dist/cli.mjs scripts/check-tv-titles.ts` 实测来源。

搜索支持中文片段、繁简、全拼与简拼。屏幕字母键和“中文输入”共用顶部输入框。选择联想后将片名交给现有视频源搜索，播放可用性由片库决定。

## 真机边界

模拟器结果不代表海信固件、WebView 或硬件解码器完全一致。海信真机需另外检查：电视桌面图标、六列布局及屏幕边缘、长按遥控器、系统输入法、休眠恢复、声音、画面比例和实际视频解码。模拟器证据与真机结果分开记录。
