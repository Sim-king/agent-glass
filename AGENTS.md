# AGENTS.md — 汪汪工作台（AgentGlass）AI Agent 部署与二次开发指南

本文件面向帮助用户部署、配置或二次开发本项目的 AI 编程 Agent（Codex / Claude Code / Antigravity / Cursor / OpenCode 等）。请严格遵循以下架构约定、部署流程与 Windows 避坑规则。

---

## 1. 项目概览与架构边界

- **运行环境**：Windows 10/11（64 位）、Python 3.12、系统自带 Microsoft Edge WebView2 Runtime。
- **架构**：
  - **前端**（`web_assets/index.html`、`app.js`、`style.css`）：纯原生 HTML/CSS/JS，**无 Node/npm 构建步骤**，修改后重启程序即生效。
  - **窗口宿主与安全桥**（`web_dashboard.py`、`web_native.py`）：`pywebview` + Win32 原生托盘 / 毛玻璃（Acrylic/Mica）/ 多屏 DPI / 拖动缩放。
  - **后台采集进程**（`web_rpc.py`、`web_backend.py`、`headless_backend.py`）：通过私有继承管道（JSON 帧，禁用 pickle）与前端隔离通信；无 PySide6/Qt 依赖。
  - **统计与监控模块**：`token_stats.py`、`workbuddy_stats.py`、`harness_stats.py`、`antigravity_stats.py`、`heatmap_cache.py`、`monitor.py`、`antigravity_quota.py`、`ssh_status_tray.py`、`collector.py`、`session_probe.py`、`server_profiles.py`、`server_occupancy.py`、`cache_cleanup.py`、`script_cleanup.py`。
- **用户数据目录**：所有运行数据与配置都保存在 `%LOCALAPPDATA%\QuotaGlass`（含 DPAPI 加密的 `dashboard.json`、`web-ui.json`、`heatmap_cache_v1.json`、`ssh/`），**与源码目录隔离**。

---

## 2. 首次接手自动部署清单（按顺序执行）

当用户让你“帮我部署 / 启动 / 打包汪汪工作台”时，按以下 6 步执行：

### 步骤 1：确认 Python 3.12 与创建虚拟环境
> **注意**：Windows 上裸命令 `python` 常指向 Microsoft Store 占位符（`WindowsApps\python.exe`），优先使用 `py -3.12` 或 `py`。

```powershell
py -3.12 --version
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements-web.txt
```
如果 PyPI 下载缓慢或超时，改用国内镜像：
```powershell
.\.venv\Scripts\python.exe -m pip install -i https://pypi.tuna.tsinghua.edu.cn/simple -r requirements-web.txt
```

### 步骤 2：运行单元测试验证环境
```powershell
.\.venv\Scripts\python.exe -X utf8 -m unittest discover -s tests -p "test_*.py"
```
- 正常应在 ~1–2 秒内全量通过，且零 PySide6 依赖。
- 测试启用了 `tests/proxy_test_guard.py` 全局保护，禁止测试中触发真实注册表写入、进程终止或 `subprocess.Popen`。

### 步骤 3：按新用户情况做个性化配置（动手前先询问用户）
1. **SSH 仿真服务器占用识别**：
   - `server_occupancy.py` 默认识别 `antigravity` 与 `CodexSimulations` 目录，不包含个人标识。
   - 引导用户在界面编辑服务器时的“我的路径关键词（`my_keywords`）”中填写自己的目录名或用户名缩写，即可自动区分自己与他人任务。
2. **本机 SSH 服务器导入**：
   - 如用户有 `~/.ssh/config` 里的仿真服务器，可询问后在界面或通过 `HeadlessService.dispatch('ssh_save', ...)` 注册。
3. **API 密钥 / 订阅额度**：
   - DeepSeek API Key / OpenCode Go 凭据请引导用户在程序右上角 **设置** 界面输入（自动 DPAPI 加密写入 `%LOCALAPPDATA%\QuotaGlass\dashboard.json`），**切勿硬编码进源码或提交到 Git**。
   - 如用户安装了 Antigravity CLI（`agy`），程序会自动通过 ConPTY 静默调用 `/usage` 读取官方额度（不消耗 LLM Token）。

### 步骤 4：打包单文件 `dist\AgentGlass.exe`
先在独立目录构建候选文件，避免覆盖运行中的 EXE。`build_exe.bat` 使用 cmd 重定向 PyInstaller 日志，自动运行单元测试和隔离预览自检。通过后才会替换 `dist\AgentGlass.exe`。如果目标文件被占用，保留脚本输出的候选文件，通过托盘正常退出对应工作台后再安装。不要按进程名批量强退。

```powershell
.\build_exe.bat --nopause
if ($LASTEXITCODE -ne 0) { throw '请检查脚本输出及候选目录中的 build.log' }
```

### 步骤 5：检查打包后的 WebView2 健康报告

上一步生成 `qa\candidate-*\health-*.json`。若需要单独验证现有 EXE，可用以下命令。一次只运行一个预览实例。

```powershell
.\.venv\Scripts\python.exe -X utf8 verify_build.py .\dist\AgentGlass.exe
if ($LASTEXITCODE -ne 0) { throw '打包自检失败' }
```

验收时检查本次新生成的报告。`ready`、`tokens_loaded`、`backend_alive`、图表和模式切换检查应为真，`horizontal_overflow` 应为假，`errors` 应为空。需要自动跨屏检查时加 `--dpi-check`。该检查不覆盖真实鼠标拖动。

### 步骤 6：持久化启动桌面端（与创建快捷方式）
> **重要避坑**：在 Agent 终端里直接 `& .\dist\AgentGlass.exe` 启动的进程会随终端会话退出被系统回收。请用 `Win32_Process.Create` 独立拉起，并核验进程与命名管道：

```powershell
$exe = (Resolve-Path '.\dist\AgentGlass.exe').Path
$cwd = (Get-Location).Path
$res = ([wmiclass]'Win32_Process').Create("`"$exe`"", $cwd, $null)
"LAUNCH_RETURN=$($res.ReturnValue) PID=$($res.ProcessId)"
Start-Sleep -Seconds 5
"AGENTGLASS_PIDS=" + ((Get-Process AgentGlass -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id) -join ',')
"PIPES=" + ((Get-ChildItem '\\.\pipe\' -Filter 'AgentGlass*' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name) -join ',')
```
- 正常应看到 `LAUNCH_RETURN=0`、2–3 个 `AgentGlass` 进程，以及命名管道 `AgentGlass-dashboard-local`。
- 若用户需要桌面快捷方式，可用 WScript.Shell 创建指向 `$exe` 的 `.lnk`；开机自启可直接在软件右上角 **设置** 里打开。
- 命令行优雅退出：`.\dist\AgentGlass.exe --quit`。

---

## 3. 二次开发速查与关键约束

### 常见改动落点
| 需求 | 修改位置 |
|---|---|
| 新增/修改 AI 工具 Token 统计 | `token_stats.py` + 新增 `*_stats.py`；若历史口径变化，需把 `heatmap_cache.py` 的 `CACHE_VERSION` 递增以自动触发缓存重建 |
| 修改热力图 / 趋势图 / 卡片交互 | `web_assets/app.js`、`web_assets/style.css`、`web_assets/index.html` |
| 新增前后端操作命令 | 同时加入 `web_dashboard.py` 的 `Bridge.action()` 白名单与 `headless_backend.py` 的 `HeadlessService.dispatch()` 白名单，并做严格参数校验 |
| 修改 SSH 远端采集脚本或占用识别 | `ssh_status_tray.py`、`collector.py`、`server_occupancy.py` |
| 新增动态/懒加载 Python 模块 | 同步加入 `AgentGlass.spec` 的 `hiddenimports`，否则源码能跑但打包后的 `AgentGlass.exe` 会报 `ModuleNotFoundError` |

### 不可破坏的安全与工程红线
1. **严格安全边界**：
   - 前端 CSP 锁定为 `script-src 'self'`（禁止恢复 `unsafe-inline` / `unsafe-eval`）。
   - `web_assets/app.js` 禁止对任何后端/远端动态文本使用 `innerHTML`（仅允许内置静态 SVG 图标），所有文本一律走 `textContent` / DOM API。
   - 账号密钥与私钥**严禁**出现在 `snapshot()` 返回值中，严禁离开后台进程。
   - 全项目禁止 `shell=True`、`os.system`、`eval`、`pickle`；SSH 调用必须用参数列表加 `--` 分隔主机名。
2. **Windows 命令行长度限制**：
   - 远端 PowerShell 脚本超过 `cmd.exe` 的 8191 字符限制时会报错，必须走 `ssh_status_tray.py` 的 `encode_ps_command()`（自动 Gzip+Base64 压缩）。
3. **日志性能红线**：
   - 活跃 `.jsonl` 日志（Codex / WorkBuddy）采用字节偏移增量尾读，修改解析逻辑时保留增量缓存路径，确保常规 7 天热刷新保持在 0.2 秒以内。
4. **每次改动后闭环**：
   - 跑完 `unittest` → 重新打包 `dist\AgentGlass.exe` → 跑通 `--preview --web-health` → 重启桌面端确认存活。

### UI / 动效工艺清单（源自 Emil Kowalski / Impeccable / Sonner / Floating UI）
- **克制动效（按频率决策）**：高频快捷键（`1`–`5`）零动画延迟（`data-kbd="1"`）；普通控件响应保持在 `100–200ms`，禁止在未明确价值的地方堆砌装饰动效。
- **正确曲线与起点**：统一使用自定义 `--ease-out: cubic-bezier(.23, 1, .32, 1)`，禁止 `ease-in` 与 `transition: all`；入场从 `scale(.95–.96) + opacity: 0` 起步，禁止 `scale(0)`；退出比入场更利落。
- **锚点感知与防裁切**：弹出菜单（`#picker`）根据触发按钮计算 `transform-origin` 并自动翻转/偏移；热力图提示气泡（`.hm-tooltip`）具备“预热瞬切”（`data-instant="1"`）与左右边界防裁切。
- **可打断过渡与兜底**：通知（`#toast`）采用可打断的 Sonner 堆叠卡片（悬停展开并暂停倒计时）；所有冷启动区块提供低对比骨架屏占位，且全部动效在 `prefers-reduced-motion: reduce` 与 `data-visible="false"` 下自动暂停。
