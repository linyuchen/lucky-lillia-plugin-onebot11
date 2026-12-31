# Changelog

## 1.4.0 - 2026-12-31

- 音乐卡片改为优先走内置自签，失败时自动回退外置签名地址
- 接入离线消息上报，正向 WS、反向 WS 与 SSE 首次建连前自动缓冲并在连接后补发（#715）
- 新增群转让通知事件 `group_transfer`（#803）与群语音/视频通话通知事件 `group_call`（#808），并加入事件过滤器选项
- `set_group_add_request` 新增 `block` 参数，拒绝加群时可同时拉黑（#643）
- 连接配置中的心跳间隔界面改为按秒显示

## [1.3.2] - 2026-12-23

- 更新包作者信息并补充 `CHANGELOG.md`

## [1.3.1] - 2026-12-21

- feat: add custom SVG plugin icon
- fix: avoid regex stack overflow on large base64 logs and support cordis rc.15 (v1.3.1)

## [1.3.0] - 2026-12-14

- feat: emit WS/SSE connection status events and redact base64 in logs (v1.3.0)

## [1.2.0] - 2026-12-06

- feat(onebot): add extension APIs and harden transport lifecycle

## [1.1.1] - 2026-12-05

- build: externalize all NTQQ public API subpaths
- release: 1.1.1

## [1.1.0] - 2026-12-01

- feat(onebot): own protocol actions and release 1.1.0 for NTQQ 1.1.2

## [1.0.4] - 2026-11-28

- feat: declare launch flags and environment variables for the connections
- refactor: declare launch settings in llbot.launch

## [1.0.3] - 2026-11-21

- release: 1.0.3

## [1.0.2] - 2026-11-21

- release: 1.0.2 under the @luckylillia-dev scope

## [1.0.1] - 2026-11-17

Release v1.0.1
