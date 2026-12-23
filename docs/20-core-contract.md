# M1 Core 数据与只读接口

> 实际交付的 [v3 模型](../packages/core/src/model.ts)区分局部草稿和最终快照。单个 default 目标下，一个已链接的值引用对应一条规则，同端点所有规则均保留。成员读取按声明扩大并报告。类型引用不参与值传播。外部句柄使用 snapshotId 和表内 ID。多成员条件和多目标规则留待后续版本。

## v3 格式要点

| 证据 | 保留的区别 |
| --- | --- |
| ModuleRequest.specifierRange 与条目位置 | 修改来源影响整个请求，修改条目仅影响对应绑定 |
| Binding.namespace、ExportEntry.star | 语法上的星号、字符串星号与空名出口分离 |
| ExportEntry.form、ExportLink.capture | 区分声明、别名和捕获。source 说明值来自哪里，最近的捕获出口说明绑定身份 |
| Anchor、Reference.aliasOf | 写入定位到声明，词法别名使用关联直接初始化引用，可沿链回溯 |
| Fact.evidence、Fact.related | 关联读取必须确属该证据的别名链。同一组件的另一处属性使用不能顶替 |
| Changes.schemaVersion、snapshotId、head | 绑定重放格式、内容与版本。旧侧存活声明按声明身份选择 |

跨快照传递符号时使用带 snapshotId 的句柄。裸数字只能校验当前表内合法性。引用、规则、绑定与链接依据由写入和读取边界共同核验。区间、反向转发和别名使用索引在读入时构建，不写入完整传播路径。参见[不可信输入回归](../tests/integration/codec.test.ts)。

[设计索引](README.md) · [TypeScript 契约](experiments/coreContract.ts) · [类型反例](experiments/coreContract.types.test.ts) · [快照样例](experiments/coreContract.example.test.ts)

**本文保留多目标设计草案。** M1 单目标实现见[运行时 schema](../packages/core/src/schema.ts)、[只读接口](../packages/core/src/reader.ts)与[验证记录](28-m1-v3-acceptance.md)。Core 保存构图证据并提供底层访问，Consumer 定义查询语义。

## 1. 从一条真实会遇到的依赖关系开始

假设 `@company/ui` 指向 `packages/ui/index.ts`，其中有 `export * from './impl'`。ERP 的 Web 和 H5 按构建条件分别把 `./impl` 解析到 `web.tsx` 与 `h5.tsx`。两个文件都导出名为 Button 的函数。应用文件的关键片段如下。

```tsx
import { Button as B } from '@company/ui'

function OrderPage() {
  const actions = <><B /><B /></>
  return <Slot component={B}>{actions}</Slot>
}

function AuditPage() { return null }
```

路由插件另外提供订单页的两个挂载。图里粗线是影响传播边，细线是记录之间的关联。编号只在本例的快照内有效。

```mermaid
flowchart LR
  R["R0、R1 · 第 4 行 JSX<br/>R2 · 第 5 行属性传值"] -->|via| I["I0 · Button as B"]
  R -->|owner| O["S2 · OrderPage"]
  I -->|Web| W["L0 · 包出口"]
  I -->|H5| H["L1 · 包出口"]
  W -->|星号转发| WX["L2 · web.tsx"]
  H -->|星号转发| HX["L3 · h5.tsx"]
  WX -->|source| WB["S0 · Web Button"]
  HX -->|source| HB["S1 · H5 Button"]
  WB ==>|E0 · Web| O
  HB ==>|E1 · H5| O
  O --> P["F0 · 订单管理"]
  P --> PW["F1 · Web /erp/order"]
  P --> PH["F2 · H5 /m/erp/order"]
  A["S3 · AuditPage · 同文件"]
```

| 问题 | 应得到的结论 | 依据 |
| --- | --- | --- |
| 下线 Web 的 Button 实现，要检查几处使用？ | 3 处，直接使用者只有 OrderPage | R0、R1、R2 共用 I0。Web 下 I0 通过 L0 绑定到 S0 |
| 直接渲染了几处？ | 2 处，均在第 4 行 | R0、R1 的 `usage` 是 `jsx`，R2 是 `read`。同行不合并 |
| 修改 Web 实现影响哪些页面？ | 样例中只有 Web 的 `/erp/order` | E0 保留 Web 条件。到达 S2 时仍带该条件，排除 H5 挂载。同文件的 S3 也未命中 |
| 删除包入口的 Button 出口，哪些代码需要迁移？ | 两端都经过这个出口，业务源码仍只有 3 处使用 | 以出口身份查转发和绑定，同一使用点按 ReferenceId 去重。不能用单端实现变更替代出口下线 |

M1 先跑单目标与静态 workspace 入口。本例的双端数据用来检查记录能否表达后续场景，不要求 M1 实现多目标构建条件推断。

## 2. 三个接口各自约束什么

| 契约 | 调用方 | 职责 |
| --- | --- | --- |
| `Snapshot` | 链接完成后的引擎、快照编解码器 | 可序列化的元数据和记录表。只保存一次声明、使用点和解析依据 |
| `SnapshotCodec` | 引擎交付与离线加载入口 | `open(snapshot)` 打开内存快照，`stringify` 与 `parse` 负责 JSON 往返。两条读路径返回同一种视图 |
| `GraphReader` | 官方和业务 Consumer | 按键读取记录、区间和一跳邻接。普通调用方无需了解物理表的顺序 |

写入阶段由引擎掌管。语言适配器先交带局部句柄的摘要，插件通过[分阶段 API](10-lifecycle-and-language.md)提交关系。Link 归并身份、连接请求、保存未解析项，检查外键后冻结并交付。只读端没有 `addEdge` 或 `updateFact`。M1 先固定交付边界，保留内部构图器调整存储布局的空间。

```ts
const live = codec.open(snapshot)
const json = codec.stringify(snapshot)

// 在另一个进程中，只提供快照和查询工具
const offline = codec.open(codec.parse(json))
```

构图插件、源码、AST、Git 工作区、Map 索引和传播队列都不进入 JSON。按需重建索引只依赖快照。`Iterable` 让调用方不必为每次邻接查询复制数组。

**大快照边界**　上面的 `stringify` 和 `parse` 仅用于小样例。[快照存储实验](22-snapshot-storage.md)已经复现单字符串长度上限。建议后续为大快照提供按块写入、按需打开的入口，保持相同的 `GraphReader`。具体格式与入口签名仍待确认。

## 3. 判断该保存哪些数据

| 记录 | 构图期写入 | 读端可重建 |
| --- | --- | --- |
| `SnapshotMeta`、`SourceFile` | 快照身份、源码版本、配置与插件来源、范围、目标、仓库相对路径和文件摘要 | 路径到文件、包到文件的索引 |
| `SourceLocation`、`Anchor` | 文件与闭合行区间。声明自带位置，额外归属只用于顶层写入等不能从声明范围恢复的关系 | 行区间索引。第 4 行可以同时命中 S2、R0、R1 |
| `CodeSymbol` | 唯一图节点。用 `origin` 区分源码声明、文件执行、插件创建和外部边界 | 按文件取声明，同名符号保留独立身份 |
| `ModuleRequest`、`RequestTarget` | 模块请求和各条件下的文件解析结果。裸导入无需伪造本地变量 | 由文件查全部请求，包含没有绑定的请求 |
| `ImportBinding`、`ExportEntry` | 本地别名、导入名、导出声明与值或类型空间。默认导出名用 `default` | 由文件、出口名或导入项查语法记录 |
| `ImportResolution`、`ExportLink` | 导入绑定到具体出口的选择，出口到最终声明、下一跳或诊断的关系 | 出口反向转发、使用者及按需展开的转发链 |
| `Reference` | 出现位置、直接使用者、使用方式、本地来源或导入绑定 | 按来源、owner、导入项查使用点。次数由 Consumer 按口径汇总 |
| `Edge`、`Rule` | 两个符号端点、各条规则的适用条件、输入输出路径及对应证据 | 按源和目标分别建立邻接索引。查询前驱、代表路径按需计算 |
| `Fact`、`Diagnostic` | 有来源和版本的业务数据、解析缺口及位置 | 按类型、文件、符号查事实，按诊断 ID 解释缺口 |

### 使用点和绑定分开

[第 13 篇](13-source-contract.md)的 `Reference.source` 描述选定上下文后的结果。本稿的 `Reference` 表示原始使用点。本地直接引用保存 `source`，导入引用保存 `via`，两者互斥。共享绑定的使用点只保存一个导入 ID。解析结果变化时，不复制 JSX 位置，也不会让最后处理的目标覆盖其他目标。

`ImportResolution.status = 'linked'` 仅表示找到出口记录。还要检查 `ExportLink.status`。导出名在两个星号转发中指向不同声明时，保留歧义及诊断，不能任意挑一个来源。同源菱形只保留一个最终声明，`steps` 可以指向多个备选下一跳。链接时按请求名求解，循环只能引用有限的 LinkId 集合。

### 证据跟随命中的规则

`Edge.from` 是提供值或行为的符号，`to` 是消费符号。两端可以同文件。规则的 `evidence` 按引用 ID 关联使用点，同一使用点可以支撑多条规则。一条引用也可以没有传播边，例如只用于类型声明。执行语句和插件推断可以没有直接引用，此时保留语法位置或插件来源。

M1 用空路径 `[]` 表示声明整体。成员精度不足时，显式诊断已扩大范围，不能把未知路径伪装成精确匹配。路径转换和条件传播由 Impact Consumer 执行。详见[金额与日期的反例](13-source-contract.md)。

### 业务语义留在扩展中

Fact 独立存放在 `Snapshot.facts`，不挂在 SourceFile 或 CodeSymbol 内，也不参与图遍历。草案建议每条事实有一个描述对象，`symbolId` 与 `fileId` 二选一。可选的 `location` 表示证据出现的位置。索引按主体建立，查询证据位置走单独的行区间索引。

例如 `orders.tsx` 声明 OrderPage，`routes.tsx` 第 10 行挂载该组件。挂载事实关联 OrderPage，其位置指向 `routes.tsx` 第 10 行。插件还可以根据配置将 `routes.tsx` 标为路由文件，这条文件事实只需要 fileId，无需虚构行号。查询文件自身的事实只命中后者。若要查看文件中出现的挂载，使用位置索引。

`web.page`、`web.mount` 是样例插件给出的 Fact 类型。挂载的 `data.pageId` 指向页面 Fact，`symbolId` 指向所属组件。业务字段的解释由对应版本的生产者和消费者约定。Core 不按 path 合并记录，缺少对应的业务解释器时仍可读取通用事实和源码证据。

## 4. Core 提供哪些读操作

| GraphReader 示例 | 读取的原始结果 | Consumer 决定 |
| --- | --- | --- |
| `getRangeEntries(range)` | 所有区间相交的声明、额外归属、请求、绑定、出口、使用点和事实 | 哪些是本次变更起点，纯删除用哪份旧侧证据 |
| `getReferences(symbolId)` | 在至少一个已知上下文中绑定此来源的原始使用点，每个 ReferenceId 最多一次 | 根据目标、出口和使用方式筛选，解释别名、歧义和位置 |
| `getReferencesByImport(id)` | 经此导入绑定使用的所有位置，含来源未决的使用点 | 是否能归给指定声明，是否要列为人工检查项 |
| `getIncomingLinks(id)`、`getResolutionsByLink(id)` | 直接指向该出口的上一跳与导入绑定 | 下线某个出口时沿反向索引遍历，避免混入其他出口 |
| `getOutgoingEdges(id)`、`getIncomingEdges(id)` | 一跳边及原始规则 | 传播方向、成员匹配、条件交集、防环、路径解释 |
| `getFacts({ symbolId })`、`getFacts({ fileId })` | 以指定符号或文件为主体的原始事实 | 页面归属、挂载去重与业务统计 |

`getReferences` 的反向索引来自本地 source，以及 `via → resolution → link.source` 的已确定关系。未解析和歧义项保留在原始使用点、绑定和诊断中。读端不得每次查询重扫全仓。通用函数 `findReferences` 由 Refs 导出，业务可直接复用，参见[第 11 篇](11-config-and-consumers.md)。

## 5. 交付和校验约定

- 所有内部 ID 都是快照内的带类型数字。类型系统可拦截把 FileId 当作 SymbolId。它无法分辨来自不同快照的两个 SymbolId，因此 CLI、SDK 与 Agent 传递外部句柄时要携带并核对 snapshotId。
- 路径相对仓库根目录，统一使用 `/`。行号从 1 开始，两端包含，不记录列号。单条合法查找未命中返回 `null`，集合查找未命中返回空迭代。版本不兼容、非法 ID、悬空外键和损坏的区间属于输入错误。
- 同一作用域内，省略 targets 表示适用于该范围内所有已纳入目标。显式列表须非空并且属于快照。无法确认条件时保留缺口。声明与记录只保存一次，条件限制附在实际有差异的解析结果、规则或事实上。
- 有效 JSON 不保证契约有效。正式的 `parse` 与 `open` 都需核对版本、ID 唯一性、区间、外键、条件和可序列化数据。源码中缺失的依赖属于可报告的分析缺口，与快照自身损坏分开处理。未识别的业务 Fact 可保留原数据，不能依据快照中的模块名执行代码。
- 快照不会自动包含 Git Diff。离线重放需要另带版本匹配的归一化变更和必要的旧侧证据。缺少证据时，Consumer 明确报告未知范围。

## 6. 当前能验证什么

[类型反例](experiments/coreContract.types.test.ts)约束 ID、只读性、引用来源互斥和 Core 方法边界。[可执行样例](experiments/coreContract.example.test.ts)用手写数据检查 JSON 往返后的别名、转发、引用证据、目标条件与挂载。示例数组按连续编号摆放，正式读端按 ID 建索引。使用 TypeScript 5.9 和支持类型擦除的 Node.js 22.22，在仓库根目录执行以下命令。

```sh
tsc --strict --noEmit --target es2022 --lib es2022 --module nodenext --moduleDetection force --allowImportingTsExtensions --exactOptionalPropertyTypes --noUncheckedIndexedAccess docs/experiments/coreContract.types.test.ts docs/experiments/coreContract.example.test.ts
node --experimental-strip-types docs/experiments/coreContract.example.test.ts
```

当前验证不覆盖真实源码提取、运行时快照校验、索引性能或跨 Target 传播。实现后需用同一组断言分别检查构图结果和隔离进程重开的 JSON，并加入星号歧义、断链、缺失路由插件、旧快照 ID 误用、同文件不相关页面等反例。
