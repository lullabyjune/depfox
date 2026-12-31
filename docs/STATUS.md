# DepFox 开发状态

**M1.5 已发布 [@nightyang/depfox@0.1.0-alpha.4](https://www.npmjs.com/package/@nightyang/depfox/v/0.1.0-alpha.4)。** 2026-12-31，独立分支 `review/m15-cli-vnext` 的代码提交 `395e4b8` 通过本机和[双平台 CI](https://github.com/lullabyjune/depfox/actions/runs/52965275329)验收，尚未合并 main。[方案](33-m15-runtime.md) · [验收标准与命令](34-m15-validation.md) · [验收与发布记录](35-m15-acceptance.md)

- 修复后本机 Windows 完成 `pnpm test:plan`、`pnpm check`、`pnpm realworld`、`pnpm test:browser`，以及 `pwsh -NoProfile -File scripts/verify-alpha.ps1 -Destination .depfox/m15-rc3` 和 `node scripts/verify-parity.mjs`。2,252 项原用例、27 项 M1.5 场景通过，51,448 组固定观察、32,737 组业务观察逐项一致，58 个指定故障均检出。
- Windows 短路径问题已复现、修复并通过回归。Windows、Ubuntu 与本机三份 npm 归档 SHA-256 一致。已用固定归档运行 `npm run self-impact`，9 个功能、12 个声明及三组修改均符合独立预期。动态导入和跨范围请求仍显示证据不足。
- 两项金额变更分别多报 3 页和 5 页，字段级排除属于 M3。未重跑[历史压力档](30-enterprise.md)，尚无千万级容量通过证据。
- `npm install --save-dev @nightyang/depfox@alpha` 已在空目录实测，下载摘要与验收归档一致，CLI 和 SDK 通过复验。`latest` 仍指向 alpha.3。旧命令和 v4 产物参见 [M1 记录](32-m1-v4-acceptance.md)，新命令与重建步骤见[使用说明](usage.md)。
