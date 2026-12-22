# 汪汪工作台（AgentGlass）

一款运行在 Windows 10/11 上的桌面透明悬浮工作台（WebView2 + 纯 Python 后台），用于一站式查看：

- **本机 AI 用量 & 半年热力图**：自动读取本机 Codex（含 `.jsonl.zst` 压缩与归档）、WorkBuddy、ZCode、OpenCode、DeepSeek Harness、Antigravity（反重力）的 Token 消耗，支持按 Agent / 按模型切换与 26 周用量热力图。
- **订阅额度与 API 余额**：GPT / Codex、OpenCode Go、Antigravity（`agy /usage`）、DeepSeek API 余额，支持低额度预警。
- **多台 SSH 仿真服务器状态与占用识别**：延迟、CPU/内存、在线状态，自动识别远程仿真进程是自己占用还是他人占用。
- **本机临时文件与浏览器缓存清理**：预览后二次确认清理，内置安全路径白名单。

> 通过工作台保存的 OpenCode Go 和 DeepSeek 密钥使用 Windows DPAPI 加密。Codex 的登录凭据由 Codex 管理。工作台通过本机 CLI 查询订阅额度，不读取或复制登录文件内容。

---

## 一、直接运行（免配置）

1. 解压 `AgentGlass-win64.zip`，把 `AgentGlass.exe` 放到任意目录双击即可使用。
2. 需要系统已安装 Microsoft Edge WebView2 Runtime（Windows 11 默认自带，Windows 10 若缺失可从微软官网下载 Evergreen Runtime）。
3. 可在界面右上角 **设置** 中配置：透明度、深浅主题、毛玻璃质感、开机自启、API 密钥；在 SSH 卡片里添加自己的服务器与“我的关键词”。
4. 关闭窗口默认最小化到托盘；右键托盘图标可退出，或在命令行执行 `AgentGlass.exe --quit`。

> 首次运行时，未签名的 PyInstaller 单文件程序可能被 Windows Defender 提示拦截，可选择“仍要运行”，或按下方步骤从源码自行构建。

---

## 二、二次开发与自行打包

> **如果你用 AI 编程助手（Codex / Claude Code / Antigravity / Cursor 等）来部署或二次开发**：直接把解压后的源码目录交给你的 Agent，并让它按根目录的 [AGENTS.md](AGENTS.md) 执行即可，里面写好了完整的环境搭建、个性化配置、PyInstaller 打包避坑、健康自检和桌面拉起命令。

### 环境要求
- Windows 10 / 11（64 位）
- Python **3.12**（建议勾选 Add Python to PATH）

### 一键脚本（推荐）

| 脚本 | 作用 |
|---|---|
| `dev_setup.bat` | 创建 `.venv` 虚拟环境并安装 `requirements-web.txt`（网络慢时提示清华源命令） |
| `dev_run.bat` | 从源码直接启动工作台（修改前端/后端后重启即可看效果） |
| `dev_test.bat` | 运行 Python 单元测试 |
| `build_exe.bat` | 先测试，再打包候选 EXE，通过 WebView2 自检后才替换 dist 中的文件 |

### 命令行方式（PowerShell）

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-web.txt

# 开发启动
.\.venv\Scripts\python.exe -X utf8 web_dashboard.py

# 运行单元测试
.\.venv\Scripts\python.exe -X utf8 -m unittest discover -s tests -p "test_*.py"

# 自动测试、打包并自检
.\build_exe.bat

# 单独复验已经打包的程序。多屏检查可加 --dpi-check
.\.venv\Scripts\python.exe -X utf8 verify_build.py .\dist\AgentGlass.exe
```

打包不会强制结束其他实例。若正式版正在运行，Windows 可能拒绝替换。请从托盘正常退出后再执行打包脚本，或直接使用脚本提示的已验证候选文件。自检会启动单独的预览实例，读取本机历史，不主动连接 SSH 或查询线上额度。请先关闭已有预览实例。

---

## 三、核心目录结构（二次开发速查）

| 文件 / 目录 | 职责 |
|---|---|
| `web_assets/index.html`、`app.js`、`style.css` | WebView2 前端界面（纯原生 HTML/CSS/JS，无前端构建步骤） |
| `web_dashboard.py` | 桌面主入口、pywebview 桥接（严格命令白名单）、偏好持久化、自启 |
| `web_native.py` | Win32 原生能力：托盘图标、毛玻璃（Acrylic/Mica）、拖动/缩放、多屏 DPI |
| `web_rpc.py`、`web_backend.py` | 主窗与后台采集进程之间的私有继承管道（JSON 帧通信） |
| `headless_backend.py` | 后台采集调度、快照拼装、低额度预警、SSH 多服务器协调 |
| `token_stats.py`、`*_stats.py`、`heatmap_cache.py` | 各 AI 工具本机 Token 增量解析与 26 周热力图缓存 |
| `monitor.py`、`antigravity_quota.py` | 订阅额度、DeepSeek 余额、Antigravity ConPTY 额度读取 |
| `ssh_status_tray.py`、`collector.py`、`session_probe.py`、`server_profiles.py` | SSH 持久探针、资源流采集与多服务器配置管理 |
| `server_occupancy.py` | 远程仿真进程占用识别（可在界面“我的路径关键词”自定义匹配词） |
| `cache_cleanup.py`、`script_cleanup.py` | Temp 与未运行浏览器缓存扫描和清理 |
| `AgentGlass.spec` | PyInstaller 打包配置 |
| `tests/` | Python 单元测试与可选的离线界面回归测试 |

---

### 可选的界面回归测试

开发环境已有 Node.js、Playwright 和 Chromium 时，可运行 `node tests/dashboard_ui.cjs`。也可通过 `CHROMIUM_PATH` 指定浏览器可执行文件。测试使用模拟数据和离线页面，覆盖四种窗口宽度，不连接实际账户或 SSH 服务器。工作台日常运行无需 Node.js。

## 四、统计与状态说明

### Codex 提示“登录已失效”怎么办

1. 在 Codex 确认当前账号和工作区，必要时用 ChatGPT 重新登录。如果用外部工具切换了账号，请确认桌面端也已切换。
2. 回到工作台，点击 GPT / Codex 卡片中的“重试”。不需要向工作台粘贴令牌或提供登录文件。
3. 认证失败时，工作台隐藏前一个登录的额度，自动查询间隔延长至 5 分钟。检测到登录文件更新时间或文件标识改变时，下一轮刷新可提前重试。其他服务照常刷新。

查询失败不代表额度耗尽。临时网络故障会保留标有“上次”的历史数据。低额度预警只使用当前有效的数据。

### 用量与连接


- 热力图升级后会重新核对近 26 周的本机用量。历史补读和七天刷新使用独立读取器。常规补读只核对近期记录，每隔七天重读一次全窗口，以纳入延迟归档或修订的历史记录。部分来源读取失败时保留已确认的历史值，显示待补来源，并延长自动重试间隔。
- 七天堆叠图按每天的总量决定柱高，极小的非零用量用圆点标记。已打开的明细表会跟随刷新。
- 最低额度优先采用成功更新且未过期的来源。若只有历史值，会标注“上次”。SSH 在线数包含仍在运行的会话，新建登录失败会单独提示。
- 主窗口支持边缘和四角缩放。悬浮球和调色盘为固定尺寸，可拖动位置。已安装的 SF Pro Text 和苹方可由系统字体回退机制选用。
- 清理会扫描各用户 Temp、Windows Temp 和浏览器缓存，包含新文件和非 .tmp 文件。删除是永久操作，请先查看扫描结果并长按确认。目录链接和多硬链接文件会跳过。执行期间检测到 Chrome 或 Edge 启动后，将跳过对应浏览器的剩余缓存。

相关问题、处理范围和复测方法见 [代码审查记录](docs/code-review.md)。

## 五、给朋友的小提示

- **数据存放位置**：你的个人配置、SSH 列表、热力图缓存都会自动生成在 `%LOCALAPPDATA%\QuotaGlass`，与源码目录完全隔离。
- **服务器占用识别**：若使用 SSH 服务器占用检测，可在编辑服务器时于“我的路径关键词”里填入你自己的目录名或用户名缩写（如 `alice`）。
