# DepFox 开发状态

**M1 alpha.3 已公开发布到 [npm](https://www.npmjs.com/package/@nightyang/depfox/v/0.1.0-alpha.3)。** 2026-12-27，版本 `@nightyang/depfox@0.1.0-alpha.3`。`alpha` 和 npm 首发时自动设置的 `latest` 均指向此预览版。移除 `latest` 的请求被 registry 拒绝（HTTP 400）。[里程碑](16-milestones.md) · [验收与 v4 迁移](32-m1-v4-acceptance.md)

## 安装与验证

- 需要 Node.js 22.14+。执行 `npm install --save-dev @nightyang/depfox@alpha` 后运行 `npx depfox --help`。SDK 导入使用 `@nightyang/depfox` 及其子路径。旧快照和变更文件需要重建。
- 发布源码为 `f986b42`。从公共 registry 下载的文件与本机验收归档 SHA-256 一致。空目录安装后复验 SDK 及 README 示例，修改 `discount` 只命中 `/cart`。详见[发布记录](32-m1-v4-acceptance.md#npm-发布与双平台复验)。

## 本轮结果

- [双平台 CI](https://github.com/lullabyjune/depfox/actions/runs/52124127184) 在 Windows 和 Ubuntu 分别执行锁定安装、计划、`pnpm check`、真实工程及离线安装验收。R18 的 IT23 已通过，目录和显式 index 指向同一声明，同时保留两处引用。
- `pnpm test:plan` 映射 29 条能力。`pnpm check` 通过 25 条本地能力，另 4 条单列。54 项包内、127 项集成、193 项行为、1,876 格 ESM、51,448 组固定 Corpus 观察通过。金额扩大提示已纳入工作区和安装版必检项。
- [订单与售后](31-operations.md)覆盖 1,024 个流程、2,048 个内部起点。组合项目有 1,074 份源码、19,581 个 Symbol、78,037 条归并 Edge。原件和 18 个变体各核对 1,723 组观察。退款与取件合改命中 12 页、17 条解释。本轮总验收中，37 项基础故障及 17 项售后变异的指定检查均检出。
- `pwsh -NoProfile -File scripts/verify-alpha.ps1 -Destination .depfox/nightyang-alpha3` 验证了 44 个分发文件、23 份依赖许可、离线安装和严格 TypeScript SDK 示例。工作区与安装版的跨模块用例、固定 Corpus、32,737 组业务观察及变更归因逐项一致。
- `pnpm realworld` 两项通过。注册页改动只命中 `/register`，保留三条缺失导入及 `incomplete`。此前内部验收的 `node --import tsx tests/performance/consumers.ts` 四组结果等价。Core 草案和传播原型也在内部候选阶段通过验证。

## 未完成和待补证

- `pnpm test:enterprise:diagnostics` 通过。`pnpm test:enterprise:precision` 退出 1。总额和优惠变更都已正确提示 `/custom`，仍分别多报 3 页和 5 页。字段级排除属于 M3，[逐页差异](32-m1-v4-acceptance.md#哪些结果仍需人工核对)保留为回归依据。
- [P4、P5](31-operations.md#长期演进议题)仍为长期议题。[历史压力实验](30-enterprise.md)完成 389,216 个 Symbol 和 1,692,929 条归并 Edge，合计 2,171,233 项和 10,723,681 项两档在 `identity` 序列化时失败。本轮未重跑压力档。真实工程预期已按源码复核，尚无上游业务方独立确认。
