# M1 v4 验收与 alpha.3 迁移

[开发状态](STATUS.md) · [本期目标](16-milestones.md) · [能力与故障清单](29-corpus.md) · [订单](30-enterprise.md) · [售后与账期](31-operations.md) · [上一版](28-m1-v3-acceptance.md)

**改动金额计算后，开发者可以在离线结果中核对哪些页面需要人工确认。** 例如订单页先调用 Hook，下一行按租户配置选字段。调用仍是传播路径的证据，实际按键取值的位置会给出扩大范围提示。M1 继续按声明保留候选页面，字段级排除仍有误报。

## 从旧版本升级

`@nightyang/depfox@0.1.0-alpha.3` 使用 v4 快照和 v4 变更文件。旧快照没有记录调用后的动态读取，无法判断一个调用是否经过这种读取。仅改版本号会把未知情况伪装成确定结果。读取旧格式会明确要求重建。

1. 使用 Node.js 22.14+。在项目中执行 `npm install --save-dev @nightyang/depfox@alpha`，SDK 使用 ESM。下文通过 `npx depfox` 调用本地安装的命令。
2. 用同一版本在干净的业务仓库根目录构图并重新生成分支变更。保留原分析范围和基线。下面假设当前目录在业务仓库外，输出文件尚不存在，业务仓库位于 `../app`。
3. 将快照和变更文件一起交给离线查询方。核对 `snapshotId` 和版本对应的提交。仅查询符号或页面时无需变更文件。切勿跨快照复用数字 ID。

```sh
npx depfox build --root ../app --out graph-v4.json
npx depfox diff --root ../app --base main --snapshot graph-v4.json --out changes-v4.json
npx depfox impact --snapshot graph-v4.json --changes changes-v4.json
```

公开预览包使用 `@nightyang/depfox`。CLI 命令仍为 `depfox`。内部试用者请把 Node 导入路径改为 `@nightyang/depfox`、`@nightyang/depfox/build` 和 `@nightyang/depfox/consumers/{refs,impact,components}`。升级后重新编译自定义 TypeScript 代码。构图扩展若自行提供调用记录，已知的动态键写入 `dynamicReads`。未发生此类读取时省略该字段。自定义 Consumer 如需展示扩大位置，优先使用各起点的 `diagnostics`，不要把调用行当成后续访问行。alpha 阶段允许调整扩展接口，变更时提供迁移说明。

## 从代码到离线答案

查看[订单源码](../samples/react-enterprise/system/apps/customer/orders.tsx#L43)。`useDetail` 是本地导入名，表示 [useOrderDetail](../samples/react-enterprise/system/packages/order/detail.ts)。第 43 行取回 `price`，第 44 行执行 `price[field]`。若为了提示把第 43 行改成普通成员读取，Refs 就丢失了一次真实调用。若仅保留调用，离线查询又无法解释为什么要检查 `/custom`。

| 阶段 | 本次处理与可观察的约束 |
| --- | --- |
| [语言适配器](../packages/language-javascript/src/members.ts) | 在单文件分析时按词法绑定回溯局部初始化，保留调用上的 `usage: 'call'` 和 `dynamicReads: [{line: 44, end: 44}]`。同一读取经不同分支回到同一调用时只记一次。同一行两个键要记两次。类型擦除、静态字面量键和无关默认值不产生该提示。 |
| [Core](../packages/core/src/validate.ts) 与 [Engine](../packages/engine/src/link.ts) | 构图阶段链接引用，仍按端点归并边。各条规则保留自己的引用与精度。快照检查读取列表非空、调用身份、文件行界和对应规则的精度。插件得到嵌套只读副本，不能通过位置数组改写证据。 |
| [遍历](../packages/query/src/walk.ts) 与 [Impact](../packages/consumers/impact/src/propagate.ts) | 一次查询按引用复用诊断，按实际可达的起点解释。声明名和导出名共同选中同一证据时汇总只计一次，重复输入仍各有答案。不能按文件和行号去重，否则同行的真实读取会丢失。 |
| [Refs](../packages/consumers/refs/src/index.ts) 与 [Components](../packages/consumers/components/src/index.ts) | 前者返回调用等直接使用，后者按直接 JSX 和挂载解释。快照内的解析错误保留文件和诊断。显式查询范围外文件时返回范围外状态。 |

引擎仍独立调度 `setup → plan → access → analyze → resolve → link → graphReady → dispose`。语言绑定和 ESM 名称解析归适配器，路由事实归 React 插件，Git 提供变更。离线 Consumer 只读快照。通过[生命周期测试](../packages/engine/src/lifecycle.test.ts)、[离线访问与能力清单](29-corpus.md)和[安装版示例](../samples/installed-sdk/)分别验证任务隔离、回调顺序、失败释放、按需加载和只读访问。

**其他边界修正。** 构图保留嵌套排除目录，区分 `app/dist` 与不存在的依赖。CLI 拒绝把页面、单项选择器和变更文件混用。Git 仅把精确匹配的本地默认分支作为候选，只有 `main/topic` 时要求显式指定基线。即使仓库配置了合并相邻差异块，修改税费和手续费也不会把中间未改的审计页当作起点，见[真实 Git 反例](../tests/integration/git.test.ts)。

## 哪些结果仍需人工核对

| 修改 | 确认需要回归 | 按运行时键决定 | M1 多出的候选 |
| --- | --- | --- | --- |
| `netAmount` | `/orders`、`/preview`、`/summary` | `/custom` | `/currency`、`/discount`、`/fixed` |
| `campaignSaving` | `/discount` | `/custom` | `/currency`、`/fixed`、`/orders`、`/preview`、`/summary` |

两次修改的确定页面均无遗漏。各起点和汇总均返回 `incomplete` 及 `member-widened`。`pnpm test:enterprise:diagnostics` 验证 M1 的扩大提示。`pnpm test:enterprise:precision` 额外要求消除表中误报，实测退出 1。两个判据独立保留。当前支持静态可回溯的调用、局部别名、多层解构、默认值、可选调用、`await` 及条件分支，未实现任意重赋值、间接动态调用和完整运行时字段流分析。

## Windows 内部候选验收

2026-12-27，RD Owner 在基于 `3aa456b` 的工作区复核。Windows x64、Node 22.22.3、pnpm 11.25.0，沿用工作区既有依赖。候选归档 `.depfox/verified-alpha3/depfox-0.1.0-alpha.3.tgz` 共 1,345,868 字节，SHA-256 为 `EF7EE4818CC0F3370B73B5EBE247EDA507AD26A8155DFA640563E0E9950B40AC`。离线安装后逐字节比对 39 个分发文件。该内部归档未发布。

| 证据 | 复核结果 |
| --- | --- |
| 计划与执行 | 29 条能力中 25 条本地验证通过，真实项目、平台、安装包、性能分开留证。54 项包内、127 项集成、193 项行为、1,876 格 ESM 均通过。检查逐项 ID、断言名和执行次数下限。ESM 另核对 1,580 格原生探针和 296 格静态预期。 |
| 固定 Corpus | 51,448 组观察通过。工作区与安装包的逐组结果、源码审计及 112 个排除项一致。安装版执行真实分发入口，集成中直接引用仓库源码的检查仍属内部对照。 |
| 来源与定位 | UT51、UT53、UT54 校验调用身份、嵌套解构、可选调用、等待结果、分支来源与擦除位置。IT45 走离线查询。B02 把声明和出口混合、重复、换序，确保两次同行读取不会被重复计数或合并。UT52 校验损坏证据，UT50 和 IT46 分别验证解析失败与 Git 边界。 |
| 订单与售后 | 基础订单覆盖 1,024 个流程、2,048 个内部起点、两次 Git 修改及 16 项提示判据对照。组合项目 1,074 份源码、19,581 个 Symbol、78,037 条归并 Edge。两版的原始快照及原件加 18 个变体的 32,737 组观察一致。每版每个变体均覆盖 625 个有序双起点。 |
| 变形及归因 | 仅更换同一环内的账期绑定时，只有 `periods` 观察变化。账期纠正则有 64 个流程变化，另加绑定本身。退款和取件分别命中 9、8 页，重叠 5 页。合改得到 12 页和 17 条解释。工作区和安装版都检查了三次 Git 变更的快照身份、提交和选择器。 |
| 故障重放 | [基础故障](29-corpus.md#故障重放结果)共 37 项，含 34 个实现、1 个配置、2 个样本故障。新增丢失读取、错报调用行和跨选择器重复提示三个反例。[售后 17 项](31-operations.md)分别验证正确对照、指定检查 ID、断言和失败差异。总验收与独立重放一致。另有等规模错接对照，在页面和规模不变时仍检出错误扣减。 |
| 真实工程 | [RealWorld 固定副本](../samples/real-world/expected.json)两项通过。`Register` 仅命中 `/register`，保留 3 处未解析导入及 `incomplete`。动态 URL 未被错归到首页。两版快照一致。预期由 RD Owner 对照源码复核，尚无上游业务方独立确认。 |
| 性能与原型 | 四组联合与分开查询的路径证明一致。32 个起点、16 个挂载时两者各保留 512 条路径，联合展开 161 个状态，分开累计 4,160 个。另行通过 Core 草案的类型与运行检查以及传播原型 8 项测试。单次耗时仅供核查，不能作为容量承诺。 |

### 复现

准备[固定 RealWorld 版本](24-m1-validation.md#复现)和工作区依赖。清除 `DEPFOX_CLI`、`DEPFOX_MATRIX_CASE` 的外部覆盖。日常回归读取既有样本。每次先确认本轮退出码和开始时间，防止把上次成功记录混入。

```powershell
pnpm test:plan
pnpm check
pnpm realworld
pnpm test:mutations
pwsh -NoProfile -File scripts/verify-alpha.ps1 -Destination .depfox/verified-alpha3
node --import tsx tests/performance/consumers.ts
pnpm exec tsc --strict --noEmit --target es2022 --lib es2022 --module nodenext --moduleDetection force --allowImportingTsExtensions --exactOptionalPropertyTypes --noUncheckedIndexedAccess docs/experiments/coreContract.types.test.ts docs/experiments/coreContract.example.test.ts
node --experimental-strip-types docs/experiments/coreContract.example.test.ts
node --test docs/experiments/impactWorklist.test.mjs
```

在 `.depfox/verification/{workspace,installed}` 核对本次报告。严格字段检查 `pnpm test:enterprise:precision` 也写入工作区 `enterprise.json`，请先保留前一份记录。仓库内的[本次验收摘要](experiments/v4-results.win32.json)只作执行证据，测试不以该文件生成预期。

## npm 发布与双平台复验

提交 `f986b42` 的 [Windows 和 Ubuntu 两项任务](https://github.com/lullabyjune/depfox/actions/runs/52124127184)均通过，覆盖工作区和离线安装包。[R18 的 IT23](../tests/integration/language.test.ts#L161) 在两个系统都验证了 `./lib` 和 `./lib/index` 指向同一声明，同行的 A 和 B 各保留独立引用。原生 POSIX 已补证。

npm 拒绝注册与现有包名过近的 `depfox`。改用个人作用域后，按[发布步骤](18-engineering-and-release.md)重新验收。`pwsh -NoProfile -File scripts/verify-alpha.ps1 -Destination .depfox/nightyang-alpha3` 生成 `nightyang-depfox-0.1.0-alpha.3.tgz`，共 44 个文件、1,338,463 字节。本机、Windows CI 与 Ubuntu CI 的归档摘要一致。SHA-256 为 `0D1857921295ED8B64FDD1D0C09827C2BDFFBED13F58864344163D0290FFE250`。

2026-12-27，将验收过的归档发布为 [`@nightyang/depfox@0.1.0-alpha.3`](https://www.npmjs.com/package/@nightyang/depfox/v/0.1.0-alpha.3)。`alpha` 和 npm 首发时自动设置的 `latest` 均指向此预览版。移除 `latest` 的请求被 registry 拒绝（HTTP 400）。从 npm 重新下载，核对 SHA-256 和 registry 的 SHA-512 完整性值。使用空目录和独立缓存执行 `npm install --save-dev @nightyang/depfox@alpha`，核对锁文件中的版本和完整性，再验证分发文件、严格 TypeScript SDK 和 README 示例。`discount` 的影响只命中 `/cart`，排除同文件的 `/audit`。

大图压力档和外部业务方盲测按 [P4、P5](31-operations.md#长期演进议题)另列，此次没有重测千万级输入。
