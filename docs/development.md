# 开发与构建

项目手记是一款本地优先的 macOS 和 Windows 桌面应用。它帮助用户记下长期项目今天做了什么、花了多少时间，以及下次从哪里继续。无需登录即可离线使用，采集与云同步均可选。

- **记录**用于核对活动和文件变化。手动按 15 分钟划分，新建议按分钟推测，展开按 5 分钟查看。默认人工确认，强、中等证据自动记录分别主动开启。
- **项目**汇总总体笔记、每日记录、截止节点和工作入口。工作入口用链接、文件路径与进度备注帮助用户继续上次的工作。
- **回顾**按年、月或时段查看投入，点选日期或周可继续补记。没有起止时间的记录不应凭空分配到时间轴。

第一次接手先看 [仓库约定](../AGENTS.md)。了解具体操作可查 [使用指南](user-guide.md)，改界面前读 [界面设计约定](design-guidelines.md)。

分组投入开关随 `Settings.GroupInvestment` 保存，未配置的「休闲」默认排除。回顾使用 `web/investment.js`，显式筛选优先。菜单栏与周记按默认范围计算，时段保存、同步与单项目查询保留全部记录。窗口识别用 `visionPayload` 同时生成请求与设置预览，预览不调用服务。验证分组与识别设置可用 `tests/investment.browser.cjs`、`tests/vision.browser.cjs`。

时间线选区、已计入时段和忽略记录支持整分钟边界。云同步格式 3 支持分钟，格式 2 支持 5 分钟。采集器按刻钟保留总秒数，另用 15 字节保存各分钟活跃秒数。明确空闲与窗口变化使用位掩码。视觉依据仅附加到分离的加密活动副本，可在本机关闭。

记录页和菜单共用 `src/web/time-suggestions.js`、`minute-suggestions.js` 与 `suggestion-history.js`。同一刻钟存在旧汇总时走兼容估算。已有时间、忽略区间与批量规则共同决定待处理建议。展示聚合在 `suggestion-rows.js`，明细在 `minute-review.js`，刻度展开在 `vision-rail.js`。回顾仅汇总实际已计入时段。修改后运行 `automation_minutes_test.go`、`tests/minute-suggestions.test.js`、`tests/time-review.test.js` 和 `tests/vision-rail.browser.cjs` 等回归测试，验收场景见[实施计划](minute-timeline-plan.md)。

后台时钟在 `src/automation_quarter.go`，界面与原生宿主共享 `quarterDecision`。每分钟轻量检查到期状态，每次只处理一个已结束的刻钟。默认在结束后 26 分钟结算。按需开启未匹配延续时，视觉等待窗口取原窗口与前后关联时限的较大值。前台、提醒和后台均使用 `minuteSuggestions`，只允许真实观测作为续接起点。个人活动的本机角色和默认不计入分组共同限定工作延续边界。Mac 关闭主窗口使用 JavaScriptCore，Windows 托盘按需启动短时 WebView2 子进程。尚无分钟采集的空段直接跳过。采用设置版本和手记版本双重校验，复用时间线差额保存和撤销。本机设置目录的「自动记录进度-*.json」按数据目录分开保存下一个待结算刻钟与设置版本。派发任务不前移进度，结算成功、明确留给人工或确认无活动后再原子保存。重启按原日期续算，不随撤销回滚，不上传。首次升级取仍在等待期内且不早于本机设置最后更新时间的完整刻钟。请在 `src/` 运行 `go test -run TestQuarter -v .` 和 `node --test tests/quarter-clock.test.js`。后者按刻钟模拟并与全天复算比较，前者使用隔离存储，安装 Node 后还会执行内嵌判定代码。Mac 上用 `JOURNAL_TEST_JSC=1 go test -run TestQuarterMacDay -count=1 -v .` 另跑 96 轮 JavaScriptCore 判定与工时写入。

## 从哪里改

Go 在本机提供 HTTP 服务，`src/main.go` 通过 `go:embed` 将 `src/web/` 编入程序。Mac 的 Swift 窗口加载内置的 `journal-core` 服务，Windows 使用 WebView2。**改动网页后要重新编译 Go 并重启对应实例**，刷新旧应用仍会加载旧资源。

下表中的路径均相对 `src/`。

| 任务 | 先看这些文件 |
| --- | --- |
| 页面结构、状态和事件 | `web/index.html` → `web/app.js` 中的模块初始化与保存回调，计算规则看 `web/model.js` |
| 项目、回顾和工作入口 | `web/projects.js`、`web/weekly.js`、`web/time-review.js`、`web/work-links.js` |
| 时间线和采集 | `web/auto.js`、`web/auto-timeline.js`、`web/time-suggestions.js`，后端看 `automation*.go` |
| 笔记与编辑器 | `web/markdown.js`、`web/note-header.js`、`web/desktop-editor.js`，富文本内核源码在 `editor/` |
| 存储、历史和同步 | `main.go` 定义结构与接口，`storage.go` 落盘，`history.go` 管撤销，`cloud_records.go` 和 `sync_merge.go` 处理云端记录与合并 |
| 原生窗口与系统交互 | Mac 看 `macos.swift`、`AutoObserver.swift`，Windows 看 `window_windows.go`、`work_links_windows.go`，对照前端桥接调用 |

**数据边界**。项目内容在 `data/`，设备配置、界面偏好和缓存放在 `local/`。只写本设备的采集目录。远端活动只进本机缓存，不能写回共享目录或当成本机更新上传。详见 [同步说明](cloud-sync.md)。

例如，工作入口的名称、地址、备注、置顶、完成状态和手动顺序随项目同步，最近打开时间和排序偏好留在本机。项目资料夹按设备绑定，能唯一匹配时保存相对路径，入口不传输文件。新增持久化字段时沿这条链检查旧数据读取、保存、撤销、云端往返与冲突合并，参考 `work_links_test.go`。

Markdown 中的工作入口引用使用 `[@](#journal-work/项目ID/入口ID)`，不复制名称或路径。`editor/work-mention.js` 管理节点和 Markdown 往返，`web/work-mentions.js` 负责候选与标签，打开动作复用 `web/work-links.js`。改动后运行 `tests/work-links.browser.cjs`。

## 设计与验收

- 先找同类控件。图标用 `web/toolbar-icons.js`，筛选用 `web/checklist-controls.js`，滚动用 `web/scrollbars.js`。周记、当日备注、总体笔记和记录弹窗共享编辑器与标题栏。
- 从 `web/style.css` 和对应模块样式入手。沿用主题变量、字号和间距，按文字基线与图标实际轮廓对齐。检查浅色、深色和非默认主题，避免写死绿色。
- 用空内容、长名称、多行备注和窄窗口检查布局。验证悬浮、键盘、取消、保存和重新打开。跨入口改动逐处验证，原生文件选择、外链和退出保存还需在对应系统实测。

## 安全预览与测试

以下命令从仓库根目录运行，使用 POSIX shell。Go 版本要求见 [go.mod](../src/go.mod)，依赖已随 `src/vendor/` 提交。Mac 优先用 Homebrew 的 Go，先用 `go version` 和 `go env GOROOT` 核对。普通界面修改无需安装前端依赖。仅改富文本内核时按 [编辑器说明](../src/editor/README.md) 重新生成离线资源，再编译应用。

```sh
demo=$(mktemp -d)
python3 scripts/make-demo.py --output "$demo/sample"
(cd src && go run -mod=vendor . --ui-only --no-open --window-url --data-dir "$demo/sample/data" --auto-home "$demo/sample/local")
```

打开终端中带 `?token=` 的完整地址（只用端口地址会返回 403），切到 2026-10-28 查看示例。按 Ctrl+C 停止。生成器要求输出目录尚不存在。不要公开会话地址或用真实数据测试导入、同步和删除。

```sh
(cd src && go test ./...)
(cd src && node --test tests/*.test.js)
git diff --check
```

Go 测试在 `src/*_test.go`，前端单测在 `src/tests/*.test.js`。浏览器脚本 `*.browser.cjs` 需单独运行，先查看目标脚本的浏览器和环境变量要求。以下工作入口示例需要 Node.js、Playwright 和 Microsoft Edge。

```sh
testdir=$(mktemp -d)
(cd src && go build -mod=vendor -o "$testdir/core" .)
JOURNAL_CORE="$testdir/core" node src/tests/work-links.browser.cjs
```

若 Playwright 装在仓库外，可用 `JOURNAL_PLAYWRIGHT_MODULE` 指向模块目录。设置 `JOURNAL_PLATFORM=windows` 可测 Windows 布局，无法代替 Windows 原生验证。

## 构建桌面应用

| 目标 | 从仓库根目录运行 | 产物 |
| --- | --- | --- |
| macOS 13+，需 Xcode Command Line Tools | `./scripts/build-macos.sh` | `项目手记.app`，含 Intel 和 Apple Silicon |
| Windows x64，可交叉编译 | `./scripts/build-windows.sh` | `项目手记-Windows.exe` 和 `build/windows/licenses/` |

- 两个脚本均可用 `JOURNAL_GO` 指定 Go 可执行文件。Mac 可用 `JOURNAL_OUTPUT_DIR="$(mktemp -d)"` 作为命令前缀试构建，避免覆盖本地应用。签名和许可由脚本处理。Windows 仅在修改图标或 manifest 后需要用 PowerShell 运行 `scripts/build-windows-resources.ps1`，需安装 rsrc。
- 替换本地应用前正常退出旧实例，等待保存成功。保存受阻时保留窗口，不强制结束。更新后在 Mac 上执行 `open "$PWD/项目手记.app"`，确认页面可用，并核对 `local/macos/startup-times.jsonl` 本次启动的 `pageReady`。
- 提交前检查 `git status -sb` 和 `git diff --cached`。保留已有工作，勿提交个人记录、设备配置、密钥、临时截图或应用包。

### macOS 本机签名与权限延续

- 使用 `./scripts/build-macos.sh`，包括用 `JOURNAL_OUTPUT_DIR` 指定临时输出目录时。脚本优先取 `JOURNAL_SIGN_IDENTITY`，其次读取 `~/Library/Application Support/ProjectJournal/signing-identity`。配置内容为一行 40 位签名证书指纹，可通过 `security find-certificate -a -Z ~/Library/Keychains/login.keychain-db` 核对。自签开发证书可能不会出现在 `security find-identity` 的“有效身份”列表中，但只要 `codesign` 能实际使用该证书即可。私钥只在钥匙串，不拷入源码、应用包或同步目录。
- 本机开发请长期沿用同一个专用身份和 bundle ID。没有配置的全新安装仍可临时签名。缺少已配置的身份、签名验证失败或尝试临时签名覆盖证书签名应用时，脚本会停止。确认钥匙串可访问后重试，不要通过 `codesign --sign -` 手动重签。若在受限环境中看不到身份，请在本机钥匙串可用的环境构建。
- 安装前应同时验证应用和内嵌后端。用 `codesign -dr - 项目手记.app` 对比旧版和新版的 designated requirement，证书签名版本的身份应保持一致。更换签名身份时需在系统设置中重新授权辅助功能及屏幕录制。若旧条目已勾选但应用报告无权访问，请移除旧条目并重新选择当前目录的应用，完全退出后重开。不要自动重置系统权限数据库。
- 本机自签身份仅用于个人开发，不随源码分发，不提供 Apple 公证。公开发布使用独立的签名与公证流程。详见 [Apple TN3127](https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements)。

## 截图与分发

生成 README 截图：先编译一个独立后端，再安装测试用 Playwright：

```sh
cd src
go build -o /tmp/project-journal-demo-core .
cd ..
npm install --prefix /tmp/project-journal-browser playwright
/tmp/project-journal-browser/node_modules/.bin/playwright install chromium
JOURNAL_CORE=/tmp/project-journal-demo-core JOURNAL_PLAYWRIGHT=/tmp/project-journal-browser/node_modules/playwright node scripts/screenshots.cjs
```

截图脚本自行创建临时演示目录、启动独立后端并在结束后清理，只向 docs/images 写入图片；不会连接现有应用。

## 分发许可

构建脚本通过 scripts/copy-release-licenses.sh 收集项目、第三方与 Go 工具链许可。Mac 应用内含 Resources/licenses；Windows 的 build/windows/licenses 必须和 exe 一起打包。不要删掉这些声明。

发布前运行 Go/JavaScript 测试，并分别构建两平台发布包。macOS 默认使用临时签名，可配置本机固定签名，尚未经过 Apple 公证；Windows 包尚无代码签名。Windows 运行与原生权限行为仍需实际设备验证。

## 本机 AI 助手

见 [本机插件安装和权限说明](../integrations/README.md)。授权与提案管理在 `src/web/mcp-settings.js`，仅应用会话能调用 `/api/mcp` 和 `/api/mcp/decide`。插件通过 `integrations/project-journal/server.py` 的标准输入输出对接 `src/mcp_api.go`，只接受独立短期凭据。不要在工具中直接访问数据库、通用会话或授权接口。回归测试使用独立的临时数据和本机目录。

入口图标映射在 `src/web/work-icons.js`，可选字段 `WorkLink.icon` 只保存图标名，缺省按地址推断。修改图标后一起检查菜单、编辑标题、Markdown 候选及行内引用。

斜杠菜单由 `editor/slash.js` 管理编辑事务，和 `editor/work-mention.js` 共享 `editor/suggestion-keys.js`。候选列表在 `web/slash.js`。内部笔记链接使用 `#journal-note/项目ID`，可追加 `/YYYY-MM-DD`。跳转前由 `web/app.js` 保存草稿。编辑器构建后用 `node editor/slash.browser.cjs`、`node tests/comfort.browser.cjs` 和 `node tests/refined-motion.browser.cjs` 验证菜单、位置恢复、撤销及动效。
