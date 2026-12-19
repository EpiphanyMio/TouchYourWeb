# 第 1 周导航与助手验收

计划周期为 2026 年 11 月 16–22 日。苏越负责网址栏导航和内置网页视图，巩品言负责网址栏与助手首屏的可见交互。12 月 9 日的记录覆盖 macOS 和 Windows。12 月 19 日在 Windows 11 x64 补测了新版助手，见[界面验收与周报对照](每周进度汇报/Week%201/界面验收.md)。新版尚未在 macOS 复测。两次均使用 Electron 45.3.3、Chromium 156.0.8078.100。公开网页只验证导航。任务来源见[每周分工与行动计划](总规划/雏雁计划_每周分工与行动计划.docx)。

## 启动与复现

在仓库目录运行 `npm ci` 和 `npm start`。Windows PowerShell 若拦截 npm 脚本，可运行 `npm.cmd ci` 和 `npm.cmd start`。

1. 输入 `example.com` 并按回车。网页标题应为 `Example Domain`，顶部网址应为 `https://example.com/`。
2. 在同一窗口输入 `https://www.iana.org/domains/reserved`，点“打开网页”。页面包含导航菜单与表格，顶部应显示原标题和网址。
3. 依次点“返回”“前进”“刷新”。返回应回到 Example Domain，前进和刷新应回到 IANA 页面。观察顶部标题、网址和右侧状态。
4. 输入 `https://touchyourweb-week1.invalid/` 并打开。记录错误提示，点“重试打开网页”，确认程序重新请求原失败网址。
5. 输入 `file:///tmp/week1.txt`，确认被拒绝。输入有效网址后可继续浏览。
6. 打开有效网页，从“打开网页”按 Tab 到“前往助手”，确认焦点可见。按回车后焦点进入提问框。“看懂当前页”和“找我要办的事”会分别填入可编辑的示例问题。输入问题后选择“提出问题”，确认出现演示反馈。
7. 用“放大界面文字”切换字号，再按“恢复原字号”。选择“返回网址栏”，或在内置网页按 Windows 的 Ctrl+L、Mac 的 ⌘+L，焦点应移回顶部并选中网址。缩到 900 × 600 的内容区，确认导航、独立网页和可滚动的助手互不遮挡，提交反馈无需手动滚动即可看全。

## macOS 验收

macOS 15.6.1 ARM64，Node.js 26.13.1。12 月 9 日复测，真实开发版窗口依次打开两站，顶部标题和最终网址与独立网页视图一致。返回、前进、刷新通过。无效域名首次打开和重试均返回 `ERR_CONNECTION_CLOSED`，界面显示连接关闭和重试按钮。助手首屏与 900 × 600 内容区检查通过。

- [macOS 公开网页与助手演示成功截图](screenshots/week-1-macos-success.png)
- [macOS 无效域名与重试入口截图](screenshots/week-1-macos-failure.png)

两张截图均由同一次运行中的应用界面和独立网页视图按窗口原位置拼合。

## Windows 验收

Windows 11 ARM64（内部版本 26300），Parallels 虚拟机，Node.js 24.11.1。12 月 9 日在临时副本上复用已解压的 Electron，单元测试和真实窗口复测均通过。两站标题、实际网址、返回、前进、刷新和助手首屏均通过，无效域名首次打开和重试均返回 `ERR_NAME_NOT_RESOLVED`。

- 12 月 7 日导航验收成功证据。[Windows 成功截图](screenshots/week-1-windows-success.png)
- 12 月 7 日无效域名失败证据。[Windows 失败截图](screenshots/week-1-windows-failure.png)

## 加载与重试回归

12 月 9 日双端复测覆盖慢速页面的加载状态、快速切站、HTTP 503 失败和恢复。用同一本地地址先返回 HTTP 503，再恢复为 HTTP 200，点击重试后能成功打开。12 月 7 日另验证了本地 HTTP 重定向后更新最终网址。

`npm test` 检查网址校验。`npm run test:navigation` 可在 Electron 中重跑本地页面与助手，`npm run test:navigation -- --public` 同时访问两个公开网址。在 Windows 的临时副本也可直接用对应版本的 `electron.exe scripts/check-navigation.cjs --public`。

## 导航接口

应用界面通过 `window.desktop` 调用导航。打开或重试失败时，返回 `{ ok: false, error }` 并发布状态。例子中的 `error` 是给用户看的文字。

| 应用端方法 | IPC 通道 | 输入 | 正常结果与异常结果 |
| --- | --- | --- | --- |
| `open(url)` | `navigation:open` | 网址字符串，裸域名补为 HTTPS | 成功返回 `{ ok: true }`。输入 `file:///tmp/week1.txt` 返回 `{ ok: false, error: '只支持 http 或 https 网站地址。' }` |
| `retry()` | `navigation:retry` | 无，主进程使用记录中的失败网址 | 打开后返回 `{ ok: true }`。没有可重试的网页时返回 `{ ok: false, error: '没有可以重试的网页。' }` |
| `back()`、`forward()`、`reload()` | `navigation:back`、`navigation:forward`、`navigation:reload` | 无 | 返回调用时的状态；状态随后随导航事件更新。对应操作不可用时仍返回当前状态 |
| `getState()`、`onState(callback)` | `navigation:get-state`、`navigation:state` | 状态订阅需要回调 | 获取或订阅状态，订阅返回取消函数 |
| `onFocusAddress(callback)` | `navigation:focus-address` | 无参数回调 | 焦点在内置网页时，主进程捕获返回网址栏快捷键，只通知应用界面。焦点在应用界面时直接处理按键。返回取消订阅函数，无网络请求或错误响应 |

状态的 `status` 为 `idle`、`loading`、`ready` 或 `error`。同时提供 `url`、`title`、`canGoBack`、`canGoForward`、`canReload`。加载错误用 `error` 和 `retryUrl`，输入校验错误用 `validationError`，页面弹窗等提示用 `notice`。

顶部打开、返回、前进、刷新及侧栏重试沿用上述接口。“当前网页”使用同一状态推送。连接中断等没有网页响应的情况会设置 `siteUnavailable: true`，隐藏空白网页视图并显示本地恢复指引。收到 HTTP 错误响应时仍保留网站返回的页面。重试开始后恢复网页视图。提问、快捷入口和字号只在本地界面处理，没有新增提问 IPC。

## 问题与交接

| 事项 | 现状与后续 |
| --- | --- |
| 无效域名与站点临时不可用 | 保留域名和错误证据。无效域名重试后仍失败，本地 HTTP 503 恢复后重试通过。苏越跟进导航问题。 |
| 两位同学试走 | 本周已完成程序复测。由巩品言安排两位同学走完输入网址至提出问题的流程，记录找不到或点不动的位置。当前未收集到人工试走记录。 |
| 队友独立复现 | 两人互换演示，按上面的步骤各复现一次，补充记录与实际结果。 |
| 真实页面概要 | 当前显示网页标题和导航状态，提问为本地演示。第 2 周由苏越提供可见控件摘要，巩品言接到右侧概要。 |

请使用[试走与互测记录表](每周进度汇报/Week%201/试走与互测记录表.docx)。人工试走每人一条记录，填写系统、网址、鼠标或键盘、完成或卡住的步骤、是否求助、原话反馈与截图。失败时写明下周跟进人。

## Windows 解压模块报错时

本次 Windows 来宾机首次启动时，Electron 的本机解压模块返回 `ERR_DLOPEN_FAILED`。使用 Electron 45.3.3 官方压缩包，经 npm 包自带的 SHA-256 校验后用 PowerShell 解压，再运行正常启动命令。以下命令从仓库根目录执行，适用于 `npm ci` 后遇到这类错误的环境。[Electron 官方发行页](https://github.com/electron/electron/releases/tag/v45.3.3)

```powershell
$electron = (Resolve-Path .\node_modules\electron).Path
$version = (Get-Content "$electron\package.json" -Raw | ConvertFrom-Json).version
$arch = node.exe -p 'process.arch'
$asset = "electron-v$version-win32-$arch.zip"
$zip = Join-Path $env:TEMP $asset
Invoke-WebRequest "https://github.com/electron/electron/releases/download/v$version/$asset" -OutFile $zip
$expected = (Get-Content "$electron\checksums.json" -Raw | ConvertFrom-Json).$asset
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $expected) { throw 'Electron SHA-256 校验失败' }
Expand-Archive -LiteralPath $zip -DestinationPath "$electron\dist"
[IO.File]::WriteAllText("$electron\path.txt", 'electron.exe')
npm.cmd start
```
