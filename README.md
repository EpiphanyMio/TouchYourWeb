# TouchYourWeb

面向老年用户的通用网页辅助平台原型。顶部输入网址，中间的 Electron `WebContentsView` 独立加载网站，右侧助手列出当前页入口，用户确认后在原网页标出位置。开发者在独立的工作台编辑任务，在自建站验证查询和填写。

## 按周查看

| 版本 | 已交付的功能 | 周报与证据 |
| --- | --- | --- |
| [Week 1 · 0.1.0](https://github.com/EpiphanyMio/TouchYourWeb/tree/week1/assistant-acceptance) | 导航、失败重试、大字与键盘提问 | [界面验收](docs/每周进度汇报/Week%201/界面验收.md) |
| [Week 2 · 0.2.0](https://github.com/EpiphanyMio/TouchYourWeb/tree/week2/page-summary) | 页面概要、原页高亮、练习站和访谈提纲 | [验收与接口](docs/每周进度汇报/Week%202/README.md) |
| [Week 3 · 0.3.0](https://github.com/EpiphanyMio/TouchYourWeb/tree/week3/find-entry) | 找入口、确认后定位、排除重选和本机记录 | [验收与接口](docs/每周进度汇报/Week%203/README.md) |
| [Week 4 · 0.4.0](https://github.com/EpiphanyMio/TouchYourWeb/tree/week4/task-editor) | 工作台编辑、按版本保存、查询和填写示例 | [验收与接口](docs/每周进度汇报/Week%204/README.md) |
| [Week 5 · 0.5.0](https://github.com/EpiphanyMio/TouchYourWeb/tree/week5/run-timeline) | 独立评测、运行列表、步骤时间线与失败截图 | [验收与接口](docs/每周进度汇报/Week%205/README.md) |

每周分支基于上一版。若要复现某周的界面，请切到相应分支后运行 `npm ci`。第 1–5 周个人交付见[任务与周报对照](docs/巩品言-任务清单.md)。程序复测与真人验收分开记录，试走、访谈和队友独立复现都还没有实际记录。

## 开发版启动

需要 Node.js 22.12.0 或更新版本、npm，以及可访问 npm 和目标网站的网络。首次安装 Electron 时，npm 会下载对应系统的运行文件。Mac 和 Windows 使用**同一份** `src/renderer/` 网页界面代码。

### macOS

在终端进入仓库目录：

```bash
npm ci
npm start
```

终端需保持打开；关闭窗口或按 `Control+C` 可结束开发版。

### Windows

在 PowerShell 中进入仓库目录：

```powershell
npm ci
npm start
```

PowerShell 执行策略拦截 `npm` 时，可改用 `npm.cmd ci`、`npm.cmd start`。仓库提供开发版源码，不含安装程序。
首次启动若遇到 Electron 本机解压模块错误，见[Windows 解压步骤](docs/week-1-navigation.md#windows-解压模块报错时)。

## 第 5 周验收

工作台评测需要本机 Edge、Chrome 或 Playwright Chromium。若缺少浏览器，可在安装依赖后运行 `npx playwright-core install chromium`。评测只运行自建站任务，使用单独的浏览器会话和虚构资料。

1. 点击左上角“开发者工作台”，选择标准版“查询营业时间”，点击“保存任务”和“运行评测”。时间线中应有 5 个通过步骤。
2. 点击“打开当前任务”，将第 3 张卡片上的按钮文字改为“查询服务（误写）”，保存后重跑。计入打开网页这一步，时间线应在第 4 步停止。点击该步查看错误与原网页截图，刷新后应保留。
3. 切到简明版，选择填写示例，保存并运行，核对 8 步结果。点“运行记录”查看和筛选。全新安装没有预填的运行记录。
4. 运行 `npm run test:runs` 自动复测两条成功路径、故意失败、截图重开及用户页隔离。完整结果见[本周记录](docs/每周进度汇报/Week%205/README.md)。

## 第 4 周验收

点网页助手左上角“开发者工作台”。从标准版和简明版选择一个版本，按示例修改任务名称、步骤和结果条件。点“保存任务”后刷新，或从“已保存的任务”重新打开。`npm run test:tasks` 复测保存、版本过滤、两种练习页和错误分支。

## 第 3 周验收

在“练习查询”中提问“营业时间在哪里？”，选择“查找入口”，再点“带我过去”。试试“预约”和“不是这个”。`npm run demo:find` 在独立的临时窗口逐步演示。`npm run test:find -- --public` 可复测两种公开网站。

## 第 2 周验收

从启动页打开“练习查询”或“练习预约”，也可以在助手下方展开“打开练习网站”。选择“页面概要”中的项目，确认原页只滚动并标出控件。点“重置演示”可重来。打开其他网页后，点“重新读取”更新概要。运行 `npm run test:summary` 检查本地功能，加上 `-- --public` 可复测公开网站。

## 第 1 周验收操作

1. 按上述命令打开应用，确认右侧显示“你好，我在这里帮你”和“当前网页”。
2. 输入 `example.com` 后按回车。加载完成后，顶部应显示 `https://example.com/` 和 `Example Domain`，右侧显示“网页已打开”。
3. 在同一窗口输入 `https://www.iana.org/domains/reserved`，点“打开网页”。确认顶部显示 `IANA-managed Reserved Domains` 和实际网址。点“返回”回到 Example Domain，点“前进”回到 IANA，再点“刷新”重新加载。
4. 选择“前往助手”。焦点应进入提问框。第 1 周版可提交示例问题。第 3 周起可输入“Domains 在哪里？”并点“查找入口”，查看匹配项或未找到提示。试用“放大界面文字”“恢复原字号”和“返回网址栏”。在网页里也能按 Windows 的 `Ctrl+L` 或 Mac 的 `⌘+L` 回到网址栏并选中原地址。
5. 输入 `https://touchyourweb-week1.invalid/` 并打开，确认右侧给出错误原因和“重试打开网页”。点重试应重新请求相同网址。该示例地址预期持续失败。
6. 输入 `file:///tmp/week1.txt`，确认右侧提示“只支持 http 或 https 网站地址”。改回有效地址即可继续。

右侧的“当前网页”显示真实标题与导航状态，“页面概要”来自实际控件，提问使用本机文字匹配，尚未接入 AI。请勿输入个人资料。可在“示例问题和本机记录”清空查找记录。外部网页与应用界面由不同的 WebContents 承载，外站视图关闭 Node 集成，启用上下文隔离和沙箱。

## 文件与后续页面

- [站点地图](docs/site-map.md)：当前窗口、工作台与测试站、文件状态和分工。
- [第 1 周验收与导航接口](docs/week-1-navigation.md)：两系统记录、失败截图和网址栏联调约定。
- [第 1 周合并周报](docs/每周进度汇报/Week%201/Week%201.docx)收录苏越的网页导航和巩品言的助手界面两部分。
- [界面验收与周报对照](docs/每周进度汇报/Week%201/界面验收.md)列出 Windows 新版复测、截图、接口与问题。两位同学试走和队友互测待填[记录表](docs/每周进度汇报/Week%201/试走与互测记录表.docx)。
- [项目概览与巩品言任务清单](docs/巩品言-任务清单.md)整理了从启动周到第 24 周的交付安排。
- [每周分工与行动计划](docs/总规划/雏雁计划_每周分工与行动计划.docx)：逐周任务与验收语句。
- [技术实现方案](docs/雏雁计划_双端系统代码与技术实现方案.md)：后续技术路线。

运行 `npm test` 可检查网址校验、查找排序、任务持久化和接口。运行 `npm run test:navigation` 可在 Electron 中复测快速切换网页、失败重试和助手首屏。加上 `-- --public` 可同时检查两个公开网页的导航。
