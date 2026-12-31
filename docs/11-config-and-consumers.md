# 配置归属、共享分析产物与消费接口

> 本节描述 M1.5 的公开预览版 alpha.4。多级配置、Target 和按包继承等原始方案保留在后面的设计讨论。实际用法以 [CLI 和 Node API](usage.md) 与[安装版类型样例](../samples/installed-sdk/)为准。

## M1.5 的配置边界

假设设计系统团队要找出渲染次数较多的组件。快照已有 JSX 使用位置，团队只需写一个读取这些记录的 Consumer。若框架使用自定义路由注册器，快照没有注册证据，则需要在构图阶段用插件补充。Git 变更等外部输入由 Provider 提供。这三种职责分别注册，Core 只维护只读数据和共享注册机制。

在根目录创建 `depfox.config.json`，也可以用 `--config` 显式指定一份 JSON 配置。显式配置替换默认设置。未设置时 `routes` 默认为 `true`，`features` 默认为 `false`。不配置任何 Consumer 也可以直接用四个内置查询。

```json
{
  "features": true,
  "routes": true,
  "consumers": { "renders": "./tools/renders.mjs" }
}
```

默认的构图配置来自选中源码视图。分析提交时，提交中的配置决定是否提取静态路由和[功能标签](usage.md#用功能名描述业务入口)。业务查询的模块只由调用方的配置指定。离线查询要使用自定义模块，显式传入查询侧的 `--config`。快照不能指定要执行的代码，也不能靠离线参数补齐快照缺失的构图事实。

### 自定义查询示例

将下面的模块保存为 `tools/renders.mjs`。它按声明统计快照中已解析的 JSX 出现次数，保留每个位置。两处渲染可能共享一条传播边，统计时应数引用记录。这个例子衡量源码使用位置，实际运行次数需要其他数据。

```js
export const cli = {
  version: 1,
  description: '按声明汇总已解析的 JSX 使用位置',
  options: { minimum: { type: 'number', default: 1 } },
}

export default {
  run(graph, { minimum }) {
    if (!Number.isSafeInteger(minimum) || minimum < 1) throw new Error('minimum 必须是正整数')
    const uses = new Map()
    for (const { source, file, line, usage } of graph.snapshot.references) {
      if (source === null || usage !== 'jsx') continue
      if (!uses.has(source)) uses.set(source, [])
      uses.get(source).push({ file, line })
    }
    const rows = []
    for (const [id, locations] of uses) {
      if (locations.length < minimum) continue
      const { file, name } = graph.symbol(id)
      rows.push({ file, name, locations })
    }
    return { rows, diagnostics: graph.diagnostics }
  },
}
```

在已安装候选的目录中运行。最后一条使用[订单示例](usage.md#从订单页开始)的快照。

```sh
npx depfox consume --list
npx depfox consume renders --help
npx depfox consume renders --config depfox.config.json --snapshot orders.json --minimum 2
```

订单示例中，`OrderPage` 和 `Preview` 都直接使用 `InternalButton`。结果保留这两处位置。只被渲染一次的 `Button` 不满足阈值。调整阈值无需重建快照。

- 业务 ID 不得覆盖 `impact`、`refs`、`components` 或 `graph`。使用配置文件相对路径或已安装的 ESM 包名。只加载可信模块，它与调用者拥有相同的 Node.js 进程权限。
- `consume --list` 只读清单。查看某个扩展的帮助会导入被选模块以读取 `cli`，不运行 `run`。选项支持 `string`、`number`、`boolean`、`required`、`multiple`、`default` 和 `choices`，不得覆盖公共控制参数。运行时验证业务约束仍由模块负责。
- 自定义结果须可序列化为 JSON。需要每次查询独立实例时，导出同步 `create()` 工厂。运行结束或失败时调用实例的可选 `dispose()`。CLI 没有自动加载第三方构图插件或 Provider 的入口。

### SDK 调用边界

从 `@nightyang/depfox` 打开快照，按需引入 `/consumers/refs`、`/consumers/impact`、`/consumers/components`、`/consumers/graph`。内部 `packages/query` 共享选择器定位、证据、传播状态与结果上下文。构图入口单列为 `@nightyang/depfox/build`。CLI 与 `/runtime` 共用参数和任务调度。`/renderers` 读取查询结果和图投影，生成文本或离线 HTML。见[安装后示例](../samples/installed-sdk/runtime.mts)。

查询应区分当前匹配、可证明零命中、范围外和证据不全。联合查询保留每个输入的结果，批次可以同时有命中与缺口。按注册行或出口查询时约束首跳。查询声明可覆盖其不同出口和普通使用。详见[逐输入反例](../tests/behavior/decisions.test.mjs)。

## 后续设计讨论

[返回设计索引](README.md) · 2026-12-18 原始讨论稿。以下多目标、TypeScript 配置和示意接口仍属设想。当前 CLI 只读取单份 JSON 配置。

建议允许根配置和包配置同时存在。根配置定义仓库共同约定和允许范围，包配置只描述本包差异，Target 表达运行形态。一个包无本地配置时直接继承默认值。一次引擎运行仍只有一个调度器和一张选定范围内的共享图。

## 1. 配置加载与插件作用域

```text
depfox.config.ts                  工作区通用策略、共享插件及默认参数
apps/erp/depfox.config.ts         ERP 的路由、状态库与目标参数
apps/crm/depfox.config.ts         CRM 的路由、状态库与目标参数
packages/order/depfox.config.ts   仅当共享包有自己的提取约定时才需要
```

按已有工作区边界确定包。只加载用户信任并在范围内的工具配置，不 import 目标应用或构建脚本来猜测运行行为。允许根配置集中声明少量例外。多个团队需要复用约定时显式引用 preset。默认不沿每一层父目录无限查找与深合并。

加载时先依据根范围与包清单确定允许的配置来源，然后收集启用的插件实例，冻结订阅顺序。根作用域的访问策略在读取受限包的本地配置前生效。局部配置不得扩大用户或工作区禁止访问的范围。严格限定下，未纳入应用的配置、插件和源码不执行。运行中的文件、resolve、link 回调不能触发配置热加载。

| 参数归属 | 何时选择 | 例子 |
| --- | --- | --- |
| 工作区 | 构图范围规划 | 跨包访问策略、共享插件、路径规范、允许的配置来源 |
| 源码所在包 | 解析及文件内提取 | 本包自研状态库、路由包装器、注释识别 |
| 消费应用及 Target | 解析请求、挂载和链接 | alias、部署入口、路由前缀、路由注册条件 |
| 查询 | 图冻结之后 | 按团队展示、模拟变更、Table 分类与报表口径 |

**共享包的文件不能继承第一个访问者的配置。** 同一个 OrderPage 被 ERP 和 CRM 消费时，局部提取用 order 包的规则，最终挂载用各自应用的规则。App 里的路由插件可以把已提取的组件句柄关联到本 App 的路由。插件若需要识别共享包内部的特殊语法，应显式对该源码包启用，不能在 link 时重新访问 AST。

建议区分两类组合。

- 同一插件实例的参数优先级由明确的层级决定。对允许覆盖的键，显式本地值优先于继承值。对象、数组和函数不做隐式深合并。示例中的 prefix 用目标值替换应用默认值，不做两次拼接。
- 不同插件实例按挂载顺序执行。局部覆盖同一实例的参数时保留原有顺序，不重复注册。需要两个实例时使用不同 instanceId。不同包拥有独立的配置视图，禁止把活动配置存入可被并发文件改写的全局变量。
- 可提供配置解释查询，展示某个文件和 Target 的有效插件、参数来源、阻断原因和实际调用次序。相同优先级的矛盾配置应定位到声明位置。

Target 仅调整挂载时，不重复执行源码提取。提取配置变化只影响相关源码摘要，解析条件变化使相应链接失效，纯展示 prefix 变化只更新路由视图。若路由规则用最终路径创建依赖关系，则重新计算相应业务链接。图快照标识包含实际生效的相关参数。

## 2. 路由定义和挂载分开

共享组件的 JSDoc 或路由注册生成局部事实。

```tsx
/** @route 订单管理页面 /order/admin */
export function OrderPage() { /* ... */ }
```

示意本地工具配置，入口仍由文件 Target 插件提供。普通路由插件支持静态前缀，业务可以通过同一挂载阶段提供更复杂的路径规则。

```ts
// apps/erp/depfox.config.ts
export default defineConfig({
  plugins: [
    fileTarget({ web: 'src/main.tsx', h5: 'src/mobile.tsx' }),
    routes({ prefix: '/erp', byTarget: { h5: { prefix: '/m/erp' } } }),
    erpModel(),
  ],
})

// apps/crm/depfox.config.ts
export default defineConfig({
  plugins: [fileTarget({ web: 'src/main.tsx' }), routes({ prefix: '/crm' })],
})
```

| 确认的挂载 | 局部路径 | 有效前缀 | 最终路径 |
| --- | --- | --- | --- |
| ERP / Web | /order/admin | /erp | /erp/order/admin |
| ERP / H5 | /order/admin | /m/erp | /m/erp/order/admin |
| CRM / Web | /order/admin | /crm | /crm/order/admin |

前提是三个目标都存在注册证据。仅 import 组件或预加载资源不生成挂载。一个共享声明可对应多处挂载，同一目标也可存在多个挂载点。无需为这些路径复制组件 CodeSymbol。

建议在路由插件内按以下顺序处理。

1. 将注册记录绑定到目标与组件。按具体挂载应用注释优先级，保留被覆盖的自动来源。组件声明上的注释不能无依据抹掉其他独立注册。
2. 先解析路由树内的父子路径，得到应用内完整路径。默认 @route 给出应用内路径。部署前缀只在挂载时应用一次。已提供最终路径的业务插件须显式声明，不能根据字符串是否以 /erp 开头猜测。动态前缀未知时输出模板和缺口。
3. 在业务路由空间内按最终 path 聚合。不同域名、子应用容器或同 path 多组件仍保留挂载身份与证据。前缀只影响展示或路由业务事实，不改变原始符号依赖。影响判断先匹配实际绑定，再做去重。

用两种工作队列顺序及两个不同 worker 数构图，结果必须相同。单独运行 ERP 和联合运行时，ERP 的结果不能因 CRM 的配置改变。

## 3. 共享分析产物与多种消费者

### 三类扩展共用注册机制

Plugin、Provider、Consumer 各自定义 TypeScript 接口和调用方式。Core 内部复用注册、查找、冲突诊断和资源释放的代码。每次任务只创建需要的注册表，分别管理各类扩展的实例。

| 角色 | 谁触发 | 可用的接口 | 示例 |
| --- | --- | --- | --- |
| Plugin | 构图引擎按阶段和挂载顺序通知订阅者 | 当前阶段的只读视图和受控写入 API | React 路由插件提取页面与挂载事实 |
| Provider | 调用方根据指定的输入来源选择 | 输入参数、该来源所需的访问能力，返回约定格式的数据和诊断 | Git 读取版本差异，返回新旧侧变更及来源版本 |
| Consumer | CLI 或 SDK 按查询名调用 | 只读快照、查询参数与可选的外部输入 | Impact 消费变更，Refs 查询直接引用，业务报表汇总已有事实 |

建议先用一个内部的 `Registry<T>` 实现。注册时保存实例标识、声明来源和加载函数。作用域和配置覆盖由各自的调用方先行处理。同一注册表内的重复标识报出双方来源，不同角色可同名。Plugin 可以用不同实例标识多次挂载，依照[构图生命周期](10-lifecycle-and-language.md)执行。Provider 和 Consumer 只加载本次选中的实现，无需订阅构图事件。任务结束或初始化失败时，释放本次已创建的实例。

**配置由使用方提供。** 构图命令可以读取项目的 `depfox.config.ts`。内置的 Git、Impact 和 Refs 由 DepFox 提供，用户无需手工注册。离线查询需要自定义 Consumer 时，由查询方显式提供。快照中记录的扩展名称和版本只用于说明数据来源，不能触发模块加载。

### Core 的读接口与 Consumer 的查询职责

Core 的读接口只按快照中的键和索引返回记录。Consumer 决定哪些记录算命中、沿哪些关系继续查，以及如何解释结果。多个 Consumer 需要同一算法时，在消费侧共享该函数。

| 场景 | Core 读接口提供 | Consumer 实现 |
| --- | --- | --- |
| 引用 | `getSymbol(id)`、`getReferences(id)` 按索引取声明和引用记录，保留使用方式、绑定条件与位置 | Refs 的 `findReferences` 按目标、出口与使用方式筛选，区分 JSX 渲染、属性传值和类型引用 |
| 依赖与影响 | `getOutgoingEdges(id)`、`getIncomingEdges(id)` 返回相邻边、规则和证据 | `findDependencies` 选择遍历方向与深度。Impact 处理成员路径、目标条件、循环、汇合与代表链路 |
| 页面 | 按标识和关联键读取 Fact | `findPages` 将命中的符号关联到页面与挂载，按查询范围汇总 |

**复用示例。** 同一组件中有 `<Button />` 和 `<Slot component={Button} />`。下线扫描要看到两处，统计直接渲染只取第一处。两种查询读取同一份快照。Refs 可以把筛选逻辑导出为标准函数，业务 Consumer 直接调用。以下为接口示意。

```ts
import type { GraphReader, SymbolId } from '@nightyang/depfox'
import { findReferences } from '@nightyang/depfox/consumers/refs'

export function findDirectRenders(graph: GraphReader, id: SymbolId) {
  return findReferences(graph, id, 'jsx')
}
```

标准函数显式接收只读图与参数，保留命中证据和诊断。业务可组合这些函数，也可继承提供了扩展点的 Consumer。复用算法无需启动 CLI、重复注册 Consumer 或解析展示文本。上例的子路径属于同一个 npm 包。

依赖方向从 Consumer 指向 Core 的读接口。Core 不导入具体 Consumer，也不通过注册表按名称调用它们。SDK 可以把 `project.impact(...)` 委托给 Impact Consumer。构图阶段的名称解析与转发环处理仍由引擎和语言适配器完成，快照中的规则由构图方记录，查询时由 Consumer 解释。

### 同一份快照的不同用法

```text
选定范围 + 有效配置 → Language Adapter + 构图插件 → Link → 只读项目快照
                                                        ├─ refs / 定义与引用
Git、行号、业务假设 → 变更选择器 → 定位变更起点 ────────────┼─ impact / explain
                                                        ├─ scan / 功能与路由
                                                        └─ 自定义统计 / 组件采用情况
```

快照在逻辑上包含范围与版本、文件、符号、使用证据、传播规则、业务事实及诊断。首版以 JSON 交付。消费者只读产物，所需索引在读取后构建。新增一个只组合已有信息的查询，无需读取项目配置、运行构图插件或重新分析源码。

下表假设已有快照。显式指定快照时不自动重新构图。

| 请求 | 需要的扩展 | 验收重点 |
| --- | --- | --- |
| 根据当前分支与基线的差异查影响 | Git Provider、Impact Consumer | 核对变更新侧版本与快照版本。版本不匹配须报告，不能套用另一版本的行号 |
| 在离线环境重放同一组已归一的变更 | Impact Consumer | 快照、变更输入和旧侧证据相同时，命中、排除与缺口和上一次一致，无需访问 Git |
| 离线查询 Button 的直接使用 | Refs Consumer | 无需变更输入。即使生产端路由插件未安装，也能返回快照里的直接引用 |

集成测试同时检查模块加载和调用次数。将测试用的构图配置及未选扩展设为一经导入就抛错，离线查询仍应成功。显式选中的扩展加载失败时应报告角色、实例标识与失败原因，不能返回空结果。这样可以发现统一入口静态导入了全部扩展、但没有调用它们的问题。

### Git 是输入适配器

示意将输入拆成“用户能提供的描述”和“传播算法接收的起点”。选择器不依赖构图期分配的数字 ID。

```ts
type SourceRange = { startLine: number, endLine: number }

type ChangeSelector =
  | { kind: 'range', file: string, range: SourceRange, revision: 'base' | 'head' }
  | { kind: 'export', file: string, name: string, member?: string[] }
  | { kind: 'symbol', snapshotId: string, symbolId: SymbolId }

const proposed = [
  { kind: 'export', file: 'packages/ui/src/index.ts', name: 'Table', member: ['renderCell'] }
] satisfies ChangeSelector[]

const result = project.impact({ origin: 'hypothetical', changes: proposed })
```

- Git 适配器负责比较版本、识别重命名、区分旧侧及新侧区间。提供已有图符号、文件加导出名、行号或成员路径的调用方无需伪造 patch。
- 定位阶段解析选择器、保留来源 ID 与诊断，输出一个或多个图内起点。同一符号的多个起点可合并计算但不得丢失来源。错误快照、歧义、未找到和合法零消费者各自可见。
- 方案评估回答“按当前图，若这个现有成员的行为变化，哪些消费者可能受影响”。它不能模拟凭空新增的依赖或改造后的结构。需要评估新拓扑时另建候选快照或提供增量源码。历史删除依赖旧侧证据。标注假设结果，避免和真实 Diff 混淆。

### 组件采用情况（业务自定义 Consumer 示例）

以下口径由业务选择。引擎只提供引用与依赖证据，不内置组件分类、封装关系或实现归因。

把“哪些组件算 Table”和“怎么算占比”分开。业务插件可将 antd.Table、内部表格及第三方表格映射到同一个类别。定义来源应由最终绑定、引入包和导出路径共同说明，不只匹配本地名称。

- 只需按已记录的组件身份与使用点分类时，查询直接消费引用索引。需要识别特殊 JSX 属性或自定义工厂时，由构图插件预先提取相关事实，统计阶段不重新读 AST。
- 示例口径为选定范围的业务源码中，每个独立 JSX 渲染点计一次。在同一快照内按 ReferenceId 去重，同一源码被两个 Target 消费不重复计数。按 Target 单独统计时可各计一次。仅 import、转发与类型引用不算渲染。
- 若页面使用 CompanyTable，内部封装 antd.Table，直接使用口径计 CompanyTable。分析底层实现时可将该渲染点归因到 antd，必须给出包装识别依据。两个口径分别报告，不能把包装与内部实现双计。按文件或页面计数时还需明确同页混用是否允许重叠。
- 假设有 100 个已分类点，80/10/10 即已分类集合的构成。另有 5 个已识别为表格但无法确认实现的点时，按全部 105 个候选计算的 antd 占比是 76.2%。未识别为候选的缺口另列，不能用这组数字宣称全仓识别率。
- 所有统计标明源码范围、版本、分母、去重规则、未知项和排除项。组件采用情况不同于测试插桩覆盖。

## 4. Language Adapter 采用方案 B

语言适配器负责从源代码生成可链接的声明、引用、局部关系和位置证据，并提供该语言的名称解析实现。引擎调度 link，检查统一身份、引用及边的一致性，维护共享图，不要求所有语言存在 ImportDeclaration、Babel Binding 或通用 AST。适配器允许文件、包、项目等内部分析粒度，核心只接收约定的结果。公开插件仍采用第 10 篇的分阶段 API。

通用插件只依赖数据契约。需要 JSX 或特定语义事件的插件在相应语言生态下实现。建议通过 TS 类型、适配器 README、示例和契约测试说明支持范围，暂不设计运行时能力协商框架。最小诊断仍有必要，明确要求的插件无法运行、必需数据缺失或加载失败时，不得把未执行伪装成空结果。数据契约至少统一符号身份、源码版本、行号起点与区间端点、传播方向、未知关系和证据来源。

### 可参考的社区实践

- [SCIP](https://github.com/scip-code/scip) 与 [协议定义](https://github.com/scip-code/scip/blob/main/scip.proto) 将索引器和导航能力通过文档、符号与出现位置衔接。可借鉴位置和身份建模。不要把位置引用直接等同于有方向的影响边或成员变换。
- [CodeQL 的提取与查询](https://codeql.github.com/docs/codeql-overview/about-codeql/) 说明语言专用提取器和查询可以分离。其数据库具有语言专用 schema，本项目无需引入同等复杂度。
- [ESLint 配置作用域](https://eslint.org/docs/latest/use/configure/configuration-files#cascading-configuration-objects) 展示按文件匹配配置并确定冲突优先级的做法。本项目还需处理消费应用与挂载点，不能只看源码路径。
