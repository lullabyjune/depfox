# DepFox 开发状态

**当前里程碑为 [M1 内部可用](16-milestones.md)。** 设计和实验已就绪，正式工程尚未初始化。仓库中还没有可安装的 CLI、业务源码分析实现或 `samples/` 回归项目。

## 从这里开始

先按[工程约定](18-engineering-and-release.md)初始化 TypeScript、pnpm workspace、Lint 和测试。建立 `samples/react-orders`，先写清预期，再从真实 CLI 跑通第一条链路。

修改 `Button.tsx` → 两层转发 → 别名 `B` → `InternalButton` → `OrderPage` → `/order`。直接引用应定位到 `InternalButton` 中的 JSX。排除同文件的 `/audit` 和只导入未使用的文件。入口断链应报告证据缺口。

## M1 待验收

按[里程碑验收场景](16-milestones.md)和[回归矩阵](04-validation.md)核对。首条链路通过后继续完成跨包、分支与真实项目验证。

- [ ] 工程可安装、类型检查、Lint、包内单测和根目录集成测试可运行。
- [ ] Babel 提取与 Link 生成可查询的 JSON 快照，覆盖别名、转发、循环、歧义和缺失依赖。目标项目无需安装依赖。
- [ ] CLI 支持符号和行号查询、直接引用、React 页面和代表链路。新进程只拿快照与查询输入即可复现结果及证据。
- [ ] `samples/workspace-ui` 验证只改共享包也能找到范围内各应用的消费者。Git Diff 与等价的手工输入结果一致，删除缺少旧侧证据时有诊断。
- [ ] 在固定版本的真实 React 项目对照人工预期，记录命中、排除、未知范围及构图、写入、重开和查询的耗时与峰值内存。

## 阻塞与待确认

当前可以直接开工。真实项目的基线、变更提交和人工标注尚未选定。开发早期选取可核验的链路，缺少这些证据时保留真实项目验收项。

## 已验证

2026-12-20，Node.js 22.22.3、pnpm 11.25.0。仓库根目录下的 [Core 契约](20-core-contract.md)类型检查、手写快照往返和 [Impact 算法](23-impact-propagation.md) 8 项实验测试通过。正式 CLI 和真实源码分析尚待开发验证。

```sh
pnpm --package=typescript@5.9.3 dlx tsc --strict --noEmit --target es2022 --lib es2022 --module nodenext --moduleDetection force --allowImportingTsExtensions --exactOptionalPropertyTypes --noUncheckedIndexedAccess docs/experiments/coreContract.types.test.ts docs/experiments/coreContract.example.test.ts
node --experimental-strip-types docs/experiments/coreContract.example.test.ts
node --test docs/experiments/impactWorklist.test.mjs
```
