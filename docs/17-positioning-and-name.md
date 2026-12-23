# DepFox 产品定位与命名

[返回设计索引](README.md) · [项目首页](../README.md) · [上轮竞品调研](07-community-landscape.md) · [里程碑](16-milestones.md)

## 命名决定

项目正式命名为 **DepFox**，技术定位为 **Code Dependency Intelligence Engine**。Dep 取自 Dependency，Fox 让人联想到追踪线索。短名称方便口头推荐和搜索，也为影响面之外的查询保留空间。

| 场合 | 写法 |
| --- | --- |
| 项目名称 | DepFox |
| 项目目录与 CLI 示例 | `depfox` |
| 工作区和包级配置示例 | `depfox.config.ts` |
| 查询示例 | `depfox impact`、`depfox refs`、`depfox components` |
| 本地试用包 | `depfox` 统一提供 CLI 和 Node.js API，内部包可独立开发和测试 |

当前命令以[使用指南](usage.md)为准。配置文件名是设计示例。发布前仍需确认 npm 包名可用性和实际发布清单。文档中的 `impact-analysis` 指[第三方 npm 工具](19-impact-analysis-review.md)，保留其实验脚本和结果文件的原名。

## 产品定位

> **DepFox — Code Dependency Intelligence Engine**
>
> *Analyze once. Explore anywhere.*

DepFox 面向开发者、CI 和 Agent，通过语言适配器和业务插件把源码分析成可离线查询的关系快照。Impact、Refs、页面与组件清单、业务自定义查询共用这份数据。用户不提供任何变更也能查询。

前端是第一个验证场景。现在可以从一个 TS 函数追到 React 页面。将来接入另一种语言时，适配器负责该语言的声明、作用域、绑定和链接规则，框架插件识别业务入口。已有证据足够时复用快照与查询逻辑，避免要求每种语言都实现 ESM 或 React 的约定。

支持两种语言和打通两种语言之间的调用是两项独立能力。例如前端客户端与服务端处理函数同名，仍须有可核对的接口映射才能建立跨语言关系。首页按已验证范围列支持项。新增语言的排期与跨语言规则尚未确定。

首个演示从“改了一行代码，哪些页面需要回归”开始。M1 面向内部试用，展示时标明已经验证的项目、分析范围和限制。仓库公开与版本发布另行决定。

### 谁会在什么情况下打开它

| 使用者 | 要做的决定 | 第一次查询应该拿到什么 |
| --- | --- | --- |
| 业务开发、测试 | 改了金额格式，哪些页面要回归 | 命中页面与路径、一条代表链路、未解析和未纳入的范围 |
| 组件库维护者 | 下线 Button 旧入口，要改哪些业务代码 | 导出名、转发和别名、直接使用位置、间接依赖页面，分开呈现 |
| 前端平台团队 | 某次上线的 ERP 包含哪些页面、各自用了哪些组件 | 按部署选择 JSON，保留应用、目标、构建版本和静态证据 |
| Agent | 回归计划需要先读哪些代码 | 可分页的结果、来源行号、可信范围和缺口，按需获取解释 |

优先服务第一类用户。组件下线是同一张图的第二个入口。企业平台和 Agent 可以直接消费 JSON。仓库当前的依赖关系与某次部署的关系可能不同，部署方负责绑定实际生效版本。快照里的使用点不能证明线上真实访问量。

## 和第 07 篇相比，哪里需要改判断

原调研重点是变更影响、测试选择和插桩。现在要另外比较组件治理、页面依赖索引、可移交产物。下表复核了维护者公开文档、仓库或发布包说明，未在同一仓库横评。无 scope 的 npm 包 impact-analysis 已另做[源码和五轮 CLI 实测](19-impact-analysis-review.md)。

| 产品与证据 | 已公开的能力 | 我们要用样例检验什么 |
| --- | --- | --- |
| [Depic CLI](https://www.npmjs.com/package/@depic/cli/v/0.1.19) | 让 Agent 辅助选择目标，CLI 处理 diff、入口和包，输出影响报告 | 冻结快照后，能否改换组件和查询起点，继续查未写进原摘要的页面与位置 |
| [Dyffle](https://github.com/hansvertriest/dyff#vue-projects) · [npm 0.11.0](https://www.npmjs.com/package/dyffle/v/0.11.0) | Vue 与 NestJS 的符号引用图，关联变更、路由和测试，支持单符号查询 | 在 React 中验证同文件多个页面、路由包装和跨包别名的精度 |
| [ReactGraph](https://github.com/robinnayak/reactgraph) | React、Next.js、Expo 的页面、组件、Hook 和 API 图，导出 reactgraph.json，提供影响高亮 | 单纯输出页面关系 JSON 已有直接对照。重点比同一声明的两个出口、私有声明和实际使用行能否区分 |
| [Omlet](https://github.com/zeplin/omlet) · [React Scanner](https://github.com/moroshko/react-scanner) | Omlet 扫描后上传元数据，支持跨项目组件依赖和采用趋势。React Scanner 提取组件与 props 的 JSON | 使用同一份快照，分别回答直接渲染、属性传值、间接影响，以及仅导入未使用 |
| [Code Graph Indexer](https://github.com/Nishant-Chaudhary5338/mcp-code-indexer) · [GitNexus](https://github.com/abhigyanpatwari/GitNexus/blob/main/docs/mcp-reference.md) | 前者可查 TS/React 仓库的渲染、引用和影响。后者支持按 Git 改动查流程、影响和上下文 | 同一业务页面能否给人和 Agent 一致的路径、使用行、来源与排除依据 |
| [Reachmap](https://pypi.org/project/reachmap/) · [项目仓库](https://github.com/adithyakm13/reachmap) | 跨仓追踪变更到可测试入口，强调逐项证据和分析缺口 | 不能把“结果有依据”单独当成差异。用真实前端 monorepo 检验重导出、共享组件及不同构建目标 |

**最值得验证的组合**是让团队用自己的路由、状态库等约定生成同一份快照，后续人和 Agent 能直接追问影响与用法。面向用户先展示具体问题，内部的图、插件和数据结构放在第二层介绍。现阶段不主张比上述工具更准或更快。

### 怎样展示与验证能力

[Fox Market](../samples/showcase/commerce/) 串起跨应用回归、公共出口变更、直接引用与离线反查。首页展示用户要做的决定、结果和一条证据。完整 JSON 留给可复现的命令。`pnpm demo:render` 从 CLI 结果生成动画，[集成测试](../tests/integration/showcase.test.ts)独立核对预期和画面数据。

后续只有能解释新业务决策的能力才扩充这条故事线。例如成员分析可以用订单金额和订单状态做对照。解析边界和异常组合继续留在小样例中。[固定项目](28-m1-v3-acceptance.md)用于核对真实分支。演示项目只说明这些输入的行为，不能推断其他项目的覆盖率。

### 单应用最小示例

[订单页](usage.md)保留下面这组独立验证，方便第一次使用 CLI 的人逐步检查。

1. 业务项目未安装自己的依赖。CI 用工具和路由插件分析一次，将 JSON 交给另一个只有查询工具的目录。
2. 从 Button 的实现行找回归范围。应看到经 InternalButton 到 /order 的链路，排除同文件内只使用其他组件的 /audit。
3. 换一个问题，查 Button 的真实使用位置。应定位到 InternalButton 中的 JSX，OrderPage 显示为间接影响。只导入未使用的文件单列。
4. 仅用同一份 JSON 从 /order 反查直接组件。再引入缺失依赖作为对照，结果需明确指出无法确认的部分。

M1 用真实项目的分支变更核对直接引用和页面归属，再用只改共享包的样例验证跨应用传播。M2 扩展路由和包解析场景。M3 加入相同代码在 Web 与 H5 绑定不同实现的对照。只有在真实项目中验证过的能力才适合对外宣传。

## 技术描述筛选记录

早期采用 Frontend Dependency Analysis，突出首个落地场景。随着长期目标明确为多语言复用，项目简介改为 Code Dependency Intelligence Engine，具体语言和框架写在支持范围中。下表保留早期取舍。

| 写法 | 适合的用途 | 取舍 |
| --- | --- | --- |
| Dependency Analysis | 技术类别与检索词 | 容易让人联想到包依赖管理，单独用作项目名辨识度较低 |
| Frontend Code Analysis | 文档标题、GitHub 简介和检索词 | 准确覆盖静态分析与多种查询，读者不需要理解新术语，品牌辨识度一般 |
| Frontend Analysis Kit | 若希望突出可组合的 CLI、插件和 Consumer，可作为开源项目名 | 能容纳影响面以外的业务用途，需用首页示例说明开箱即用的 CLI |
| Source Analysis | 希望完全淡化前端限制时的宽泛描述 | 容易被理解成通用代码检查器，首版很难从名称看出 React 业务价值 |

调研时，[frontend-analysis](https://registry.npmjs.org/frontend-analysis/latest) 已有 2.0.0，简介同样为前端代码依赖分析。`frontend-code-analysis`、`frontend-analysis-kit` 和 `source-analysis` 的无 scope npm 元数据请求均返回 404，仅说明当时未见公开包。

## 上轮名称筛选记录

| 候选 | 判断 | 核查依据与取舍 |
| --- | --- | --- |
| **PageReach** | 不再作为工作名 | 适合描述页面可达性查询，难以代表符号引用、组件盘点和通用分析产物 |
| **ViewReach** | 暂不优先 | 可覆盖页面之外的视图，但容易联想到曝光统计，且有[同名业务](https://www.shanbhogueventures.com/) |
| **Impact Analysis** | 保留作检索词和能力名 | [npm 同名包](https://registry.npmjs.org/impact-analysis/latest) 查询时为 2.0.8，已在 JS/TS 与前端代码影响分析领域。单纯增加连字符不能解决混淆 |
| **Reachmap / FrontScope / PageRipple** | 建议排除 | 已有[相近领域的 Reachmap](https://pypi.org/project/reachmap/)、[前端学习平台 FrontScope](https://www.frontscope.dev/about/) 和[网页监测工具 PageRipple](https://www.tinylaunch.com/launch/32277-pageripple) |

本次查询时，npm 公共注册表对 `pagereach`、`page-reach`、`@pagereach/cli` 和 `@pagereach/core` 的包元数据请求均返回 404。GitHub 公开仓库按 `pagereach in:name` 搜索返回 0。另用已存在的 `impact-analysis` 验证同一注册表能正常返回元数据。上述结果只代表查询时可见记录，不证明能注册或持有对应 scope。未核验商标、域名或组织归属。
