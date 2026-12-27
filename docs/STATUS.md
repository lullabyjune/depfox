# DepFox 开发状态

**M1 alpha.3 正在复验公开候选包 `@nightyang/depfox`。** GitHub 源码已公开，npm 尚未发布。[里程碑](16-milestones.md) · [验收与 v4 迁移](32-m1-v4-acceptance.md)

## 待发布归档

- 原无作用域候选 `e0867a7` 已通过 [Windows 和 Ubuntu 验收](https://github.com/lullabyjune/depfox/actions/runs/52092282113)。npm 拒绝注册与现有包名过近的 `depfox`。旧归档只保留作内部对照。
- 新包使用 `@nightyang/depfox`，命令仍为 `depfox`。按[发布步骤](18-engineering-and-release.md)复验打包、双平台 CI 及隔离安装，通过后用 `alpha` 标签发布并核对实际下载。

## 本轮结果

- [双平台 CI](https://github.com/lullabyjune/depfox/actions/runs/52092282113) 在 Windows 和 Ubuntu 分别执行锁定安装、计划、`pnpm check`、真实工程及离线安装验收。R18 的 IT23 已通过，目录和显式 index 指向同一声明，同时保留两处引用。
- `pnpm test:plan` 映射 29 条能力。`pnpm check` 通过 25 条本地能力，另 4 条单列。54 项包内、127 项集成、193 项行为、1,876 格 ESM、51,448 组固定 Corpus 观察通过。金额扩大提示已纳入工作区和安装版必检项。
- [订单与售后](31-operations.md)覆盖 1,024 个流程、2,048 个内部起点。组合项目有 1,074 份源码、19,581 个 Symbol、78,037 条归并 Edge。原件和 18 个变体各核对 1,723 组观察。退款与取件合改命中 12 页、17 条解释。`pnpm test:mutations` 对照总验收，37 项基础故障及 17 项售后变异的指定检查均检出。
- `pwsh -NoProfile -File scripts/verify-alpha.ps1 -Destination .depfox/npm-alpha3` 打包、空目录离线安装、README 示例及严格 TypeScript SDK 验证通过。39 个程序和类型文件与[内部候选](experiments/v4-results.win32.json)逐字节相同。新增 23 个依赖的许可声明、项目许可证、README 及变更日志。安装版与工作区逐项记录及变更归因一致。
- `pnpm realworld` 两项通过。注册页改动只命中 `/register`，保留三条缺失导入及 `incomplete`。`node --import tsx tests/performance/consumers.ts` 四组结果等价。Core 草案和传播原型另行复验通过。

## 未完成和待补证

- `pnpm test:enterprise:diagnostics` 通过。`pnpm test:enterprise:precision` 退出 1。总额和优惠变更都已正确提示 `/custom`，仍分别多报 3 页和 5 页。字段级排除属于 M3，[逐页差异](32-m1-v4-acceptance.md#哪些结果仍需人工核对)保留为回归依据。
- [P4、P5](31-operations.md#长期演进议题)仍为长期议题。[历史压力实验](30-enterprise.md)完成 389,216 个 Symbol 和 1,692,929 条归并 Edge，合计 2,171,233 项和 10,723,681 项两档在 `identity` 序列化时失败。本轮未重跑压力档。真实工程预期已按源码复核，尚无上游业务方独立确认。
