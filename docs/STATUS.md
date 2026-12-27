# DepFox 开发状态

**M1 内部试用候选 alpha.3 已通过 Windows 本机验收。R18 原生 POSIX 仍未验证。** 2026-12-27，尚未对外发布。[里程碑](16-milestones.md) · [验收与 v4 迁移](32-m1-v4-acceptance.md) · [执行摘要](experiments/v4-results.win32.json) · [覆盖计划](29-corpus.md)

## 本轮结果

- 基于 `3aa456b` 的工作区，Windows x64、Node 22.22.3、pnpm 11.25.0，沿用现有依赖。快照和变更文件升至 v4，旧版均须重建。保留调用证据，并按实际动态读取位置和相关起点报告扩大提示。
- `pnpm test:plan` 映射 29 条能力。`pnpm check` 通过 25 条本地能力，另 4 条单列。54 项包内、127 项集成、193 项行为、1,876 格 ESM、51,448 组固定 Corpus 观察通过。金额扩大提示已纳入工作区和安装版必检项。
- [订单与售后](31-operations.md)覆盖 1,024 个流程、2,048 个内部起点。组合项目有 1,074 份源码、19,581 个 Symbol、78,037 条归并 Edge。原件和 18 个变体各核对 1,723 组观察。退款与取件合改命中 12 页、17 条解释。`pnpm test:mutations` 对照总验收，37 项基础故障及 17 项售后变异的指定检查均检出。
- `pwsh -NoProfile -File scripts/verify-alpha.ps1 -Destination .depfox/verified-alpha3` 打包、空目录离线安装、严格编译并运行 SDK 通过。核对 39 个分发文件，安装版与工作区的逐项记录、业务快照与变更归因一致。
- `pnpm realworld` 两项通过。注册页改动只命中 `/register`，保留三条缺失导入及 `incomplete`。`node --import tsx tests/performance/consumers.ts` 四组结果等价。Core 草案和传播原型另行复验通过。

## 未完成和待补证

- R18 按维护者决定单列。本机没有可用的 Linux 运行时。需在原生 Linux 或 macOS 执行 `pnpm install --frozen-lockfile && pnpm check`，确认目录与显式 index 指向同一声明，并保留两处独立引用。
- `pnpm test:enterprise:diagnostics` 通过。`pnpm test:enterprise:precision` 退出 1。总额和优惠变更都已正确提示 `/custom`，仍分别多报 3 页和 5 页。字段级排除属于 M3，[逐页差异](32-m1-v4-acceptance.md#哪些结果仍需人工核对)保留为回归依据。
- [P4、P5](31-operations.md#长期演进议题)仍为长期议题。[历史压力实验](30-enterprise.md)完成 389,216 个 Symbol 和 1,692,929 条归并 Edge，合计 2,171,233 项和 10,723,681 项两档在 `identity` 序列化时失败。本轮未重跑压力档。真实工程预期已按源码复核，尚无上游业务方独立确认。
