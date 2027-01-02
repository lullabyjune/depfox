# DepFox 开发状态

**Impact HTML 已接入 CLI 和 SDK，尚未发布到 npm。** [使用指南](usage.md#在影响图中追踪一条改动) · [聚焦与详情](36-impact-visualization.md#聚焦与详情)。点击聚焦链路，单独打开节点或引用详情。筛选、展开和证据核对共用一张画布。完整依赖图保留独立报告，[Graph 的交互问题](36-impact-visualization.md#graph-后续讨论)留待单独讨论。

- Windows 本机通过 `pnpm test:plan`、`pnpm check`、`pnpm realworld`。2,250 个基础用例、27 个 M1.5 场景、2 个真实工程、51,448 项固定观察、32,737 项业务观察通过，58 个指定故障均检出。
- 工作区和本地离线安装包均通过 `pnpm test:browser`，包括聚焦与详情分离、同一行多次引用、收起分支清除详情、键盘和模拟触摸。企业样例 270 个组合、20 个画面通过。两份四起点 HTML 逐字节一致。另核对 [2,490 种展开状态](36-impact-visualization.md#复核方法)。安装包通过 `node scripts/verify-package.mjs <安装目录>` 和 `pnpm test:m15`。
- 字段级精度诊断仍未通过，`netAmount` 与 `campaignSaving` 分别多报 3 页和 5 页。深层循环适配全图后需放大阅读。尚未验证实体触屏和千万级容量，本轮未跑原生 POSIX，发版前需复验双平台和归档一致性。

**Quick Start**　GitHub 和 npm [共用根 README](18-engineering-and-release.md#github-和-npm-共用首页)，安装示例统一使用 `@latest`。在干净目录运行 `pnpm install --frozen-lockfile`、`pnpm demo` 和 `pnpm demo:record`，两次生成的 [Fox Market](../samples/showcase/commerce/) 影响报告与依赖图分别逐字节一致。工作区及本地安装包的断网浏览器均验证了从 `/promotion` 追到 `previewPrice` 的导入与调用位置。安装包还验证了指定行、工作区、分支和离线 SDK 查询。验证使用本地归档，未发布新版本或调整 npm 标签。

**M1.5 已合入 `main`，并已发布 [@nightyang/depfox@0.1.0-alpha.4](https://www.npmjs.com/package/@nightyang/depfox/v/0.1.0-alpha.4)。** 代码提交 `395e4b8` 通过本机和[双平台 CI](https://github.com/lullabyjune/depfox/actions/runs/52965275329)验收。验收分支合入时的提交为 `01f7ab4`，其间仅更新项目文档和协作约定。[方案](33-m15-runtime.md) · [验收标准与命令](34-m15-validation.md) · [验收与发布记录](35-m15-acceptance.md)

- 修复后本机 Windows 完成 `pnpm test:plan`、`pnpm check`、`pnpm realworld`、`pnpm test:browser`，以及 `pwsh -NoProfile -File scripts/verify-alpha.ps1 -Destination .depfox/m15-rc3` 和 `node scripts/verify-parity.mjs`。2,252 项原用例、27 项 M1.5 场景通过，51,448 组固定观察、32,737 组业务观察逐项一致，58 个指定故障均检出。
- Windows 短路径问题已复现、修复并通过回归。Windows、Ubuntu 与本机三份 npm 归档 SHA-256 一致。已用固定归档运行 `npm run self-impact`，9 个功能、12 个声明及三组修改均符合独立预期。动态导入和跨范围请求仍显示证据不足。
- 两项金额变更分别多报 3 页和 5 页，字段级排除属于 M3。未重跑[历史压力档](30-enterprise.md)，尚无千万级容量通过证据。
- `npm install --save-dev @nightyang/depfox@alpha` 已在空目录实测，下载摘要与验收归档一致，CLI 和 SDK 通过复验。`latest` 仍指向 alpha.3。旧命令和 v4 产物参见 [M1 记录](32-m1-v4-acceptance.md)，新命令与重建步骤见[使用说明](usage.md)。
