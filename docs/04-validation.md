# 语法矩阵与回归设计

[返回设计索引](README.md) · 下列均为计划中的验证项，当前没有已通过的实现用例。编号用于将来关联测试、问题和性能记录。

## 1. Import / Export 矩阵

每例都应断言解析记录、符号身份、直接使用位置、跨文件传播和不得命中的兄弟导出。解析成功不代表链接成功。暂不支持的形式也要断言诊断位置及原因。

| 编号 | 写法 | 关键断言 |
| --- | --- | --- |
| I01 | import { foo } from './a' | 同名绑定、导入未用与实际使用分离 |
| I02 | import { foo as f } from './a' | 本地 f 指向来源 foo，局部同名遮蔽不串联 |
| I03 | import F from './a' | default 与本地名称无关 |
| I04 | import F, { x as y } from './a' | 两个槽位独立传播 |
| I05 | import * as ns from './a' | ns.a、ns['b']、动态 key、整体消费分别处理 |
| I06 | import F, * as ns from './a' | 默认与命名空间同存 |
| I07 | import './init'、import {} from './init' | 执行关系，无虚构值引用 |
| I08 | import type { T }、import { type T, v } | 整句与内联类型、类型和值同名、运行时策略按编译配置区分 |
| I09 | import('./a') | await、then、解构、访问 default、React.lazy |
| I10 | import(路径模板或变量) | 静态可枚举候选与未解析诊断 |
| I11 | import data from './a.json' with { type: 'json' } | 属性保留，资源处理交给解析器或插件 |
| I12 | import { 'x-y' as x } from './a' | 字符串导出名保留准确身份 |
| E01 | export const a = 1, b = 2 | 同一行不同声明、解构、多绑定 |
| E02 | export function f() {}、export class C {} | 函数、类、异步函数、生成器 |
| E03 | export { x, y as z } | 本地名称、别名、同一声明多出口 |
| E04 | export default x、export { x as default } | 两种来源语法分别记录，考虑后续重新赋值 |
| E05 | export default function() {}、export default class {} | 匿名身份稳定，另测具名形式 |
| E06 | export default createModel({...}) | 表达式、箭头函数、对象、包装调用 |
| E07 | export { x, y as z } from './a' | 转发本身不算调用 |
| E08 | export { default as Foo }、export { default }、export { x as default }，均 from './a' | 三种默认槽位映射 |
| E09 | export * from './a' | 不透传 default，测试多层、菱形、循环和歧义 |
| E10 | export * as utils from './a' | 命名空间再解构、二次转发 |
| E11 | export type { T }、export { type T, v }、export type * from './a' | 类型关系单独可查 |
| E12 | export {}、export { x as 'x-y' } | 空导出、字符串导出名 |
| C01 | require('./a')、解构、链式属性访问 | 静态来源与动态参数分开，局部名为 require 的函数不误判 |
| C02 | module.exports = value、module.exports.x = x、exports.x = x | 别名断开、覆盖顺序、条件赋值 |
| C03 | import x = require('./a')、export = x | TypeScript 模块语法与互操作配置 |
| C04 | ESM 与 CommonJS 混合 | 无法证明的 synthetic default 互操作给出条件或诊断 |

组合回归优先覆盖 barrel 的显式导出覆盖星号、同源多路径去重、不同来源同名冲突、转发环有出口和无出口、namespace 动态访问。语法可对照 [MDN export](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/export)。后续随 Babel 插件范围补齐新语法与项目私有转换。

## 2. 测试层次

| 层次 | 责任 | 失败应定位到 |
| --- | --- | --- |
| 每个 package 的单测 | Binding、路径映射、索引、解析器、Diff 读取、插件调度 | 哪条规则错误 |
| 根目录 samples/ + 集成测试 | 使用真正的工程目录、导入关系、Git 变更和 CLI 输出 | 哪个跨模块契约断裂 |
| 固定版本真实项目 | 项目特殊写法、耗时、内存、误报漏报和覆盖缺口 | 哪种实践尚未建模或出现退化 |

建议目录，仅示意，不在本轮生成脚手架。

按[工程约定](18-engineering-and-release.md)分阶段增加样例。测试驱动受项目代码规则约束，样例输入保留需要验证的原始写法与行号。发布前对实际打包的 alpha 做集成回归。

```text
samples/
  workspace-react/
    package.json
    packages/ui/
    packages/service/
    apps/shop/
    cases/
      change-user-name/
        change.patch
        expected.json
      remove-button/
        change.patch
        expected.json
  custom-model/
  side-effects/
  real-world/
tests/integration/
```

集成测试将样例复制到临时目录，建立受控 Git 基线并应用 patch，使用真实 CLI 构图、查询、校验。原始样例不被修改。真实项目记录来源、固定提交、复现方式、样例范围与人工标注依据。隔离目标项目 node_modules 和上级隐式依赖，保留 CLI 自己的依赖。样例可以有构建配置，不要求先运行目标项目。

## 3. 首批业务回归

| 编号 | 输入 | 必须命中 | 必须排除或报告 |
| --- | --- | --- | --- |
| R01 | Button → InternalButton → Page 和 Preview | 一处 JSX、两个导出 | refs 不重复，不把 Page 记为直接使用 |
| R02 | 只有未导出的本地组件使用 Button | 保留真实 JSX 位置 | 不虚构可达页面 |
| R03 | @xx/yy 子路径 → barrel → alias → 页面 | 正确桥接到 workspace 源声明 | 不串同名包，未构建入口有诊断 |
| R04 | service.user.name 经展开、重命名 | 读取 name 和 displayName 的页面 | 只读 age、常量覆盖 name、rest 已排除 name 的页面 |
| R05 | 动态 key、整体序列化、对象键集合 | 潜在项、整体消费、键增删 | 仅值变化不自动影响纯键集合 |
| R06 | 修改 Hook 返回成员 label | 只消费 label 的调用点 | 单读 age 的调用点，未知副作用另列 |
| R07 | 基类方法变化，经 this、getter、super 访问 | 已知继承和 super 调用 | 完全覆盖且不调父实现的子类方法 |
| R08 | handler 改名为 onIncrease，写 count，派生 total | 操作入口和订阅 total 页面 | 只读 theme 的页面，订阅者不算直接调用 |
| R09 | 顶层注册、裸导入、未知副作用 | 三种策略各自的主集合和诊断 | 不为无关导出伪造值写入 |
| R10 | 删除函数体一行、整段函数、路由、文件改名 | 旧归属、删除风险、路由变化 | 不误命中下一行函数，不隐瞒缺失旧关系 |
| R11 | 嵌套路由、Layout、同组件多路径、自定义路由插件 | 页面去重、入口完整、布局子路由 | 单个路径变更不升级成所有别名页面实现变化 |
| R12 | 多插件顺序重写 resolve、重复 Fact、异常 | 顺序轨迹、事实依据、异常位置 | 不受文件处理先后影响，不静默吞错 |
| R13 | 多变更起点共同到达、不同成员再次到达同节点 | 各自可解释的影响和去重汇总 | 不因首次访问丢路径，不因环无限扩散 |
| R14 | Agent 摘要、分页、指定证据展开 | 结果与完整查询一致，证据可复查 | 截断、分析缺口、零结果、图过期不得混淆 |
| R15 | 移除源码后加载快照，按私有顶层变量和行号查询 | 结果与构图时一致，同行两处 JSX 有两个 ReferenceId | 不重读源码，不合并同行多处引用 |
| R16 | 对同一文件的 amount 和 date 分别做单行修改 | 两轮只命中各自消费者，能查到具体使用行 | 类型导入和未使用导入不计入普通值传播 |
| R17 | 先产出快照 A，新增 Late 的使用后重新分析得到 B | B 命中 Late，A 仍保留旧结果 | 不得仅因可读取旧 JSON 就在分析当前代码时直接返回 A |
| R18 | 同一文件分别用 ./lib 和 ./lib/index 导入 | 在指向相同入口的样例中，两种写法均链接同一声明。Windows 与 POSIX 分别验证 | 不能因路径分隔符不同漏掉消费者 |

R16–R18 来自[第三方 CLI 对照](19-impact-analysis-review.md)。第三方的输出只用于复现实验。本项目的期望按上表人工判定。

断言应分别包含预期命中、预期排除、预期潜在项、诊断、直接引用次数和代表证据。完整标注的小样例比较整个结果集合，避免只断言几个正例。真实项目未标注部分不能计入准确率。预期改动需要写清语义变化，不能自动把本轮输出替换成正确答案。

## 性能实验

先证实消除了旧热点，再决定具体的图结构。规模由小到大，分别记录逻辑节点、实际边、路径规则、引用点、队列状态和历史实现所说的“变量计算次数”。

| 负载 | 控制变量 | 重点观察 |
| --- | --- | --- |
| 稀疏跨包链 | 固定命中链，扩大无关包数量 | 查询阶段扫描的下游文件数应为零，实际访问边数不随无关包增长 |
| 热门 UI / barrel | 增加使用者和兄弟导出 | 真实扇出与无关候选的比例，字段索引是否有价值 |
| 菱形 DAG、循环 re-export | 路径数远高于唯一节点数 | 不枚举全路径，队列可收敛，代表路径稳定 |
| 私有汇合点 | m 个输入、n 个导出 | 压缩是否形成 m × n，规则共享前后峰值 |
| 多变更同源 | 增加重复、重叠起点 | 联合查询与逐一查询的结果一致，保留来源 |
| 复杂成员 | 多层展开、动态键、递归包装 | 状态量、规则检查数、扩大精度范围的次数 |
| 真实 Monorepo | 固定提交及相同变更 | 无目标依赖情况下跨包解析比例、冷构图与连续查询开销 |

建议在同一环境比较逐模块扫描基准、仅出边索引、双向索引和紧凑数组布局。基准使用同一批逻辑关系，若旧实现不可获得，要注明为模拟对照。先核对结果一致，再比较成本。

- **构图**记录解析、压缩、链接、冻结各阶段耗时、并发度、峰值 RSS、heap、外部数组内存、冻结后驻留和持久化体积。避免把有包含关系的指标相加。
- **查询**分开记录起点定位与传播。记录冷查询、重复查询中位数及高分位、实际访问的状态数、边数、规则检查次数、证据输出体积。统计源码读取与解析器调用，断言离线定位和传播两项均为零。
- **质量**对标注集合分别统计误报和漏报，另列未知、超预算、未解析依赖与策略排除项。性能收益不能来自丢弃传播关系。
- **复现**保留 Node 版本、硬件、样例规模、提交、配置及命令。[首轮索引实验](21-symbol-filter.md)只覆盖合成关系与热点遍历。端到端预算等真实项目实测后再定。
