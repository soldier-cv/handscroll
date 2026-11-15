# 长卷 · 安装与升级（固定目录，一行命令）

> **只要一条命令、不要说明**：安装 / 升级 / 校验都用同一条，**目标目录与首次安装时保持一致**。
> 命令执行完，回 `chrome://extensions` 点一次「重新加载」即可。

> **这是自用分发版**，官方扩展商店没有；未打包扩展不能改写自身文件，Windows 版 Chrome
> 也不允许自助 `.crx` 静默安装 / 更新，所以只能「解压覆盖 + 开发者模式加载」。
> 前提：设备能访问 `100.64.0.88`（ZeroTier / 局域网内）。

---

## 一、安装（Chromium 系：Chrome / Edge / Brave / Vivaldi）

### 1. 下载并解压到固定目录

**关键约束：目录一旦选定就不要移动或改名** —— 未打包扩展的 ID 由目录路径决定，
路径变了 ID 就变，设置与已存的结果（IndexedDB）会全部读不到。
把下面命令里的路径当成永久路径，升级时仍然是同一条。

Windows（PowerShell 一行）：

```powershell
iwr http://100.64.0.88:8088/res/handscroll/handscroll-release.zip -OutFile "$env:TEMP\hs.zip"; Expand-Archive "$env:TEMP\hs.zip" -DestinationPath "$env:LOCALAPPDATA\handscroll" -Force
```

macOS / Linux：把 zip 解压到 `~/handscroll`，确保该目录下直接能看到 `manifest.json`。

### 2. 加载

地址栏打开 `chrome://extensions`（Edge 是 `edge://extensions`）：

1. 右上角打开 **开发者模式**
2. 点 **加载已解压的扩展程序**
3. 选第 1 步的目录（里面直接能看到 `manifest.json`）

加载后工具栏出现印式图标即可使用。

### 3. 日常使用

- 点图标 → 选「整页 / 框选」→ 点「长截图」或「录制」
- 快捷键 `Alt+Shift+S` / `Alt+Shift+R`，被系统占用时去 `chrome://extensions/shortcuts` 改
- 采集 / 录制时页面上有 HUD 显示进度、计时、暂停、停止、丢弃；`Esc` 取消采集
- 结果页可预览、裁剪、复制、下载；「全部」看历史，7 天后自动清理

---

## 二、升级（每次约 10 秒）

**重复第 1 步那条命令即可**：它会下载最新版并覆盖同一个目录。
然后回 `chrome://extensions` 点扩展卡片上的 **重新加载**（或在设置页「更新」分组点
「重载扩展」）。设置与历史结果不会丢，因为目录没变。

查询当前最新版本：

```powershell
iwr http://100.64.0.88:8088/res/handscroll/version.txt
```

扩展内也能查：设置页 →「更新」→「立即检查」。首次检查会请求一次读取内网版本信息
的权限（`http://100.64.0.88:8088`），**只 GET 几百字节的版本号，不上传任何画面、音频
或结果**；不授权也能直接复制命令手动更新。

版本说明见 [`CHANGELOG.md`](http://100.64.0.88:8088/res/handscroll/CHANGELOG.md)。

---

## 三、校验（可选）

```powershell
# 分发包 sha256 与实算值比对
Get-FileHash "$env:TEMP\hs.zip" -Algorithm SHA256
iwr http://100.64.0.88:8088/res/handscroll/handscroll-release.zip.sha256
```

---

## 四、为什么不能自动更新

未打包扩展**不能改写自身文件**；Windows 版 Chrome 从 138 起封掉了非商店 `.crx` 的
自助安装 / 更新。所以「集成更新」只能是：检查版本 → 给出同一条命令 → 人执行 →
重新加载，而不是静默自更新。这与「纯本地、不上云」不冲突：版本查询是只读的 GET，
不涉及任何云服务、账号或数据上传。
