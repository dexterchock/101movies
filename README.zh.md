[English](README.md) | 简体中文

# 101Movies

极简风格的电影、剧集与动漫浏览及 HLS 播放器，使用原生 TypeScript 和 CSS 编写，无任何 UI 框架。

![101Movies Preview](docs/preview.png)

## 播放器功能

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/ui-player-controls.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/ui-player-controls-light.svg" />
  <img alt="101Movies 播放器控制栏" src="docs/ui-player-controls.svg" />
</picture>

* **进度条预览**：桌面端悬停或拖动进度条直接预览画面缩略帧
* **5.1 / 7.1 环绕声**：桌面端多声道环绕声上混，全屏直接生效
* **AI 画质增强**：桌面端实时 2× 超分、去色带，HDR 显示器自动开启 HDR
* **轻量弹幕**：桌面端中文界面在画面上方显示弹幕，不挡字幕

## 多季、多源与跨设备同步

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/ui-episodes.svg" width="100%" alt="多季整合与多源切换界面" />
      <p><strong>单页多季整合与多源切换</strong></p>
      <ul>
        <li>多季剧集与番剧整合在同一页面</li>
        <li>支持下一集、自动连播与精确续播</li>
        <li>支持自动容灾、重试与手动搜索切换匹配</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <img src="docs/ui-sync.svg" width="100%" alt="免账号 4 位码跨设备同步界面" />
      <p><strong>免账号跨设备同步</strong></p>
      <ul>
        <li>使用 4 位临时配对码连接手机、电脑与电视</li>
        <li>同步观看历史（含精确进度）与收藏列表</li>
        <li>首次配对自动合并双方记录</li>
      </ul>
    </td>
  </tr>
</table>

## 一起看

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/ui-watch-party-room.svg" width="100%" alt="一起看底部按钮与房间弹窗" />
      <p><strong>房间与同步</strong></p>
      <ul>
        <li>电脑端底部栏「热门」旁即可开启</li>
        <li>通过 6 位房间号或邀请链接一起观看</li>
        <li>实时同步播放、暂停、进度与选集切换</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <img src="docs/ui-watch-party-player.svg" width="100%" alt="一起看播放器实时互动表情" />
      <p><strong>表情互动与房主交接</strong></p>
      <ul>
        <li>在播放器控制栏发送实时漂浮表情</li>
        <li>房主离开时自动平滑移交房主</li>
        <li>无需账号，无需屏幕共享</li>
      </ul>
    </td>
  </tr>
</table>

## Android TV 电视端

<p>
  <img src="docs/ui-android-tv.png" width="100%" alt="101Movies Android TV 电视端界面" />
</p>

* **超轻量体积**：约 34 KB，适配 Android TV、Google TV 与各类电视盒子
* **遥控器友好**：专为大屏优化，完整支持电视遥控器操作
* **免重装更新**：网页更新自动生效
* **下载安装**：在 [Releases](https://github.com/dexterchock/101movies/releases/latest) 下载 [101movies-tv.apk](https://github.com/dexterchock/101movies/releases/latest/download/101movies-tv.apk) 或从 [android-tv/](android-tv/) 自行编译

## 核心亮点

* **广告过滤**：自动跳过视频流插播广告
* **纯净无打扰**：无广告弹窗、无需账号、零追踪
* **极简界面**：集成 TMDB 趋势、榜单、搜索与中英双语切换
* **全平台适配**：适配手机、平板、电脑、Android TV（[APK](https://github.com/dexterchock/101movies/releases/latest)）及老旧智能电视

## 本地运行

需要 Node.js 22+ 和免费的 [TMDB API 密钥](https://www.themoviedb.org/settings/api)。

```bash
npm install
```

创建 `.env`：

```env
TMDB_API_KEY=your_tmdb_api_key
VOD_SITES_JSON='[{"id":"example","name":"Server 1","api":"https://example.com/api.php/provide/vod","enabled":true,"tier":3}]'

# 可选配置
# VOD_PROXY_SECRET=your_random_secret
# DANMU_API_URL=https://your-danmu.example.com/token
```

```bash
npm run dev
```

## 免责声明

本仓库仅包含前端界面、元数据工具及播放器辅助代码，不托管也不内置任何视频文件或第三方播放源。

## 联系

如有问题、建议或其他事宜，可发邮件至 [email@101movies.cc](mailto:email@101movies.cc)。

## 开源协议

[AGPL-3.0](LICENSE)
