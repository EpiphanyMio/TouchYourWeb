# 第 1 周导航验收与交接

任务卡为 11 月 16–22 日苏越负责的桌面应用网址栏与中间网页视图。补做验收日期为 2026 年 12 月 7 日。两系统均使用 Electron 45.3.3、Chromium 156.0.8078.100。公开网页仅用于访问和浏览导航。任务来源见[每周分工与行动计划](总规划/雏雁计划_每周分工与行动计划.docx)。

## 启动与复现

在仓库目录运行 `npm ci` 和 `npm start`。Windows PowerShell 若拦截 npm 脚本，可运行 `npm.cmd ci` 和 `npm.cmd start`。

1. 输入 `example.com` 并按回车。网页标题应为 `Example Domain`，顶部网址应为 `https://example.com/`。
2. 在同一窗口输入 `https://www.iana.org/domains/reserved`，点“打开网页”。页面包含导航菜单与表格，顶部应显示原标题和网址。
3. 依次点“返回”“前进”“刷新”。返回应回到 Example Domain，前进和刷新应回到 IANA 页面。观察顶部标题、网址和右侧状态。
4. 输入 `https://touchyourweb-week1.invalid/` 并打开。记录错误提示，点“重试打开网页”，确认程序重新请求原失败网址。
5. 输入 `file:///tmp/week1.txt`，确认被拒绝。输入有效网址后可继续浏览。

## macOS 验收

macOS 15.6.1 ARM64，Node.js 26.13.1。真实开发版窗口依次打开两站，顶部标题和最终网址与独立网页视图一致。返回、前进、刷新通过。无效域名首次打开和再次请求均返回 `ERR_CONNECTION_CLOSED`，界面显示连接关闭和重试按钮。

## Windows 验收

Windows 11 26H2 ARM64，内部版本 26300.9974，Parallels 虚拟机，Node.js 24.11.1。`npm ci` 和单元测试通过。按下方解压方法准备运行文件后启动开发版。真实窗口依次打开两站，标题、实际网址、返回、前进和刷新均通过。无效域名首次打开和重试均返回 `ERR_NAME_NOT_RESOLVED`。目前的 Windows 验收环境为 ARM64 虚拟机。

- 成功证据显示 IANA 页面、实际标题、实际网址和成功状态。[Windows 成功截图](screenshots/week-1-windows-success.png)
- 失败证据显示找不到服务器的原因和重试按钮。[Windows 失败截图](screenshots/week-1-windows-failure.png)

## 加载与重试回归

两系统均验证了本地 HTTP 重定向后更新最终网址、慢速页面加载时仍显示“正在打开网页”、切换到新网页后旧请求的中断不会覆盖成功状态。用同一本地地址先返回 HTTP 503，再恢复为 HTTP 200，点击重试后成功打开，标题同步为恢复后的网页标题。

`npm test` 检查网址校验。运行 `npm run test:navigation` 可用本机 Electron 重跑慢速网页切换和 HTTP 503 恢复检查。依照任务卡的队友复现仍待现场交接。

## 导航接口

应用界面通过 `window.desktop` 调用导航。打开或重试失败时，返回 `{ ok: false, error }` 并发布状态。例子中的 `error` 是给用户看的文字。

| 应用端方法 | IPC 通道 | 输入 | 正常结果与异常结果 |
| --- | --- | --- | --- |
| `open(url)` | `navigation:open` | 网址字符串，裸域名补为 HTTPS | 成功返回 `{ ok: true }`。输入 `file:///tmp/week1.txt` 返回 `{ ok: false, error: '只支持 http 或 https 网站地址。' }` |
| `retry()` | `navigation:retry` | 无，主进程使用记录中的失败网址 | 打开后返回 `{ ok: true }`。没有可重试的网页时返回 `{ ok: false, error: '没有可以重试的网页。' }` |
| `back()`、`forward()`、`reload()` | `navigation:back`、`navigation:forward`、`navigation:reload` | 无 | 返回调用时的状态；状态随后随导航事件更新。对应操作不可用时仍返回当前状态 |
| `getState()`、`onState(callback)` | `navigation:get-state`、`navigation:state` | 状态订阅需要回调 | 获取或订阅状态，订阅返回取消函数 |

状态的 `status` 为 `idle`、`loading`、`ready` 或 `error`。同时提供 `url`、`title`、`canGoBack`、`canGoForward`、`canReload`。加载错误用 `error` 和 `retryUrl`，输入校验错误用 `validationError`，页面弹窗等提示用 `notice`。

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
