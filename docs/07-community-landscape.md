# 前端代码变更影响分析工具调研

2026-12-17 · GitHub、npm、官方文档与国内工程实践 · [返回设计索引](README.md)

后续调研已扩展到组件使用查询、CI 快照和项目命名，见[第 17 篇](17-positioning-and-name.md)。本篇保留原调研时点的版本和源码依据。

## 结论先行

**社区已经有直接竞品。** 单看“Git 变更行 → 受影响符号 → 业务入口”，Depic 已经有非常接近的 JS/TS 实现。Dyffle 在 Vue 上把变更追到路由和测试。React State Map 已经处理了我们担心的一部分 props、Hook 和状态订阅问题。只靠函数粒度、依赖图可视化或 MCP 接入，很难说明为什么还要做一个新工具。

**我建议继续做，先验证大型 React 业务仓库的回归决策。** 具体要回答三个连续的问题。

1. 只改了公共库的一处成员，哪些应用和页面要回归？哪些同文件导出、同 Store 的兄弟字段可以有依据地排除？
2. 这个结论经过哪些引用位置、导出别名和业务状态？动态注册和缺失的跨包入口留下了什么盲区？
3. 测试完成后，这批受影响的调用点和状态消费点还有哪些没执行，哪些缺少插桩证据？

本轮没有找到一个公开项目能同时证明它在**未安装目标仓库依赖、跨 workspace、业务自定义状态语义、React 页面路由、百万级有环图、影响位置插桩核验**这组约束下可用。这里有产品机会，也有尚未验证的工程风险。公开材料不足以证明市场空白，或证明本项目能比现有实现更精确、更快。

> **证据口径**　“源码”表示查阅了公开实现或 npm 发布包的相关代码。“文档”表示项目维护者声明的能力。“实践”指团队文章中的方案。没有安装或运行这些工具，没有进行同仓准确率或性能横评。未确认的能力不能记为不支持。下文版本和维护时间是本次查询的快照，固定源码链接尽量指向当时的默认分支提交。

## 1. 先看最接近的四个项目

| 项目 | 最接近我们的部分 | 已知边界 | 调研快照 |
| --- | --- | --- | --- |
| [Depic Core](https://www.npmjs.com/package/@depic/core/v/0.1.19) | TS/JS 变更行、私有辅助函数、跨包入口、符号证据、Agent 工作流 | 入口主要由外部提供，部分语法退回文件粒度 | [npm](https://registry.npmjs.org/@depic%2fcore) 0.1.19，2026-09-04 |
| [Dyffle](https://github.com/hansvertriest/dyff) | PR 变更符号、Vue 页面路径、每个入口的解释链、测试可达性 | Vue / NestJS，依赖 TS 编译器解析，静态可达不等于插桩命中 | [npm](https://registry.npmjs.org/dyffle) 0.10.0，2026-12-09 |
| [React State Map](https://github.com/olafglad/react-state-map) | props 改名与展开、组件、Hook、Context、外部状态库、MCP | 共享订阅者匹配不保证动作写入到具体字段的因果关系 | [npm](https://registry.npmjs.org/@react-state-map%2fcore) 0.3.2，2026-10-08 |
| [DepSpy](https://github.com/DepSpy/depspy) | 国内前端导出级变更分析、静态和动态导入、依赖图 | 推荐工作流接入项目构建，和独立 CLI 的环境假设差异较大 | 默认分支最近提交 2025-06-08 |

### Depic · 首要对照组

**源码与文档。** SWC 解析 JS/TS，识别 workspace、路径别名和重导出。用户传入 unified diff 和分析目标，目标可以是入口或包。[CLI 文档](https://www.npmjs.com/package/@depic/cli/v/0.1.19)把第一次发现页面、确认目标交给 Skill，将配置保存下来，后续由 CLI 生成可重复的 JSON 结果。这与“确定性分析缩小上下文，Agent 负责业务编排”非常接近。

从 [0.1.19 发布包](https://registry.npmjs.org/@depic/core/-/core-0.1.19.tgz) 的 `package/dist/index.js` 确认了以下细节，行号仅适用于这一版。

- 约 1339–1401 行定位变更声明。约 1420–1656 行在文件级候选上继续检查符号证据，能穿透私有声明、导出别名、星号转发、静态命名空间及部分对象成员。入口文件中的多个声明都可能作为追踪根。不能把指定入口名理解成严格限定到某个 React 组件。
- 循环或歧义导出、对象逃逸、缺失源码、分析预算耗尽等情况会记录回退原因。符号遍历预算初始值为 10,000，另有导出链深度保护。预算是防护条件，不代表仓库规模上限。
- 约 1621–1662 行可以看到访问去重和候选链复制。默认每目标最多返回 20 条依赖链，全局 10,000 条。**限制输出链数与限制遍历中间内存是两个问题**，不能据此推断真实仓库一定会或不会溢出。
- 分析结果区分符号证据与文件级回退。删除场景有基线证据和分析不完整的表达方式。这个设计值得直接纳入我们的评测。

文档指向的 [gxy01/depic](https://github.com/gxy01/depic) 在本次未认证 GitHub API 查询中返回 404。能核实 npm 发布物，无法确认仓库当前可见性、issue 响应和 Skill 可安装性。不能据此认定已停更。

**优先验证**　同一入口文件导出两个页面，只让其中之一使用发生变化的成员。观察结果能否排除另一个页面，并分别检查目标命中、符号证据和回退原因。这个例子能区分“入口文件级筛选”和“页面实例对应的符号精度”。

### Dyffle · 最接近页面级影响链路的实现

**源码与文档。** [项目说明](https://github.com/hansvertriest/dyff#vue-projects)把 Vue 组合式函数、模板引用、父组件及路由串起来。支持嵌套路由和部分懒加载写法。其 Vue Options API 成员仍按组件文件处理。项目采用基线索引叠加 PR 变更文件的方法，使用 ts-morph，重新走访的文件数和编译器加载的项目规模需要分开看。

- [vue.ts](https://github.com/hansvertriest/dyff/blob/2fc10fef6099c9c271ea500e6f10c707e2ba1873/src/vue.ts#L148-L170) 将页面路由登记为图节点。我们的 Route Fact 也可以表达页面入口，需对比布局传播与多路径去重的成本。
- [reach.ts](https://github.com/hansvertriest/dyff/blob/2fc10fef6099c9c271ea500e6f10c707e2ba1873/src/reach.ts#L17-L85) 沿调用者找入口和测试，每个路由保留一条最短链。它提供了一个可复用的验证目标，即摘要只展示代表路径，完整关系与路径枚举分开。

**优先验证**　首次建立基线后，仅修改共享包，检查未改动业务文件的引用是否仍可查。随后修改 barrel 的出口映射，验证旧引用是否正确失效。不要从使用 TypeScript 编译器直接推断目标仓库必须安装全部依赖，应单独做隔离测试。

### React State Map · 最值得精读的 React 分析器

**源码与文档。** [项目说明](https://github.com/olafglad/react-state-map)覆盖状态来源、组件间传值、重命名、展开、Context、Redux、Zustand 等，提供编辑器、CLI 和 MCP 入口。

- [build.ts](https://github.com/olafglad/react-state-map/blob/45e8e820182854053d5c2ad0dd1bc81c7c7550fb/packages/core/src/graph/build.ts#L710-L855) 区分传入全部 props 与解构后剩余 props，按来源状态、父子组件和属性等组合去重，处理显式属性覆盖。应分别测试展开前后覆盖顺序，不能仅凭识别到 spread 就认定语义完整。
- [query.ts](https://github.com/olafglad/react-state-map/blob/45e8e820182854053d5c2ad0dd1bc81c7c7550fb/packages/core/src/graph/query.ts#L272-L279) 中共享订阅者的判断使用状态类型、storeName 和库名。[影响报告](https://github.com/olafglad/react-state-map/blob/45e8e820182854053d5c2ad0dd1bc81c7c7550fb/packages/core/src/graph/query.ts#L339-L388)将直接传值、共享订阅和可能一起渲染的组件分组。这比把所有关系混成一个“受影响组件数”更有解释力。

**可验证的差异**　让一个内部 handler 通过别名暴露，只写 count，经 computed 影响 total。另一个页面只订阅同一 Store 的 theme。工具应能给出两页不同的证据等级，精确规则足够时排除 theme 的值传播，另列可能的重渲染。仅凭共用 Store 无法回答这一问题。

### DepSpy · 不同技术路线的对照

**源码与文档。** [官方接入](https://github.com/DepSpy/depspy)使用 Vite、Webpack 或 Rspack 构建插件。[getAllExportEffected.ts](https://github.com/DepSpy/depspy/blob/75b745cc742317487219759ed6cf2955b1913a74/packages/core/src/static/getAllExportEffected.ts#L125-L211) 从入口递归处理依赖，针对构建保留的导出及副作用，比较前后版本经 Rolldown 裁剪后的代码哈希。[staticGraph.ts](https://github.com/DepSpy/depspy/blob/75b745cc742317487219759ed6cf2955b1913a74/packages/core/src/static/staticGraph.ts#L28-L56) 组装模块关系。

这给我们提供了一个独立参照。对能构建的样例，可以比较构建器实际保留的导出与纯静态分析结果，特别关注别名、条件入口、未使用导出和副作用。默认 CLI 仍应能在目标项目未安装依赖时工作。

## 2. 其他工具分别解决了什么

不同产品口中的“影响”可能指渲染、调用、文件加载、测试选择或运行时执行。选对比较对象比统计功能数量更有意义。

| 对照对象 | 核实到的能力 | 对本项目的启发 |
| --- | --- | --- |
| [Coderfly](https://github.com/CocaColf/coderfly) · [源码](https://github.com/CocaColf/coderfly/blob/2ac5c02a06d81f904c947e8e896a26b93eb815f5/src/impact.ts#L14-L128) | 2022 年已有 JS/TS、Vue 函数级关联分析，能追踪模板中受影响的 DOM 位置。默认分支最近提交为 2022-07-19 | 函数粒度已有先例，DOM 事件可以成为页面以下的证据 |
| [Knip](https://knip.dev/explanations/how-knip-works) · [生产模式](https://knip.dev/features/production-mode) | 从入口发现依赖，区分生产代码与测试、Storybook 等的可达性 | 应用回归和全仓下线扫描需要不同范围。缺入口时不能宣称文件已废弃 |
| [route-impact](https://github.com/djig/route-impact) · [源码](https://github.com/djig/route-impact/blob/9c95eb7735372d3fa0bf56881555be32d0ee3615/src/dependency-graph.ts#L5-L49) | Next.js 路由、布局和验证流程，核心依赖图以文件标识节点 | 借鉴业务终点与截图验证。共享工具文件中的兄弟导出需要另测 |
| [Chromatic TurboSnap](https://www.chromatic.com/docs/turbosnap/) | Git 变化与构建依赖图决定需要重测的 Story 文件 | 商业化价值可用少跑多少 UI 测试衡量，Story 的范围与真实业务路由不同 |
| [GitNexus MCP](https://github.com/abhigyanpatwari/GitNexus/blob/main/docs/mcp-reference.md) | 变更行关联执行流程、符号上下游、最短路径、摘要、分层分页和 token 限制。route_map 侧重 API 调用关系 | 通用 Agent 代码图竞争强。业务入口解释、盲区和可复验结果更值得投入 |
| [Code Graph Indexer](https://github.com/Nishant-Chaudhary5338/mcp-code-indexer) | TS/React Monorepo 的渲染者、调用者、引用、环和影响查询，提供 CLI/MCP | 组件下线查询应分别给出 JSX 渲染、普通引用和间接影响 |
| [Blastline](https://github.com/Nxtsoft/blastline) | 从变更行定位符号，沿静态图找相关测试，存在不确定性时可退回全量 | 将“是否允许缩小回归”与“算出了哪些候选”分开 |
| [Blastproof](https://github.com/hamc/blastproof) · [源码](https://github.com/hamc/blastproof/blob/bfdd2dea5d53e6f0a2db0337d92aea26528eb4f2/src/impact.ts#L1-L66) | AI 测试执行和缺口建议，受影响路由由配置中的文件 glob 映射而来，未映射文件单列 | 可以为这类执行器提供更精确的页面来源。不能从浏览器执行能力推断其有符号级传播 |
| [e2e-auto-test](https://github.com/dongjb741280/e2e-auto-test) | 中文项目文档展示 Git Diff、CodeGraph、页面、AI 生成增量 Playwright 用例并运行的流程 | 与 Agent 编排目标直接重合，未验证其成员级排除效果 |
| [mabl Test Impact Analysis](https://help.mabl.com/hc/en-us/articles/53454030677140-Test-impact-analysis-in-CI-CD) | 官方区分可读变更的 Agent Skill 与按 PR 描述匹配测试内容的 CI 命令 | 同一产品的不同入口也可能使用不同证据。向 Agent 提供业务描述和源码依据各有价值 |

国内团队也发表过直接相关的实践。[京东云质量部](https://www.cnblogs.com/Jcloud/p/16962748.html)在 2022 年描述从入口依赖和变更文件反查页面，文中明确当时的路由关联仍有人工步骤，插桩对比属于后续计划。[得物技术](https://developer.cloud.tencent.com/article/2521796)讨论了交易业务、Monorepo、微前端子应用、路由适配和监控联动。这些材料证明需求长期存在，不能把文章中的方案当成可直接复用的开源实现。

## 3. 影响行插桩覆盖有多大差异

这是本轮最值得继续验证的方向。先明确每类指标的分母，避免同一个“覆盖”标签掩盖不同问题。

| 问题 | 现有参照 | 证据的实际含义 |
| --- | --- | --- |
| 未修改的行覆盖状态有没有变化 | [Codecov Indirect Changes](https://docs.codecov.com/docs/unexpected-coverage-changes) | 比较两次覆盖报告，发现未修改行的命中变化。无法单凭该差异断定与本次变更存在因果传播 |
| 以前哪个测试执行过变更代码 | [Teamscale 术语](https://docs.teamscale.com/glossary/) · [Playwright with Impact Analysis](https://github.com/tkikala/playwright-with-impact-analysis) | 前者讨论执行过改动方法的测试。后者用 Istanbul 记录用例到前端文件的矩阵，再与变更文件匹配 |
| 从代码图能走到哪些测试 | [Dyffle](https://github.com/hansvertriest/dyff/blob/2fc10fef6099c9c271ea500e6f10c707e2ba1873/src/reach.ts#L36-L110) · [Blastline](https://github.com/Nxtsoft/blastline) | 支持选测和发现静态缺口，不能证明相关分支已实际执行 |
| 哪些测试推荐有实测依据，哪些只是推断 | [RepoWise](https://github.com/repowise-dev/repowise/blob/main/docs/layers/CHANGE_RISK.md) | 报告区分 measured 与 inferred。可以借鉴这种证据分层 |
| 本次修改沿途的下游调用点、读取点还有哪些没跑过 | [本项目的覆盖设计](06-scope-and-coverage.md) | 静态图先给出候选源码位置，再与同一版本的插桩执行记录相交。未确认上述方案直接提供这一完整口径 |

**示例**　修改金额舍入后，订单表格、批量导出、退款确认分别调用它。单测覆盖了舍入函数，页面回归只触发表格。假设每个调用点独占一行，三处均有同版本插桩，且只命中表格调用点。此时三个受影响调用点的覆盖为 1/3，报告应把另外两处列为需要补查的位置。若退款页没有可用的插桩映射，应报告已映射位置 1/2、另有 1 处未知。不能把它记为确实未执行。

建议把变更行、传播中的引用位置、最终页面消费点分组展示。按源码版本、文件、区间与可执行语句去重，防止同一行经过大量路径重复计权。分支或调用点共用一行时，优先给出可用的语句或分支证据。缺少细粒度数据时明确只知道行命中。多次独立命中不能证明同一次用户操作走通了整条链路，也不能证明断言验证了业务结果。

## 4. 这些发现如何影响产品取舍

### 已经有对照组的基础能力

Git 变更定位、导出级追踪、组件引用、可视化、CLI 与 Agent 接入都值得做，但应视为可比较的基础能力。建议优先把 Depic 当作符号筛选基准，把 React State Map 当作 React 语义基准，把 Dyffle 当作用户可读的解释报告基准。现有公开证据不足以支持直接将任一项目作为引擎依赖。

### 值得投入的三项能力

1. **跨包变更到业务回归名单。** 入口配置限定生产范围，同时保留全仓引用模式。公共库有 3000 个导出、应用只消费 20 个时，分别测试静态按名引入、命名空间逃逸、整包副作用、只改公共库和删除旧导出。即使最终没有页面命中，也给出范围和解析缺口。
2. **业务插件能改变结论。** 允许业务把内部 Store 的 handler、字段、computed、对外别名连接起来，让自定义路由、埋点和权限事实使用同一份源码证据。输出区分确定引用、业务规则推断、未知动态行为，避免仅按状态库名称扩大影响。
3. **用同一份位置证据支持解释和回归核验。** Agent 先取得受影响入口和未覆盖位置，需要时再请求某一入口的代表路径。图形界面按需展开共享前驱，覆盖分析直接消费唯一位置集合。两者都不要求常驻完整路径列表。

### 建议的对照实验

| 样例 | 观察重点 | 对照 |
| --- | --- | --- |
| 同一模块两个导出和一个私有辅助函数，仅改辅助函数 | 命中正确导出、排除兄弟导出，检查精度回退 | Depic、可构建时加 DepSpy |
| 多层 barrel、包名桥接、别名、星号歧义、动态命名空间 | 只改库时仍找到应用，区分无消费者与解析失败 | Depic、Knip |
| JSX 展开、rest、前后覆盖、Hook 返回值与同 Store 不同字段 | 受影响成员、直接引用次数、共享订阅噪声 | React State Map |
| 一个页面两个入口、布局、懒路由、路由删除 | 路径去重、旧引用、布局扩大范围 | Dyffle 的 Vue 对应样例、route-impact 的 Next.js 样例 |
| 有环、热点和大量汇合的百万级 CodeSymbol 图 | 构图峰值、驻留、传播增量、命中转移数、代表路径与截断状态 | 相同语义下比较本项目两种节点保留策略，详见 [Trace 实验](05-trace-and-linking.md) |
| 小范围真实测试运行，故意漏跑导出与退款 | 已测、未测、无法映射能否区分，报告能否直接定位未改动的调用点 | Istanbul 原始数据、按文件选测、变更行覆盖 |

在同仓同口径下分别记录误报、漏报、未知、不可运行原因和资源开销。跨框架案例只比较语义和交互，不混算准确率。每组分别测目标仓库有无 node_modules。将依赖缺失引起的回退列入结果。高扇出与有环性能必须有真实业务项目校验，不能拿小型样例外推。

## 5. 本次调研的边界

- 使用中英文关键词交叉检索 GitHub、npm 与官方文档，包括“前端精准测试”“影响面分析”“影响行覆盖率”、change impact、blast radius、affected routes、symbol-level diff、state flow、test reach 和 per-test coverage。聚焦与前端业务相关的可核实证据，未穷举所有语言、闭源内部系统及企业版能力。
- 版本以查询时 npm 注册表或公开默认分支为准。仓库最新提交日期只反映活动线索，不能代表用户规模、持续维护承诺或生产成熟度。第三方使用效果和宣传性能均未当作实测结论。
- 对照实验均为建议，尚未执行。若未来考虑复用第三方实现，需另行核对具体版本、许可证、目标依赖要求和运行开销。尤其 [GitNexus 仓库](https://github.com/abhigyanpatwari/GitNexus#license)标注了非商业许可和另外的商业授权方式，不应仅从源码可见性推断复用条件。
