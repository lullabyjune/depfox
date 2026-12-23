# M1 架构缺失与验收复核

> 本文保留 alpha.0 复核时的反例、旧路径与原始判断。逐项修复、验证和仍待补证的项目见 [alpha.1 验收记录](26-m1-acceptance.md)。

[当前状态](STATUS.md) · [M1 范围](16-milestones.md) · [已通过的用例与性能](24-m1-validation.md) · 2026-12-20

**建议保持 M1 未关闭。** Windows 上的订单、跨包、离线和 RealWorld 回归有实际证据。它们证明了选定用例能跑通。变更归属是否可靠、业务扩展是否能独立接入、快照能否拒绝自相矛盾的证据，还需要单独验证。

本次审查针对 `9fffe5e` 之上的工作区源码和本地 alpha，包含未提交文件。只记录问题和复验条件，不改变实现。第 24 篇保留当时的测试结果。下文区分三种责任。

- **M1 验收缺口**直接影响[里程碑场景](16-milestones.md#L13)的结论或证据。优先处理会把漏报显示为确定答案的问题。
- **架构偏差**对应[已确定方向](README.md#L62)。建议在 M1 内落实最小边界，若推迟需明确记录取舍。目录、包名和接口拼写仍可调整。
- **后续范围**保留 [M2、M3 的原有分工](16-milestones.md#L60)。本文不把所有设计草案提前列为 M1 硬指标。

## 复核结论

| 顺序 | 复核对象 | 处理依据 |
| --- | --- | --- |
| 先修复结论错误 | A1–A5 变更定位、名称链接、查询状态、路由证据、快照一致性 | 已复现漏报、误报或错误的确定性结论。影响使用者是否遗漏回归页面 |
| 同步补齐证据 | A6–A7 Git 版本与旧侧、workspace 归属 | 静态检查发现未覆盖的分支。先加可失败的端到端用例，再判断实现范围 |
| 恢复设计边界 | B1–B6 语言适配器、类型、只读接口、Consumer、插件、Provider | 已确认职责混合或缺失。有些直接导致 A 类问题，应在同一次修复中解决 |
| 明确交付范围 | C1–C3 SDK、性能、验收矩阵 | 分清内部 API、安装包承诺和后续优化。现有测试通过不代表这些项目已验收 |

**证据口径**　“实测”使用 Node 22.22.3 直接加载本次工作区 TS 模块，以 `--permission --allow-fs-read=. --experimental-transform-types` 限制进程权限。已有样例用 `build`，小反例用内存源码调用 `analyzeFile → resolver → link → open → query`。坏快照只修改内存副本。类型反例使用 TypeScript 5.9.3 的虚拟源文件。未改样例、未重打包、未重跑会写盘的整套测试。“代码推导”仍需补集成测试。文末给出最短复现和复验顺序。

**已有能力应保留**　[Core](../packages/core/src/index.ts#L39) 打开快照时校验、冻结并建立索引，未导入具体 Consumer。[Link](../packages/engine/src/link.ts#L129) 按有序端点合边，保留引用证据。单源传播可终止、按需从前驱恢复路径。[离线进程](../tests/helpers.ts#L68) 只复制查询入口、快照和可选变更文件。修复应保护这些行为。

## A　影响 M1 判断的缺口

### A1　行号只关联声明和导入，遗漏真实写入与挂载

[行号定位](../packages/query/src/index.ts#L34) 过滤声明和导入绑定，没有按证据位置返回顶层写入、导出或挂载。[提取器](../packages/engine/src/declarations.ts#L141) 把单独的赋值语句归为模块执行节点。与[变更定位规则](02-semantics.md#L9)及[区间查询设计](20-core-contract.md#L107)对照，实测如下。

| 输入 | 当前结果 | 应有结果 |
| --- | --- | --- |
| `a.tsx` 第一行 `export let Button`，第二行 `Button=()=>null`，另一文件的 Page 渲染它并挂载到 `/ok` | 查 Button 命中 `/ok`，查第 2 行只得到 `<module:19>`，状态 `zero` | 按被写绑定定位，两种输入得到同一页面。未建模的写入给出缺口 |
| [订单路由第 4 行](../samples/react-orders/src/routes.tsx#L4) | 仅定位到 Routes，页面为空，`zero` 且没有诊断 | 返回 `/order` 的挂载变化证据或明确说明无法归属。排除同文件 `/audit` |
| `export { B as Save } from './b'` 的转发行 | `unknown-range`。按 Save 名称可以追到 B | 保留出口位置和该出口的使用者，区分改实现与改出口。至少报告未判定的出口及原因 |

**复验**　同一行的多个声明仍保留全部候选。只改挂载不应扩大为所有别名页面的实现变化。纯转发不复制源声明。行号、提交 Diff 和离线重放应给出一致的证据或缺口。

### A2　语言绑定、类型空间和出口身份会混淆

| 实测反例 | 错误位置与后果 | 验收条件 |
| --- | --- | --- |
| `import type {Button} from './types'` 与本地 `const Button=()=>null` 同名。Page 渲染本地 Button | [引用提取](../packages/engine/src/analyze.ts#L27) 检查作用域后按字符串同时取出两项。[Link](../packages/engine/src/link.ts#L131) 用导入覆盖本地来源，JSX 被记作 type，查本地 Button 为 `zero` | 保留一次本地 JSX 和页面。类型导入不产生运行时边 |
| `import type {A} from './lib'` 后写 `export {A}`，下游当值使用 | [转发解析](../packages/engine/src/link.ts#L76) 没有检查导入空间。下游误计为 lib.A 的值使用者 | 类型专用绑定不能成为值来源。源码写法不合法或无法证明时明确诊断 |
| 同文件有私有 Button 和 `export {Action as Button}`，外部通过 Button 使用 Action | [符号定位](../packages/query/src/index.ts#L23) 优先选私有声明，返回 `zero`，查 Action 则命中 `/x` | 查询明确区分声明、出口，或在名称冲突时报告歧义并给出候选 |
| 入口同时星号转发 good 和 broken。good 导出 B，broken 有语法错误 | [解析失败返回空模块](../packages/engine/src/analyze.ts#L89)，[出口求解](../packages/engine/src/link.ts#L99) 仍认为 B 唯一来自 good。全图有 parse-error，直接引用却已归给 good | 区分“已证实没有此出口”与“无法解析此分支”。保留未决使用点。显式覆盖和同源菱形仍应唯一命中 |

**已观察的支持边界**　纯 `export *` 没有任何下游请求时，[按需链接](../packages/engine/src/link.ts#L34) 未物化该名字。查转发文件的 B 为 `unknown-symbol`。有使用者时查 Save 又会包含绕过该出口、直接从原文件导入 B 的使用者。需明确 `--symbol` 的声明口径和出口口径。M1 可先给出精度提示，不能承诺完整的出口下线分析。

### A3　联合变更会丢失单个来源的缺口

[状态判定](../packages/query/src/index.ts#L63) 和 [unknown-page 生成](../packages/query/src/index.ts#L106) 都依赖整批结果。实测两种组合。

- A 被 Home 使用且挂载到 `/`，B 被 Lost 使用但没有挂载。单查 B 得到 `incomplete / unknown-page`。合查 A、B 得到 `matched`，诊断为空。已知页面掩盖了另一个变更的未知范围。
- `workspace-ui` 只构建 `apps/admin` 与 `packages/ui`。合查 Button 和范围外的 `apps/shop/app.tsx#Catalog`，返回 `pages=["/orders"]` 和 `status="out-of-scope"`。

**复验**　每个输入保留命中、合法零结果、未纳入和证据不足的状态及位置。汇总页面取并集，同时保留缺口与对应来源。只有全部来源都在范围外，才能把整批称为范围外。全图告警与本次命中路径的诊断应可区分。

### A4　路由识别失败会改变传播方向上的判断

在 RealWorld 固定版本的内存源码中，仅将 `src/components/App.js` 的 `path="/register"` 换为 `path={registerPath}`。对同一个 Register.js 第 99 行查询，原来返回 `/register`，更换后返回外层 `/` 并附 `unknown-route`。两次均保留原项目三处缺失导入。**已有诊断，仍多报了一个页面。**

[路由插件](../packages/engine/src/routes.ts#L24) 只为成功识别的路径创建挂载。[传播逻辑](../packages/query/src/impact.ts#L29) 靠已生成的挂载排除路由注册引用。路径未知时，注册引用被当作普通组件使用，影响继续传到 App。另测本地无关的 `const Route=()=>null` 和 `<Route path="/p" {...opts} element={<Page/>}/>`，均给出确定的 `/p`。前者没有路由身份保证，后者的路径可被覆盖。

**复验**　把“已知是注册引用”和“已知最终路径”分开。路径未知时保留 Page 使用位置和诊断，不把外层路由列为确定命中。普通使用同一组件的其他引用仍需传播。补测同名非路由、属性覆盖顺序、同一端点同时有普通渲染与注册。无需提前实现嵌套路由。

另一个实测反例是 Page 内部 `const C=B` 后渲染 `<C/>`。Impact 能到达 Page，Components 返回 `zero`。[引用提取](../packages/engine/src/analyze.ts#L27) 跳过非顶层绑定。现阶段可先保留未解析 JSX 的位置并说明直接组件归属未知，避免把未知当作没有渲染。

### A5　损坏快照能通过校验并改变离线结论

用订单样例生成单目标快照，给它一个用于重放检查的测试版本 `head`。每次只修改新副本，保留原 snapshotId 和版本，再经 JSON 往返与 `replay` 查询 Button。下列四项均通过当前校验。

| 内存中的修改 | 实际结果 |
| --- | --- |
| 已链接的 B 绑定和对应引用 source 都置空，去掉该引用对应的边，保留已成功链接的出口 | 无诊断 `zero`，转发列表却仍有 Action |
| 将 B 的导入空间从 value 改为 type，保留 JSX 和传播规则 | 仍命中 `/order` |
| 将 Action 的链接步骤改指同文件 Badge 出口 | 状态 `matched`，给出的转发依据变为 Badge |
| 只把 `/order` 挂载的 path 改成 `/audit` | 同一变更输入被重放成 `/audit`，状态 `matched` |

[校验器](../packages/core/src/validate.ts#L47) 检查了端点和文件归属，但空来源直接跳过，未检查出口步骤与实际名字、来源及值空间的一致性。[构图时计算标识](../packages/engine/src/index.ts#L68) 后返回的对象仍可变，`open` 创建的视图才冻结。[重放](../packages/query/src/index.ts#L130) 比较的是外部给出的两个标识，没有检查内容和身份是否仍对应。

**复验**　分别用 `open` 与 `parse` 拒绝矛盾记录。真实 unresolved、ambiguous 应能正常打开并说明原因。给出可复验的快照身份规则，防止版本相同、内容不同的产物被混用。通用 Core 校验结构和关联，已识别的事实由对应解释器校验业务字段。这里关注一致性，不要求引入签名。

### A6　Git 变更输入没有完整保留两侧证据

以下由代码推导，未新建 Git 仓库执行。对照[删除与替换规则](02-semantics.md#L11)及[当前纯删除用例](../tests/integration/workspace.test.ts#L111)。

- **混合删除。** 对 `@@ -1,2 +1 @@`，旧侧有 Old 和 B，新侧删除 Old 并修改 B。[变更适配器](../packages/cli/src/git.ts#L110) 只有新侧长度为 0 时读取旧代码。这里仅提交 B 的新区间，Old 可能没有任何历史缺口提示。纯删除成功时也[只保存文件与名称](../packages/cli/src/git.ts#L65)，离线无法核对旧行号、原所属声明和匹配依据。
- **版本归属。** [cleanRevision](../packages/cli/src/git.ts#L18) 依据构图前的 Git 状态认定 HEAD。[文件枚举](../packages/engine/src/project.ts#L46) 不采用 Git 文件清单。若忽略的 `src/generated/Late.tsx` 引用 Button，工作树仍可能显示干净。此时 `worktree:false` 描述了 Diff，却无法证明整张图只来自该提交。

**复验**　增加同一 hunk 中删除和替换、文件改名、旧侧解析失败、被忽略的源码及包清单对照。归一化输入保留旧位置、版本、匹配或未匹配原因。无法确认扫描结果与提交一致时，可继续做无版本查询，但应拒绝将其当作该提交的确定回归结果。恢复完整旧消费者关系归 M2。

### A7　当前跨包解析缺少 workspace 成员证据

[包身份设计](09-scope-targets-and-plugins.md#L21)区分工作区、目录和包名。[扫描与解析](../packages/engine/src/project.ts#L46) 收集允许目录中的所有 package.json，再按名字找唯一候选，没有读取 workspace 成员声明。[入口选择](../packages/engine/src/project.ts#L40) 在 exports 仅声明子路径时仍可能回退到 main。

**代码推导和复验**　把实际包移出成员清单，保留同名示例包，或只保留子路径导出并提供 main。不能仅凭同名或文件存在就报告确定的包根消费者。对照真实成员、同名歧义、移除入口映射、限制扫描范围，记录命中的包目录、入口字段与未解析原因。M1 只要求能证明的静态包根，复杂条件选择留给 M2。

## B　需要恢复的架构边界

### B1　Language Adapter 与构图、链接、旧侧解析

[语言方案 B](11-config-and-consumers.md#L178)将语法、绑定和语言专有名称求解交给适配器，引擎拥有调度、身份分配和一致性检查。[局部句柄示例](13-source-contract.md#L102)说明了交接点。当前有提取和链接函数，但缺少这层契约。

| 现在谁依赖谁 | 后续变化会牵动什么 | 建议的最小验收 |
| --- | --- | --- |
| [build](../packages/engine/src/index.ts#L41) 直接调用 Babel 文件分析，[Module](../packages/engine/src/declarations.ts#L11) 持有可写的全局 Snapshot，按数组长度分配 ID | 增加按包分析或替换提取器，会同时影响调度、存储和身份分配 | 引擎接收带局部身份的声明、引用、请求、位置和诊断。语言实现不依赖最终表顺序 |
| [link](../packages/engine/src/link.ts#L142) 同时处理 ESM 出口、全局合边和插件调度 | 改变语言名称解析规则时会触及通用图流程 | ESM 的 default、star、类型空间和绑定解析由语言模块负责，引擎统一归并边和证据。既有循环、歧义、菱形和 A2 回归通过 |
| [Git 的旧侧定位](../packages/cli/src/git.ts#L65) 创建空快照再调用文件分析 | HEAD 与旧侧可能采用不同的语言选项与诊断策略 | 同一段源码经两条路径得到一致的声明和区间。Git 只提供版本、文件、差异及所需旧内容，定位复用同一语言能力 |

无需为了证明边界再实现一种语言。先让 Babel 适配器在没有 CLI、React 插件和真实快照存储的情况下，独立验证同一组局部语义。普通插件不应依赖 Babel NodePath。

### B2　类型声明要分三个层次核验

**被分析源码的类型。** [提取器](../packages/engine/src/declarations.ts#L122)为导出的 interface 和 type alias 记录 type 出口，未建立相应声明。实测 `export type Shape=typeof B` 按 Shape 查询为 `unknown-symbol`，按纯类型声明行查询为 `unknown-range`。M1 必须区分值、类型与仅加载，先修 A2，明确仅记录类型语法的边界。完整类型依赖和 TypeChecker 精度没有列为 M1 前提。

**DepFox 自身的类型。** [正式 schema](../packages/core/src/schema.ts#L16) 有 SymbolId、ImportId、ReferenceId 品牌，读视图也有只读类型。[原类型反例](experiments/coreContract.types.test.ts#L1) 导入实验文件，[工程 tsconfig](../tsconfig.json#L9) 只包含 packages 和 tests。实验通过不能证明正式代码具备同一组保证。

以下在严格模式下直接导入正式 `Snapshot`、`GraphReader` 等类型，用编译器 API 做内存检查。表中“接受”仅代表编译器允许构造，不代表每条都能通过运行时校验。

| 约束 | 编译结果 |
| --- | --- |
| 用 ImportId 查询出边、ReferenceId 赋给 SymbolId、修改只读引用、弹出只读符号、给 Fact 放回调 | 均按预期拒绝 |
| 把 ReferenceId 用作请求索引或出口步骤索引 | 接受。两处仍为无区分的 number |
| Reference 的 source 和 via 同为空、resolved 请求没有目标、linked 出口没有来源、出口既无本地名也无请求 | 均接受。构图中的暂态与可交付的终态共用宽泛类型 |

建议用可区分的记录状态表达最终保证，把编译期正反例放到正式包的检查范围。现有单目标实现缓存 via 与解析后的 source 有实际用途，可以保留，前提是二者一致。无需逐字段复制草案。

**安装用户的声明。** 见 C1。工作区能导入源码，不能证明 npm 用户能获得相同的类型与运行时入口。

### B3　Core 读写边界和传播规则

- [GraphReader](../packages/core/src/index.ts#L39) 从实现推导类型，公开整个 snapshot。[查询](../packages/query/src/index.ts#L84) 和[路径解释](../packages/query/src/impact.ts#L4) 按数组偏移直接取出口与引用。更换快照存储会牵动多个查询。建议按实际需求补充按 ID、区间与出口取证的只读方法，先迁移现有调用。不必引入第二套存储。
- `symbol(id)`、`binding(id)` 用非空断言，越界访问实际上返回 undefined。对外传入的句柄需核查所属快照和合法性，内部已经验证的遍历无需每跳再校验。补过期 ID 与跨快照误用的测试。
- [当前校验](../packages/core/src/validate.ts#L21)要求每个已链接值引用恰好支撑一条规则。现有单目标声明级传播可用，但[规则证据设计](20-core-contract.md#L93)允许同一引用支撑多条规则。应明确这是当前格式的限制。M1 先验证一对端点的多个直接使用点不丢失、扩大精度有说明，多成员与多 Target 规则另行演进。
- [成员识别](../packages/engine/src/analyze.ts#L14)仅为直接成员访问标记扩大。实测 Page 内 `const {amount}=model` 后渲染 amount，查询 model 命中页面但无扩大提示。先说明声明级近似，勿提前把完整的字段传播列入本期。

### B4　三个查询没有独立的执行边界

[设计](11-config-and-consumers.md#L82)允许同一 npm 包下有多个 Consumer。[CLI](../packages/cli/src/depfox.ts#L22) 对 `refs` 和 `impact` 都先调用 [query](../packages/query/src/index.ts#L69)，最后才取结果。Refs 为了列出间接使用者，可以复用可达性遍历。但目前它还无条件生成页面和完整代表路径。Impact 也构造了只用于 Refs 的绑定、转发和间接列表。Components 有单独函数，仍与前两者共用一个入口。

建议按 `consumers/refs`、`consumers/impact`、`consumers/components` 划分可独立调用的模块。共享定位、证据读取与必要的可达性计算，保持 Core 只读。**验收**时令未选择的页面路径生成器一经加载或调用就失败。Refs 仍应完成直接、转发与间接分类。另测新增业务 Consumer 可独立调用引用过滤函数，保持原始 ID 与位置。

### B5　插件协议由 React 路由实现反向定义

[Plugin 和 LinkContext](../packages/engine/src/routes.ts#L3) 与 React 路由放在一起，所有插件都要实现 `analyze(Tag)` 与 `link`。[Babel 提取器](../packages/engine/src/analyze.ts#L43) 向整个数组广播 JSX 摘要，[链接器](../packages/engine/src/link.ts#L160) 按顺序提供 `reference/addFact/report`。受控写入与基本顺序已有实现。[build](../packages/engine/src/index.ts#L41) 里的 plan、resolve 是普通内部调用，插件不能订阅。没有初始化与冻结订阅、读取前访问控制、解析介入、只读完成通知和释放机制。

建议按[生命周期设计](10-lifecycle-and-language.md#L25)分离引擎调度与语言事件。M1 至少让只订阅链接的插件无需理解 JSX，按构图任务隔离状态，说明异常归属并保证结束时释放。**验收**应覆盖插件为零、一个和多个时的文件提取次数、回调顺序、重复实例、失败与跨任务隔离。已有[顺序测试](../packages/engine/src/engine.test.ts#L29)只覆盖其中一部分。完整的多插件重写与冲突矩阵 R12 仍归 M2。

**任务隔离实测**　将同一个 `reactRoutes()` 实例传给两次订单样例构图，挂载数从 2 变成 4。[实例闭包](../packages/engine/src/routes.ts#L20)保留了上次的 mounts。单次传入两个同 ID 实例也能生成 8 条事实且无冲突诊断。默认 CLI 每次新建实例，所以常规回归没有暴露这一点。验收应覆盖[跨任务复用和失败清理](12-usage-and-upgrades.md#L121)。

**事实解释实测**　只把同一插件的 ID 改为 `company@1`，四条事实仍在，但 [Components](../packages/query/src/index.ts#L146) 找不到订单页，[Impact](../packages/query/src/impact.ts#L33) 也不再按挂载截断。两处都写死生产者 ID。应明确事实类型、版本、生产实例与解释器的对应方式。已声明兼容的生产者可共享解释器，未知版本给出明确诊断。不能仅凭同名数据就盲目信任。

### B6　Provider、Plugin、Consumer 缺少共同的实例管理

[扩展约定](11-config-and-consumers.md#L84)要求三类扩展分别定义输入和职责，共享注册、查找、冲突诊断与释放。当前 Git 是 [CLI 内部函数](../packages/cli/src/git.ts#L133)，生产入口同时[导入 Git 与引擎](../packages/cli/src/producer.ts#L1)，查询名由 CLI 分支决定。现有离线入口已成功隔离生产代码，未证明不同查询可以独立选装。

**验收**应能注册一个只提供归一化变更的内存 Provider，复用同一 Impact 入口。验证同角色重名能报告双方来源、不同角色可同名、未选实现不加载、失败后释放已创建的实例。保持 Core 不反向调用具体 Consumer。

## C　交付范围和验收证据

### C1　安装包缺少 Node API 与 TypeScript 声明

已核对本地 `.depfox/depfox-0.1.0-alpha.0.tgz` 的文件清单，只有 package.json、dist/depfox.js 和 dist/producer.js。[构建脚本](../scripts/build.mjs#L3)只打包两个入口，[清单](../packages/cli/package.json#L4)只提供 bin。[私有 query 包](../packages/query/package.json#L1)导出的是工作区 TS 源文件。安装用户目前不能按[复用示例](11-config-and-consumers.md#L106)导入 `depfox` 和 `depfox/consumers/refs`，也没有对应的 `.d.ts`。

[单包提供 CLI 和 Node API](README.md#L101)属于建议的工程边界。建议 M1 至少验证一个只读 Node 入口和三个 Consumer 的可调用边界。若本期仅承诺 CLI，应明确 SDK 仍待交付。**复验**在空目录安装 tgz，编译用户侧 TypeScript 的正反例，通过包名导入并运行离线引用过滤。验证不需要 workspace 源码、路径别名、Babel 或业务依赖。

### C2　多来源汇合会重复计算，需要对照数据

[impact](../packages/query/src/impact.ts#L67)对去重后的每个根分别遍历，保留每个来源的队列，然后合并。用 graph-cycles 的 left 和 right 联合查询，实测 5 个不同符号、8 个累计状态、10 次边访问、2 条代表路径。两条路径保留了两个来源，这是正确行为。共享后缀被重复展开。

[第 23 篇](23-impact-propagation.md#L7)验证过同状态展开一次、另存一跳归因的方案。当前[热点回归](../tests/integration/matrix.test.ts#L95)主要验证单根，不足以判断多来源汇合成本。建议固定相同的下游子图，分别改变来源数、路径输出量和无关文件数。先比较页面集合与逐来源归因，再记录唯一状态、实际展开、边访问、路径生成耗时和峰值内存。此次未做性能基准，不能由样例推断生产性能或强制更换算法。

### C3　现有测试的证明范围

| 已有依据 | 缺少的验收 |
| --- | --- |
| [工程检查](../tests/integration/engineering.test.ts#L33)验证 Core 的依赖方向、离线入口不含生产模块 | 补未选 Consumer、Provider 的加载和调用检查，验证真实安装入口与声明可用 |
| [R15–R18](../tests/integration/matrix.test.ts#L57) 已查路径分隔符、文件目标、类型导入标记和兄弟值 | [样例](../samples/usage-kinds/pages.tsx#L1) 两种路径分别导入不同值。再让两者导入同一个值，核对同一来源 ID 和两个独立引用。在原生 POSIX 环境补跑。A2 的同名类型冲突也需单测 |
| [工作区回归](../tests/integration/workspace.test.ts#L79) 已查已知入口、限定范围、版本错配、旧函数和历史缺失 | 补 A3、A6、A7，尤其是联合查询、混合删除及未跟踪输入 |
| [固定真实项目](24-m1-validation.md#L9) 已走读注册页与共享预览路径，安装包可离线运行 | 预期由开发 Agent 标注，未获业务维护者复核。保留未知范围，增加动态路径和同名非路由对照。现有 alpha 对应工作区快照，尚无独立候选提交 |

**不追加到 M1 的内容**　[原分期](16-milestones.md#L60)把复杂插件协作、嵌套路由、条件入口和旧快照关系扩展放在 M2，把完整成员语义、多 Target 精度和公开插件 API 定型留给后续。当前要先保证未支持的写法有诊断，不能把“以后再支持”当作当下返回确定零命中的依据。

## 最短复现与收尾条件

在工作区已安装依赖的情况下，将下面的 JavaScript 从标准输入传给 `node --permission --allow-fs-read=. --experimental-transform-types --input-type=module`。此段已在仓库根目录实测，无文件写入。它复现 A1、A3 和 B5，直接使用生产模块，未启动 CLI。

```js
import { build, reactRoutes } from './packages/engine/src/index.ts'
import { open } from './packages/core/src/index.ts'
import { query } from './packages/query/src/index.ts'

const routes = reactRoutes()
for (const n of [1, 2]) {
  const { snapshot } = build('samples/react-orders', ['.'], null, [routes])
  const { impact } = query(open(snapshot), [{ file: 'src/routes.tsx', line: 4, end: 4 }])
  console.log(n, snapshot.facts.filter(f => f.kind === 'web.mount').length,
    impact.status, impact.pages)
}

const { snapshot } = build('samples/workspace-ui', ['apps/admin', 'packages/ui'])
const { impact } = query(open(snapshot), [
  { file: 'packages/ui/Button.tsx', name: 'Button' },
  { file: 'apps/shop/app.tsx', name: 'Catalog' },
])
console.log(impact.status, impact.pages, impact.diagnostics.map(d => d.code))
```

本次依次打印 `1 2 zero []`、`2 4 zero []`、`out-of-scope [ '/orders' ] [ 'outside-snapshot' ]`。这是原问题的记录，不能作为修复后的正确期望。

建议按以下顺序复验。

1. 把 A1–A5 固定成最小失败用例。为 A6、A7 建立 Git 与 workspace 对照。每项同时核对命中、排除、未知及直接证据。
2. 按最早丢失证据的位置修复。先核对 B1–B3 的声明、位置与快照保证，再用 B4–B6 分离执行与实例寿命。目录迁移本身不足以关闭问题。
3. 复跑包内、CLI、隔离重放、固定真实项目和安装包验证。将 C1 的交付范围、C2 的实测结果、C3 的跨平台与复核状态分别记录。保留验收证据后再由维护者判定里程碑。
