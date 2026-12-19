# Week 3 · 在当前页找入口

[个人周报](Week%203.docx)记录巩品言在 11 月 30 日至 12 月 6 日任务卡上的交付。界面和保存接口分别见[结果卡](../../../src/renderer/find.js)和[本机匹配与记录](../../../src/find-entry.cjs)。复测于北京时间 2026 年 12 月 20 日完成，使用 Windows 11 x64、Electron 45.3.3 和 Chromium 156.0.8078.100。

## 点击演示

安装后运行 `npm run demo:find`。演示会打开一个临时配置的真实窗口，在自建站逐步点击并自动关闭。手动复现可运行 `npm start`，打开“练习查询”，按下列顺序操作。

1. 输入“营业时间在哪里？”，点“查找入口”。[卡片显示区域、文字和匹配理由](../../screenshots/week-3-before.png)，此时网页未滚动。
2. 点“带我过去”。[页面下部的营业时间按钮出现蓝黄边框](../../screenshots/week-3-located.png)。输入框和结果区仍为空，用户可以自行决定是否点击。
3. 点“不是这个”可回到提问框。输入“预约”，排除第一项，再定位[另一个候选](../../screenshots/week-3-reselect.png)。
4. 查找“不存在的雨伞寄存处”，[没有候选时提示换词](../../screenshots/week-3-missing.png)。修改网页中的同名节点后，旧卡片无法定位，需重新查找。

## 公开网页复测

| 页面 | 问题 | 可核对的结果 |
| --- | --- | --- |
| [IANA 保留域名页](https://www.iana.org/domains/reserved) | Domains 在哪里？ | [页眉链接被标出](../../screenshots/week-3-iana.png)，网址未变 |
| [Python 官网](https://www.python.org/) | Docs 在哪里？ | [导航区链接被标出](../../screenshots/week-3-python.png)，网址未变 |

两站对不存在的中文服务名都返回零项。外站仅验证查找和定位。遇到同义词、图片文字和未载入内容可能找不到，可换用原文。页面变化后需重新验证。队友独立复现仍待登记。

## 接口和保存范围

| 助手调用 | IPC 约定 |
| --- | --- |
| `window.desktop.find(question)` | `search:find` 接受 1–100 字。返回 `{ok:true,searchId,snapshot,matches}`。未匹配时 `matches:[]`。每个候选含编号、名称、角色、区域和理由，最多三项。未打开网页或问题不合适时返回 `{ok:false,error}`。 |
| `window.desktop.respond({searchId,id,action})` | `search:respond` 接受本次候选的编号。动作 `locate` 定位，`dismiss` 排除。成功返回 `{ok:true}`，写入失败时附带 `warning`。过期返回 `{ok:false,stale:true,error}`。 |
| `window.desktop.eraseSearches()` | `search:erase` 清空本机查找记录，返回 `{ok:true}` 或 `{ok:false,error}`。 |

读取新摘要、切换网页或重新提问会使旧选项失效。Electron 的用户数据目录下，`touchyourweb.sqlite` 的 `searches` 表仅保留最近 50 条，记录时间、问题、去掉查询串和片段的网址、候选数、状态、选择编号和排除数。问题和地址路径可能含敏感信息，请只输入入口名称。点击“示例问题和本机记录”可清空查找记录。

`npm test`、`npm run test:navigation`、`npm run test:summary`、`npm run test:find -- --public` 均通过。在第 3 周分支为最后一条命令加 `--evidence` 可重拍截图。测试使用临时目录，不清空用户的实际记录。
