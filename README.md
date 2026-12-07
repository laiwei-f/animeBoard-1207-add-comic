<div align="center">

# 追番养肥看板 Pro · Anime Tracker Pro

**极简编辑风格的追番养肥、系列原作联动与桌面沉浸播放看板**

[![Tauri 2](https://img.shields.io/badge/Tauri-2.x-24C8D8?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Windows Portable](https://img.shields.io/badge/Windows-单文件便携_EXE-0078D4?style=flat-square&logo=windows&logoColor=white)](#cloud-build)
[![GitHub Actions](https://img.shields.io/badge/Build-GitHub_Actions-2088FF?style=flat-square&logo=github-actions&logoColor=white)](#cloud-build)

<p>
  告别杂乱表格与剧透弹窗——集 <b>养肥进度追踪</b>、<b>轻小说/漫画原作跳跃标注</b>、<b>3D 弧形书架</b>、<b>系列时间线思维导图</b> 与 <b>桌面防漏流纯净播放窗</b> 于一体的单文件桌面工具。
</p>

</div>

---
<img width="3840" height="2018" alt="image" src="https://github.com/user-attachments/assets/79b4a7b5-8d8d-4844-be59-2f7c00f1214a" />
<img width="3840" height="2019" alt="image" src="https://github.com/user-attachments/assets/3336db59-a27c-4a64-8071-6b4dc00c9320" />
<img width="3840" height="2018" alt="image" src="https://github.com/user-attachments/assets/87ee4704-1dce-4983-bf52-1fd629bcc23d" />
<img width="3840" height="2018" alt="image" src="https://github.com/user-attachments/assets/7c1b1ab1-5a8a-465f-92a7-bf4984a660bb" />



## 目录

- [核心功能特色](#features)
- [使用技巧与避坑指南](#tips)
- [快捷键速查](#shortcuts)
- [GitHub 云端编译单文件 EXE](#cloud-build)
- [本地开发与调试](#dev)

---

<a id="features"></a>
## 核心功能特色

### 1. 五大可视化追番视图
| 视图模式 | 设计亮点 | 适用场景 |
| :--- | :--- | :--- |
| **卡片网格** | 杂志编辑风单层纸面卡片，统一系列层级图标（正传 / 剧场版 / 一级外传 / 外传的外传） | 日常快速追番、`+1` 集数推进、多条件筛选 |
| **弧形书架** | 仿 3D 立体弧形陈列与正对书脊镂空样式，大库容下依旧流畅滚动；底部居中搭配中英双语人生哲理随感 | 沉浸式巡礼收藏，按系列与视觉感受挑选今晚要看的番 |
| **思维导图** | 支持 **分支导图**（Hub 辐射 + 平滑贝塞尔连线 + 关系标签）与 **时间线泳道**（按时间列与并行序排列），支持画布拖拽与缩放 | 一眼理清长篇系列的正传、前传、并行外传与派生关系 |
| **年份分区** | 按开播年份折叠分组展示 | 回顾各年度新番、补完老番归档 |
| **系列聚合树** | 树状层级目录直接呈现母本与衍生作品隶属 | 快速定位某部冷门 OVA / 外传在系列中的位置 |

### 2. 原作联动与「改编跳跃区间」追踪
- **专属系列原作书库**：为每个系列维护关联的轻小说、漫画、Web 小说或游戏原作，并录入分卷进度。
- **改编区间精准标注**：在番剧条目中记录对应原作的起始卷/话，支持标记 **跳过章节（Jump Range）** 或补充改编差异备注。
- **一键定位跳转**：在右侧详情栏点击「定位原作」，直接跳转并高亮区分显示动画已改编到的原作对应分卷，看完动画无缝接档小说/漫画。

### 3. 追番养肥、排期日历与多维筛选
- **养肥阈值提醒**：自定义「养肥起看集数」，待看集数达标自动亮起提醒；实时显示已攒集数与更新动态。
- **周一首列迷你播出日历**：右侧详情栏直观呈现本周排期与播出日高亮；支持打开完整追番日历并导出 `.ics` 日程文件导入系统日历。
- **精细筛选体系**：支持关键词 `/` 速搜、系列过滤、**多选年份**、**声优**、**题材标签**、连载/完结状态以及观看优先级排序。

### 4. 三种内置播放方案与桌面级防漏流
- **Edge / Brave 纯净窗（推荐）**：以无地址栏 `--app` 独立窗口打开播放页，**未最小化或关闭时自动浮于看板上层**，方便边看画面边在右侧面板写观后感与备注；内置页内跳转拦截，点击「开始播放」等外跳按钮留在当前窗口继续播放。
- **内置独立播放窗（WebView2）**：直接调用系统原生 WebView2 核打开播放页，支持无痕防缓存模式，并拦截页内新窗口在同窗跳转。
- **弹窗内嵌（毛玻璃）**：适合直链视频（`.mp4` / `.webm` / `.m3u8`）或标准嵌入页；支持拦截源站全屏按钮，使其仅铺满当前内嵌播放视口而不破坏整体布局。
- **代理与防地区限制**：支持自动探测本机常见代理端口（Clash / Clash Verge / v2rayN / Sing-box 等）与 Windows 系统代理，一键配置禁用 HTTP/3 QUIC、屏蔽 WebRTC 本地 IP 探测与关闭本地 DoH 防 DNS 泄露。

### 5. 绿色便携、本地直开与高性能引擎
- **4~6 MB 单文件便携 EXE**：基于 Tauri 2 + 系统原生 WebView2，通过 `--no-bundle` 与 LTO 体积优化生成单文件 `追番养肥看板Pro.exe`，免安装双击即用。
- **绿色同目录存储**：优先写入程序同级 `AnimeTrackerData/anime_tracker_data.json`（若目录只读则回退系统本地数据目录），支持随时打开或无损迁移存储路径。
- **本地资源直开**：小说 `.epub` / `.pdf`、漫画 `.cbz` / `.zip` 等可绑定本地默认程序或自定义阅读器 / 解压软件（如 Bandizip、Calibre、Honeyview）一键呼出。
- **安全可逆**：防抖异步落盘 + 退出刷盘，支持 JSON 一键导入/导出与 `Ctrl + Z` 多步撤销。

---

<a id="tips"></a>
## 使用技巧与避坑指南

> 下面整理了日常使用中最常遇到的几个场景及最佳配置方式，建议收藏备用。

<details open>
<summary><b>1. 为什么 Edge / Brave 纯净窗里主浏览器的油猴（Tampermonkey）脚本不生效？</b></summary>

程序默认在纯净窗设置中开启了 **「锁定纯净播放窗」**。为了通过本机调试守护拦截网页内点击「开始播放」时弹出的新标签/新窗口，新版 Chromium 要求必须启用独立的配置目录（保存在数据目录下的 `CleanBrowserProfile`），这与你日常使用的主浏览器配置互相隔离，因此主浏览器已安装的扩展和脚本不会自动同步过去。

**两种解决方式按需二选一：**
- **方案 A（推荐：既防跳出，又用油猴）**：在弹出的纯净窗中访问浏览器扩展商店安装一次 Tampermonkey 并导入脚本即可；该配置目录持久化保存，以后每次启动纯净窗都会永久保留你的油猴与账号登录态。
- **方案 B（直接复用主浏览器所有插件与账号）**：进入右上角 **「本地/代理 → Edge / Brave 纯净窗」**，取消勾选 **「锁定纯净播放窗」**，即可直接复用主浏览器里现成的油猴与 Cookie；但取消隔离后，部分点击外跳播放的网页可能会在主浏览器新标签中打开。

</details>

<details open>
<summary><b>2. 挂了代理后部分播放站仍提示「不支持所在地区」怎么办？</b></summary>

网页端出现地区限制，往往不是代理没开，而是浏览器通过 **QUIC（UDP 443）**、**WebRTC STUN 探测** 或 **浏览器自带加密 DNS（DoH）** 绕过了本地代理暴露了真实地区。

**建议排查步骤：**
1. 点击左侧栏 **「本地/代理」** 打开设置面板；
2. 点击 **「重新检测本机端口」**，直接点选识别到的本地代理（例如 `7890` / `7897` / `10809`），或在全局 TUN 模式下留空代理地址；
3. 保持勾选 **禁用 HTTP/3 QUIC**、**屏蔽 WebRTC 本地 IP 探测** 与 **远程 DNS 解析**；
4. 点击 **「保存并立即重启生效」**；若内置 WebView2 仍因站点风控或登录态受限，将播放方式切换为 **「Edge / Brave 纯净窗」** 通常可直接解决。

</details>

<details>
<summary><b>3. 如何一边看番一边在看板写备注而不被遮挡？</b></summary>

1. 将播放方式设为 **「Edge / Brave 纯净窗」**，并保持勾选 `--app` 无地址栏纯净模式；
2. 打开视频后，将纯净窗调整到合适大小摆放在屏幕一侧或角落；
3. 当你点击主看板窗口输入剧集备注、调整原作分卷时，**只要纯净窗未关闭且未最小化，它会自动维持在看板上层**；暂时不需要看画面时点击最小化即可自动退层，恢复窗口后继续浮于看板上方。

</details>

<details>
<summary><b>4. 思维导图模式看不全或线条重叠时怎么操作？</b></summary>

- **鼠标拖拽画布空白处** 可自由平移视角，配合右上角缩放按钮或 `Ctrl + 鼠标滚轮` 缩放细节；
- 可随时点击 **「适应屏幕」** 一键居中所选系列的全部节点；
- 若某部作品同属多个时间线支线，推荐在顶部切换 **「分支导图」**（看层级派生关系）与 **「时间线泳道」**（按播出/故事时序对比）两种布局对照查看；
- **单击节点** 可在右侧详情栏联动查看排期与原作分卷，**双击节点** 可快速唤出编辑面板。

</details>

<details>
<summary><b>5. 在普通网页版点击「本地文件」无反应 / 数据如何安全迁移？</b></summary>

- **Tauri 桌面版 EXE**：直接调用 Windows 资源管理器或你指定的 `.exe` 阅读器打开，无需额外插件；
- **普通浏览器访问 Web 版**：受浏览器沙箱限制无法直接启动本地路径，可在 **「本地/代理」** 弹窗底部下载 `.cmd` 注册表脚本双击安装 `animeshelf:` 协议，或将默认行为切换为「仅复制路径到剪贴板」；
- **更换电脑或迁移磁盘**：点击左侧栏 **「更改目录」** 会自动将原有 `anime_tracker_data.json` 复制迁移到新位置；建议定期使用 **「导出备份」** 留存一份完整 JSON。

</details>

---

<a id="shortcuts"></a>
## 快捷键速查

| 快捷键 | 功能说明 |
| :---: | :--- |
| `F11` | 切换 / 退出主程序沉浸全屏模式 |
| `/` | 快速聚焦顶部搜索框（支持番剧名、系列、声优、标签检索） |
| `Ctrl + Z` | 撤销上一步删除或批量修改操作（支持多步回退） |
| `Esc` | 依次关闭最顶层弹窗 / 退出内嵌播放器全屏状态 |

---

<a id="cloud-build"></a>
## GitHub 云端编译单文件 EXE

仓库内置了开箱即用的 Windows 云端自动化构建工作流（[`.github/workflows/build.yml`](./.github/workflows/build.yml)），无需在本地配置 Rust 环境即可直接获取成品：

1. 将本项目完整源码推送至 GitHub 仓库的 `main` 或 `master` 分支（或手动在 **Actions** 页触发 `workflow_dispatch`）；
2. **自定义版本号与图标**：
   - 修改 `src-tauri/tauri.conf.json` 中的 `"version"` 字段，即可同步更新界面左上角版本显示、Windows 文件属性版本号与输出 EXE 文件名；
   - 将正方形图片命名为 `cover.png`（或 `cover.jpg` / `cover.jpeg` / `cover.webp`）上传到仓库根目录，云端编译会自动将其裁剪为透明圆角并生成全套程序图标；
3. 进入仓库的 **Actions** 标签页，等待 `Build Anime Tracker Pro (Tauri Windows EXE)` 运行完成（自动执行圆角图标生成、`npm run lint` 类型检查与 `npm run tauri:build`）；
4. 构建成功后，在该次运行页面底部的 **Artifacts** 区域下载 `anime-tracker-pro-windows-exe`；
5. 解压压缩包即可获得单文件绿色版 **`追番养肥看板Pro_v{版本号}.exe`**，随处存放、双击运行。

---

<a id="dev"></a>
## 本地开发与调试

> **环境要求**：Node.js 20+；若需本地运行或打包桌面端，还需安装 [Rust 工具链](https://rustup.rs/) 与 Windows WebView2 Runtime（Windows 10/11 默认已内置）。

```bash
# 1. 安装依赖
npm install

# 2. 启动前端开发服务器（默认监听端口 3000）
npm run dev

# 3. 执行 TypeScript 严格类型检查
npm run lint

# 4. 启动 Tauri 桌面端实时调试
npm run tauri:dev

# 5. 编译绿色单文件 Release EXE（输出至 src-tauri/target/release/anime-tracker-pro.exe）
npm run tauri:build
```

### 技术栈概览
- **桌面容器与系统桥接**：Tauri 2（Rust 原生 Win32 置顶守护、纯标准库 CDP 弹窗拦截卫士、绿色便携存储与 Windows 代理探测）
- **前端界面**：React 19 + TypeScript + Tailwind CSS v4 + Lucide Icons
- **构建工具**：Vite 8（支持常规桌面端打包及单文件前端构建）
