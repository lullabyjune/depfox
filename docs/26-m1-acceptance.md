# M1 缺口修复与 alpha.1 验收

[当前状态](STATUS.md) · [里程碑](16-milestones.md) · [原复核清单](25-m1-architecture-audit.md) · [性能对照](27-consumer-measurement.md) · 2026-12-21

> **历史记录**　alpha.1 当时的用例未识别默认绑定冲突、来源行漏报、错误分支基线等问题。原结论仅描述当时的运行。当前验收以 [v3 复验](28-m1-v3-acceptance.md)为准，包含原复审编号、补测、剩余缺口与迁移。

**Windows 本机范围通过。R18 原生 POSIX 仍未完成。** 此次为内部试用候选，基于 `9fffe5e` 上的工作区内容，无独立发布提交，未对外发布。维护者决定里程碑验收和发布时点。

## 如何复验

Windows x64，Intel Core Ultra 7 265K，Node 22.22.3，pnpm 11.25.0。RealWorld 需要[固定提交的干净副本](24-m1-validation.md#复现)，默认在 `.realworld`，也可设 `DEPFOX_REALWORLD`。无需在被分析项目中安装依赖。

```powershell
pnpm install --frozen-lockfile
pnpm check
pnpm realworld
pwsh -NoProfile -File scripts/verify-alpha.ps1
node --import tsx tests/performance/consumers.ts
```

| 运行 | 最终结果 |
| --- | --- |
| 锁定安装、TypeScript、ESLint、Prettier、构建 | 通过，包含正式模型的[类型反例](../packages/core/src/contracts.types.ts) |
| 包内与集成 | 39 项包内、42 项集成通过，零失败、零跳过 |
| 固定项目 | 原始对照与动态路由负例共 2 项通过 |
| [安装包验证](../scripts/verify-alpha.ps1) | 空目录离线安装、无运行时 npm 依赖，严格 NodeNext 编译通过。安装版构图、受限进程 SDK 查询通过。设置 DEPFOX_CLI 后 42 项集成、2 项 RealWorld 全过 |
| 手工抽查 | 直接运行安装后的 `depfox.cmd`。Button 第 2 行和路由第 4 行都只命中 /order。Refs 的直接使用者与页面的直接组件均为 InternalButton。旧版图被拒绝并提示按 v2 重建 |

本地文件 `.depfox/depfox-0.1.0-alpha.1.tgz` 共 1,321,198 字节。SHA-256 为 `28E1225FF90C979BDFD5A1042310A18CBF23CFE88A12964A8417EE7E1D46A2EE`。脚本在临时目录保留独立副本，安装时禁用脚本和网络。集成套件含源码级架构检查，使用 CLI 的用例切换到安装包。另有[独立的用户代码](../samples/installed-sdk/)通过包名导入，编译时不依赖工作区路径别名。离线 CLI 的进程只拿到所选 Consumer、查询入口、快照与必要的变更文件，不允许启动 Git 或读取业务源码。

## 原问题逐项核对

| 项目 | 验证依据与结论 |
| --- | --- |
| A1 变化定位 | [语言回归](../tests/integration/language.test.ts)与[查询回归](../tests/integration/consumers.test.ts)覆盖写入锚点、公共出口与具体挂载。路由修改不连带同文件其他页面。出口查询限制首跳，未决出口给出诊断 |
| A2 语言身份 | 同名类型与本地 JSX 值分别处理，纯类型转发不生成运行时来源。私有声明和同名出口冲突时提示选择。星号分支语法错误保留未决，显式覆盖和同源汇合仍可确认。30 文件汇总用例保留 60 条真实链接 |
| A3 联合查询 | 每个输入保留状态、页面与诊断。已知页面和未知页面并存时返回 incomplete。部分范围外也返回 incomplete，全部范围外才返回 out-of-scope |
| A4 注册与路径 | 区分 web.registration 和 web.mount。路径不确定时仍保留注册引用并阻断该次传播。普通引用继续传播。覆盖本地同名 Route、属性覆盖顺序和 RealWorld 动态路径 |
| A5 快照 | [一致性反例](../tests/integration/codec.test.ts)分别走 open 和 parse。检查链接、类型空间、出口步骤与规则依据，拒绝沿用旧身份的路由改写。按对象键排序、保留数组顺序，排除 snapshotId 本身后计算 SHA-256。该标识校验内容一致性，不证明作者身份 |
| A6 Git | [临时 Git 仓库](../tests/integration/workspace.test.ts)验证混合删除、纯删除、文件改名、旧文件解析失败与忽略文件。旧侧按 mergeBase 取源码，history 记录旧区间、声明范围、匹配原因与存活符号。普通替换保留新区间。扫描前后检查 HEAD，核对实际读取的源码与清单的 Git blob。归属不确定时 revision 为 null，禁止提交级 Diff |
| A7 包根 | 校验 package.json workspaces 或 pnpm-workspace.yaml 的成员资格，记录 packageRoot 与 entryField。未证明成员、同名歧义、仅子路径导出和缺少入口均保留未决请求与原因。移除入口时保留行号。DepFox 自身跨包查询作为正例 |
| B1 适配器 | [通用语言契约](../packages/core/src/language.ts)使用文件局部摘要。Babel 提取、ESM 名称解析在 language-javascript。Engine 分配全局 ID 和合边。Git 注入旧侧定位器，复用同一个语言实现 |
| B2 类型 | type alias 与 interface 保留声明。五类表 ID 分开，草稿与最终状态分开，公开只读类型。安装后对 ID 混用、缺少目标和修改只读表做负向编译 |
| B3 读写与精度 | [GraphReader](../packages/core/src/reader.ts)提供按 ID、区间、出口、导入和证据的访问。拒绝过期句柄、越界与跨图误用。同一端点多个使用点保留全部规则。成员与解构标出声明级扩大 |
| B4 Consumer | [三个包](../packages/consumers/)独立调用。query 只放共享定位、遍历与证据函数。Refs 无需生成 Impact 路径。SDK 业务 Consumer 直接复用 findReferences，保持原引用 ID |
| B5 生命周期 | [单测](../packages/engine/src/lifecycle.test.ts)验证 0、1、20 个订阅者均每个文件提取一次，复用路由插件不串状态。覆盖读前阻断、重写顺序、去重、延迟调用、失败清理、图冻结、受控写入和未选工厂 |
| B6 共同注册 | [Registry](../packages/core/src/registry.ts)按任务、角色隔离，报告重名双方来源。内存 Provider 与 Git 使用同一 Impact 入口，结果一致。[业务扩展](../tests/integration/extensions.test.ts)验证替代路由生产者、异步失败后的释放 |
| C1 安装包 | 单包包含 CLI、只读入口、构图入口和三个 Consumer 子路径及声明。构建时跟随公开类型依赖，隔离编译验证引用完整 |
| C2 性能 | [合成对照](27-consumer-measurement.md)先比较逐来源路径和引用 ID。32 个来源、16 个挂载下，累计展开 4,160 次降为 161 次，保留 512 条解释。路径生成成本仍在 |
| C3 验收 | Windows 已跑 R01、R02、R03 包根、R10 函数内删除和历史缺口、R13 循环与汇合、R15–R17、R18 同值双入口。原生 POSIX 见下文 |

## 代表结果与指标

- [订单](../tests/integration/orders.test.ts)的代表路径为 Button → InternalButton → OrderPage。排除 AuditPage、仅导入和属性传值造成的直接渲染误判。
- [跨应用](../samples/workspace-ui/expected.json)仅修改 Button 就命中 /orders 和 /shop，排除 /badge。Git、行、符号和离线重放一致。
- [RealWorld](../samples/real-world/expected.json) 的 `2b4c04c..cde269d` 只改 Register.js 第 99 行，经第 113 行包装和 App.js 第 61 行挂载只命中 /register。8 条其他路径均排除。共享 ArticlePreview 命中首页和两条个人页。只把 /register 改成动态表达式，已知页面为空，留下注册引用和 unknown-route，没有误报外层首页。
- 真实项目仍有三个 unresolved-import，位置在 articleList.js 第 11、12 行和 common.js 第 14 行。保留已知命中，整体为 incomplete。预期由开发者走读标注，未经上游维护者复核。未标注部分不计入准确率。

工作区和安装版生成相同的快照 `cf27c3fee55629b363c852cd55f4ab0b15464e8739bf7c0c38a69107b9f8fffa`。共 38 文件、141 符号、373 引用、226 边，JSON 173,595 字节。以下为单次观测，峰值是所在进程至该阶段结束时的最大 RSS，不能按列相加。构图总时长含版本核查、规划和快照校验，查询含按需加载。

| 入口 | 构图 ms / KiB | 其中提取 / Link ms | 写入 ms / KiB | 重读 ms / KiB | 查询 ms / KiB |
| --- | --- | --- | --- | --- | --- |
| 工作区 | 348.16 / 116284 | 84.45 / 3.64 | 1.56 / 116540 | 31.04 / 63820 | 21.57 / 71468 |
| 安装版 | 327.51 / 113844 | 73.94 / 3.76 | 1.45 / 114256 | 30.25 / 61948 | 20.39 / 69508 |

## 从 alpha.0 迁移

1. 安装新归档，使用新输出路径重跑 `depfox build`，需要重放时重跑 `depfox diff`。v1 缺少定位与规则证据，读取会直接提示重建。保留原文件可使用对应旧版复查。
2. 旧工作区的统一 query 调用迁至 `depfox/consumers/refs`、`depfox/consumers/impact` 或 `depfox/consumers/components`。只读快照使用 `depfox` 的 parse 或 open。程序化构图使用 `depfox/build`。重名选择器可以明确指定 --declaration 或 --export。
3. 旧插件的顶层 analyze、link 方法改为在 setup 内通过 on.analyze、on.link 订阅。每次 setup 创建任务状态，通过 on.dispose 释放。可用数组传入已启用插件，也可用 available 与 enabled 按名称选工厂。订阅和写入仅在对应回调内有效。插件为受信任的同步代码。alpha 阶段接口可以演进，发生变更时随版本提供迁移说明。

构图依次执行 setup、plan、收集、link、graphReady，退出时执行 dispose。plan 在调用方范围内排除路径。收集阶段 access 先于读取，analyze 共享语言提取并可提交静态请求，resolve 依次改写或终止请求，最终目标必须已获准。link 只通过受控接口补事实、虚拟符号和有直接证据的边。graphReady 只接收只读图。见[实际插件样例](../samples/installed-sdk/build.mts)。

## 待补证与分期

**R18 原生 POSIX 未完成。** 在原生 Linux 或 macOS 运行 `pnpm install --frozen-lockfile && pnpm check`，核对同一声明通过目录与显式 index 命中两个独立引用。Windows 上的路径用例不能替代这次运行。

按[里程碑](16-milestones.md)保留单一 default 目标，类型按语法识别，成员按声明级扩大。复杂条件和子路径、完整历史消费者、嵌套路由与多插件冲突矩阵属于后续范围。
