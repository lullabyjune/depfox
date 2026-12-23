# DepFox 开发状态

**M1 内部试用候选 alpha.2 已完成 Windows 本机复验。** [逐项记录、迁移与限制](28-m1-v3-acceptance.md) · [里程碑](16-milestones.md) · [行为清单](04-validation.md) · 2026-12-23。尚未对外发布。

- [Fox Market](../samples/showcase/commerce/) 已接入首页。`pnpm demo` 一次构图、六次隔离查询，`pnpm demo:render` 重建演示图。脚本和文档未改变 CLI 或快照协议。
- 本轮 Windows `pnpm check` 通过，含类型、Lint、格式、构建、49 项包内、125 项集成、192 项行为和 1,876 格 ESM 矩阵。新增两项覆盖离线查询、首页图一致性和缺失入口，另用已验收的 alpha.2 归档离线安装并指定 `DEPFOX_CLI` 复跑 `node --import tsx --test tests/integration/showcase.test.ts` 通过。

以下为 [alpha.2 原验收记录](28-m1-v3-acceptance.md)，当时集成清单为 123 项。本轮未重跑完整发布验证。

- `pnpm install --frozen-lockfile` 通过，三类变异均被 `pnpm test:mutations` 检出。
- `pnpm realworld` 两项通过。注册修改仅命中 /register，保留原项目三条缺失导入及 incomplete 状态。预期来自源码走读，未经上游业务方确认。
- `pwsh -NoProfile -File scripts/verify-alpha.ps1` 离线安装、严格编译并执行 SDK，复跑集成、行为、矩阵与固定项目，零跳过。两版矩阵逐格一致。快照和变更文件均升级至 v3，旧产物须重建。
- `node --import tsx tests/performance/consumers.ts` 四组结果等价。32 个来源、16 个挂载时，联合查询展开 161 个状态，保留 512 条路径。

## 待补证

R18 原生 POSIX 未验证。本机缺少原生运行环境，按维护者决定单列。在 Linux 或 macOS 补跑 `pnpm install --frozen-lockfile && pnpm check`，核对目录和显式 index 指向同一声明的两处独立引用。里程碑验收与发布由维护者决定。
