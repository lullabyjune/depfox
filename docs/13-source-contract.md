# 第一份数据契约草案：声明、导出、使用点与传播规则

[返回设计索引](README.md) · 讨论稿 02 · 先看[快照关系图与部署示例](14-offline-snapshot.md)，再看本篇的成员级案例。以下是逻辑记录及候选字段，不固定序列化格式、公开 API 或实现包。样例聚焦 JS/TS 值依赖。更多语法见[语法矩阵](04-validation.md)。

## 1. 用三类查询检验同一份数据

订单系统准备调整金额精度，同时要下线旧导出名。订单页和审计页放在同一文件中。报表通过另一层 barrel 使用旧名称。组件返回文本以便独立验证，示例只保留与查询相关的代码。省略路由注册，假设页面已由插件绑定。

```js
// packages/money/format.js
const digits = 2
export const format = {
  amount: value => value.toFixed(digits),
  date: iso => iso.slice(0, 10),
}
```

```js
// packages/money/index.js
export { format, format as legacyFormat } from './format.js'
```

```js
// packages/report/index.js
export { legacyFormat as reportFormat } from '@corp/money'
```

```js
// apps/erp/columns.js
import { format as f } from '@corp/money'
export const columns = {
  total: f.amount,
  created: f.date,
}
```

```js
// apps/erp/pages.js
import { columns } from './columns.js'
import { reportFormat as old } from '@corp/report'

export function OrderPage({ row }) {
  return [columns.total(row.paid), columns.total(row.due)].join(' / ')
}

export function AuditPage({ row }) {
  return columns.created(row.createdAt)
}

export function ReportPage({ row }) {
  return old.amount(row.paid)
}
```

约定两个 workspace 包的入口均是包内 index.js。预期结果如下。

| 输入 | 命中 | 应排除或区分 |
| --- | --- | --- |
| 修改 digits 或 format.amount 的实现 | OrderPage、ReportPage | AuditPage 仅读日期 |
| 修改 format.date | AuditPage | OrderPage 和 ReportPage |
| 查询 format.amount 的直接使用 | columns.js 的 f.amount 和 pages.js 的 old.amount | 两处 columns.total 是下游调用，不是对 format 的直接引用 |
| 查询 columns.total 的使用点 | 同行两处，拥有不同的 ReferenceId | 不因同一 owner、同一行或同一条边而合并 |
| 模拟移除 @corp/money 的 legacyFormat 这个导出名 | report/index.js 的转发和 ReportPage 的消费链 | 普通 format 入口及 OrderPage 不受该出口下线直接影响 |
| 改整个 format 对象 | 三个页面都是候选 | 不以单一成员的粒度推断整对象变更 |

最后两类变更所指的身份不同。下线评估从删除前的现有出口定位引用。真正删除后的旧消费者不能仅靠 Head 图恢复。实际 ESM 链接失败可能导致应用整体无法启动，须把构建或加载风险与 API 迁移位置分开报告。

## 2. 先固定身份，不固定对象布局

| 对象 | 身份或索引 | 保留的信息 | 少了会怎样 |
| --- | --- | --- | --- |
| SourceFile | 快照内 FileId | 规范源码路径、源码版本或内容摘要，所属包可由工作区索引提供 | 不能区分路径别名、同名文件及版本 |
| SourceLocation | FileId + startLine + endLine | 1 起始，首尾行均含，不存列号和字符偏移。不同记录可共用位置 | 无源码时缺少行定位 |
| CodeSymbol | 快照内 SymbolId | 所属文件、声明名称（可空）、定义范围、声明类别 | 导出改名或作用域同名会串联，无法定位变更主体 |
| Import | 文件内请求与绑定项 ID | 原始请求、请求形式、来源名、本地名、语法位置、值或类型 | 只知道最终定义，回答不了业务从哪个入口如何引入 |
| Export | 文件内出口声明 ID | 导出名、所指向的本地声明或转发请求、语法位置、值或类型 | 无法区分修改实现与下线某个出口 |
| Reference | 快照内 ReferenceId | 被引用的符号、直接使用者、使用位置、成员访问、使用方式、可选的导入绑定来源 | 引用查询退化成数边，或者丢掉未通向导出的使用点 |
| Edge | 快照内 EdgeId | from 和 to 均为 SymbolId，命中条件、目标路径和证据按规则关联 | 无法精确传播到成员，解释可能引入无关位置 |

### 这里的 ID 有效期

- 提取期使用文件内句柄。并行任务不需要向全局申请永久数字 ID。链接后可以按稳定次序分配快照内整数 ID。外部查询若携带 ID，要带上对应的快照身份。
- 文件名、符号名和行号不能作为跨版本永久 ID。跨版本重新定位时采用文件、导出名、成员路径等语义选择器，必要时结合旧侧信息。候选不唯一要返回歧义。
- SourceFile 代表一个源码文件。统一图节点只有 CodeSymbol 一种记录，SymbolId 是它的主键。虚拟节点和外部来源可使用引擎分配的来源身份，无需伪造文件位置。
- 行号以快照对应的源码版本为准。同行多个位置可以共享 SourceLocation，由 ReferenceId 区分出现次数。只有行号时返回全部候选，无法单凭行号选中其中某次使用。
- 字段表示需要回答的信息，不意味着每条记录都持有完整嵌套对象。ID 可用表下标，名称和路径可共享，行号和所属包可推导。Graph 不持有 AST、Binding、闭包和完整传播路径。

## 3. 生产者交给 Link 什么

以 columns.js 为例，单文件阶段可以提取以下数据。编号仅供说明。

```text
本地声明     s0  columns
导出         columns → s0
导入绑定     i0  @corp/money 请求 format，本地名 f
使用位置     r0  i0.amount  位于 f.amount
             r1  i0.date    位于 f.date
待连接规则   i0.amount → s0.total     转发    证据 r0
             i0.date   → s0.created   转发    证据 r1
```

这里 i0 是导入绑定的局部句柄。此时没有创建以 Import 为端点的项目级 Edge。语言适配器负责 Binding、局部关系分析与 ESM 出口解析语义。引擎调度链接、分配快照内身份并检查端点。普通插件不需要手动完成替换。

### Import 与 Export 的最小区别

- 一个请求可以包含多个绑定项，例如默认导入和命名导入共享同一个模块请求。裸导入只有请求，仍有模块执行意义。未使用的导入保留声明，实际使用次数为零。
- 本地导出指向声明，直接转发指向另一个模块的出口，星号转发保留请求，命名空间转发保留对外名称和目标模块。星号转发没有一个固定的 exportedName 可代表所有名称。
- 本例的 format 与 legacyFormat 引用同一声明。纯导入改名、纯转发不制造值节点。新增变量赋值、包装函数、默认导出表达式不能只按名称相等合并。匿名默认表达式可以有独立 CodeSymbol，不依赖人工名称。
- 名称链接既要返回最终声明，也要能查询中间经过的出口。建议保留可共享的“请求 → 命中出口 → 下一请求”索引，避免给每个 Reference 复制完整转发链。星号菱形遇同源时合并最终声明，保留备选出口依据。遇歧义输出诊断，不按文件遍历顺序任选一个。
- 同一请求在不同 Target 下可能绑定不同实现。绑定结果按解析上下文区分，使用位置仍指向原始源码。聚合时不能拼接互斥上下文。

例如 ReportPage 的 old.amount，最短的说明是下面这条出口关系。

```text
old → @corp/report#reportFormat → @corp/money#legacyFormat
    → packages/money/format.js#format
```

如果只保留最终 SymbolId 和本地名 old，就无法知道中途经过 legacyFormat。若变化只涉及该出口，应先在导入与转发记录中筛选受影响的绑定，再从这些绑定的消费者开始传播。不能直接把整个 format 标为变化。对多条星号路径都可提供同一绑定的情况，模拟删除一条出口还需判断是否仍有有效替代路径。

## 4. Link 后的同一份事实怎样支持不同查询

采用保留 digits 的对照方案，以便逐步核对。只列本例相关的值传播关系，不统计内建方法、参数读取、类型或模块加载关系。

| CodeSymbol | 定义 | 备注 |
| --- | --- | --- |
| S1 | digits | 私有，作为变更起点 |
| S2 | format | 同一声明对外有多个导出名 |
| S3 | columns | 字段保留在成员路径中 |
| S4、S5、S6 | OrderPage、AuditPage、ReportPage | 同文件三个独立声明 |

| 使用点 | 被引用的符号 source | 直接使用者 owner | 访问路径 | 原文 | 方式 |
| --- | --- | --- | --- | --- | --- |
| R1 | S1 | S2 | 根 | digits | 读取 |
| R2 | S2 | S3 | amount | f.amount | 读取 |
| R3 | S2 | S3 | date | f.date | 读取 |
| R4 | S3 | S4 | total | columns.total | 调用 |
| R5 | S3 | S4 | total | columns.total | 调用 |
| R6 | S3 | S5 | created | columns.created | 调用 |
| R7 | S2 | S6 | amount | old.amount | 调用 |

表中的原文用于人工核对，快照仅需保存对应位置。直接使用按实际出现计数。多次渲染、赋值、调用可按语义分类，导入和转发声明另查。使用点即使没有通向任何导出的传播边也可查询。独立的顶层语句可由文件执行符号承接，不能随意挂到某个导出上。

| Edge | 来源 → 目标 | 输入成员 → 输出成员 | 行为 | 命中证据 |
| --- | --- | --- | --- | --- |
| E1 | S1 → S2 | 根 → amount | 派生 | R1 |
| E2 | S2 → S3 | amount → total | 转发 | R2 |
| E2 | S2 → S3 | date → created | 转发 | R3 |
| E3 | S3 → S4 | total → 根 | 派生 | R4、R5 |
| E4 | S3 → S5 | created → 根 | 派生 | R6 |
| E5 | S2 → S6 | amount → 根 | 派生 | R7 |

这是 5 对端点、6 条规则、7 个直接使用点。可以按相同端点与兼容的语义分组，或存为独立的规则记录，不要求物理布局与上表一致。关键约束是**证据跟随命中的规则**。若把 R2、R3 直接合并在 E2 而丢失规则归属，修改金额后解释图会把日期引用也展示出来。反之，R4 与 R5 进入同一传播状态，下游只需展开一次，但两个位置都要保留。

### 建议的核心关系形状

后续的 [M1 接口草案](20-core-contract.md)区分原始使用点和解析后的视图。下文的 `Reference.source` 是选定上下文后的来源，持久化的导入引用通过 `via` 关联绑定。

下列 TypeScript 只表达局部设计。Reference 表示给定解析上下文后已确定来源的查询结果。同一 ReferenceId 在不同目标下可以有不同的 source。未解析使用点另保留原始请求和诊断。见[多目标绑定实验](15-snapshot-internals.md)。

```ts
interface SourceLocation {
  fileId: FileId
  startLine: number
  endLine: number
}

interface Reference {
  id: ReferenceId
  source: SymbolId
  owner: SymbolId
  location: LocationId
  access: PathId
  usage: UsageKind
  via?: ImportBindingId
}

interface Edge {
  from: SymbolId
  to: SymbolId
  rules: readonly Rule[]
}

interface Rule {
  input: PathId
  output: PathId
  mode: 'forward' | 'derive'
  evidence: readonly ReferenceId[]
}
```

- 此处只讨论普通值规则。转发保留匹配后的后缀，派生将影响归到目标路径。根、未知成员、排除键、执行依赖和插件规则见[传播语义](02-semantics.md)，不能把空路径同时当作“不知道”和“整体变化”。插件生成的隐含关系允许没有源码引用，必须另有规则来源或诊断，不能伪造 Reference。
- 来源路径若可由唯一使用点推出，可以在存储层复用。输入规则不总能从一个引用推出，例如压缩局部链时组合过前缀。输出路径更无法仅凭引用位置恢复。使用点与传播规则是多对多，按引用出现 ID 去重。
- 对同一来源经两个不同出口指向同一目标的情况，按出口查询时先筛选匹配的使用证据。如两条规则适用条件不同则必须分开，不能因端点相同丢失条件。显式语法引用可经 via 找到原始导入项，转发路径由已链接的共享索引恢复。
- 仅凭相同的源码区间不能合并所有语义事件。例如同一个标识符可能既读又写。对外的使用次数与单条关系的传播次数分别统计。

### 实际传播

```text
digits
  └─ format.amount [R1]
       ├─ columns.total [R2]
       │    └─ OrderPage [R4, R5]
       └─ ReportPage [R7]
```

查询只保留命中状态及必要的命中转移。E2 只有金额规则命中。R3、R6 不进入解释。按行汇总时 R4、R5 可落在同一行，按使用位置计数时仍为两次。

## 5. 哪些可以先不存

| 候选信息 | 初步决定 | 边界 |
| --- | --- | --- |
| CodeSymbol.exported、CodeSymbol.exportNames | 从出口表按需反查 | 允许多名、跨文件转发，不能只存一个布尔值 |
| CodeSymbol.references、依赖和消费者三份数组 | 用引用索引和出边索引按需取得 | 可加速反查，不重复保存同一事实 |
| Reference 上的 owner 名称和声明文本 | 只保留 owner 的 SymbolId | 离线查询需要直接使用者。保留对应声明，不能拿最终受影响的页面代替局部组件 |
| 每个成员独立 CodeSymbol | 默认不建 | 有业务身份或特殊语义时再由插件保留 |
| 每个导出一份完整引用链 | 不存 | 用规则证据、转发索引、查询前驱分别解释 |
| 逐行 CodeBlock 表 | 不作为全局节点 | 按文件保存区间到符号及成员路径的起点映射 |
| 包管理器实例、组件实现分类 | 不放入以上必填字段 | 见[扩展边界](12-usage-and-upgrades.md) |

## 6. 离线查询是硬约束

构图时保留顶层声明（含私有 digits）、可查询局部锚点与引用的直接使用者。按文件建立行区间到起点的索引，覆盖声明、成员、写入、模块执行和必要的导入导出位置。查询只依赖快照，不能重读起点或下游文件。没有索引证据时显式返回缺口。

例如 format.js 第一行 digits 定位 S1。修改对象内的 amount 行应定位 S2.amount，不能仅从 S2 整个声明范围推断全部字段变化。具体成员优先于同一声明的外层范围。同行多个独立候选保留歧义。改导出名按出口查询，不把它等同于修改定义。压缩优化需要在断开源码后验证起点、直接引用、传播及解释结果等价。

## 7. 样例执行核对

用 Node.js v22.22.3 的 vm.SourceTextModule 在内存中链接上述五个代码块，显式映射两个包入口。输入为 paid = 12.3456、due = 2.3456、createdAt = 2026-12-18T00:00:00。下表每行都只对基线施加一个改动。

| 改动 | OrderPage | AuditPage | ReportPage |
| --- | --- | --- | --- |
| 基线 | 12.35 / 2.35 | 2026-12-18 | 12.35 |
| digits 改为 3 | 12.346 / 2.346 | 不变 | 12.346 |
| date 只保留年月 | 不变 | 2026-12 | 不变 |
| 只让 legacyFormat 指向独立的一位小数实现 | 不变 | 不变 | 12.3 |

另一项试验只移除 legacyFormat，保留 report/index.js 的具名转发。整个 pages.js 在链接阶段失败，无法得到页面返回值。下线报告应列出直接失效的转发、使用该出口的迁移候选，以及引用这条断链的入口加载风险，不能把它们合成一个页面数。

该核对只验证样例代码行为。还没有静态分析器，以下属于待实现的契约验收。

## 8. 后续验收

1. 变更金额只经过 R1、R2、R4、R5、R7。日期变化只经过 R3、R6。按规则输出证据，两者不能因共享 E2 而互串。
2. 下线旧出口时能定位 report/index.js 的转发和真实消费，区分直接绑定、间接转发与运行时使用。另一出口不误报。
3. 将 R4 的下游再添加一个导出，确认直接使用点数不随出口数增加。再加入一个无导出 owner 的使用点，确认 refs 能找到它。
4. 交换文件解析顺序、改变 worker 数、先缓存后加载，查询与证据保持一致。其他快照的 SymbolId 不可直接用于当前快照。
5. 源码行含中文、非 BMP 字符及 CRLF，验证行号一致、同行引用仍为两次。拒用其他快照的数字 ID 和位置。
6. 对同一文件内两个受影响成员的起点分别查询，再联合查询。两种结果的页面、位置和变更归属应一致。
