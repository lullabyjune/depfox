# M1 v3 复验与 alpha.2 迁移

[开发状态](STATUS.md) · [里程碑](16-milestones.md) · [测试清单](04-validation.md) · [架构审计](25-m1-architecture-audit.md) · [alpha.1 历史](26-m1-acceptance.md) · 2026-12-23

**Windows 本机验收通过。R18 原生 POSIX 未验证。** 维护者批准的 M1 范围保留单一 default 目标。真实项目的正反例经过源码核对，尚无上游业务方确认。此次为本地试用候选，未公开发布。

## 复现与产物

基于 `9fffe5e` 的工作区，未另建发布提交。Windows x64、Intel Core Ultra 7 265K、Node 22.22.3、pnpm 11.25.0。准备 [RealWorld 固定副本](24-m1-validation.md#复现)，默认 `.realworld` 或指定 `DEPFOX_REALWORLD`。不安装被分析项目的依赖。工作区回归开始前清空 `DEPFOX_CLI` 和 `DEPFOX_MATRIX_CASE`。

```powershell
pnpm install --frozen-lockfile
pnpm check
pnpm realworld
pnpm test:mutations
node --import tsx tests/performance/consumers.ts
pwsh -NoProfile -File scripts/verify-alpha.ps1
```

[单包候选](../packages/cli/package.json)为 `depfox@0.1.0-alpha.2`。本地归档 `.depfox/depfox-0.1.0-alpha.2.tgz` 共 1,335,784 字节。SHA-256 为 `79C669982EC22D5BE21688CB01A92CF76AEBD0CA7864CF8DB3F92A17F704CDDC`。两次打包摘要一致。此前的 alpha.1 保留作对照。

| 检查 | 工作区 | 独立安装 |
| --- | --- | --- |
| 类型、风格和构建 | 锁定安装、TypeScript、ESLint、Prettier、构建通过 | 空目录离线安装，没有运行时 npm 依赖。三个 .mts 示例严格编译并执行 |
| 包内 | 49 / 49 | 包内测试针对工作区实现 |
| 集成 | 123 / 123 | 123 / 123。CLI 用安装版，源码边界检查仍使用仓库 |
| 行为 | 192 / 192 | 192 / 192 |
| ESM 矩阵 | 1,876 / 1,876 | 1,876 / 1,876 |
| 固定项目 | 2 / 2 | 2 / 2 |

检查各套件的退出码、TAP、清单和当次运行标记。零失败、跳过、取消和待办。工作区与安装版共享套件的标题清单一致，矩阵逐格记录完全相同。`.depfox/verification/{workspace,installed}/matrix.json` 保留选择器、预期、实测、原生对照或不适用原因。按 [工程验收顺序](18-engineering-and-release.md) 复跑。案例数量用于核对执行范围，同一场景在两个环境执行不重复计算质量指标。

## 原结论为何失效

alpha.1 的旧测试通过时，独立复审仍发现漏报和误报。旧候选在 X、Y 最初 1,440 格中有 83 格不符合预期。23 格把不同默认绑定误合并，12 格将字符串星号误作命名空间，48 格合法空名导致构图失败。将 Q 与 P 固化后，旧候选 44 项中失败 18 项。D 的 29 项失败 17 项。M 的 24 项全部通过，保留作对照。这几组可能涉及相同原因，不相加为缺陷数量。

三次变异分别让分支比较直接用目标分支顶点、逐输入错误继承并集、行号查询忽略星号。未变异版本通过，变异后 Q13、Q14、P01–03 与 P19 均在业务断言处失败。验证器另用删漏、重复、意外新增、替换标题检查四套清单，均被拒绝。对选定的空名用例强制不执行也被矩阵的执行集合校验拦下。

## 改动与外部预期

| 复审来源 | 已核对的表现与证据 |
| --- | --- |
| Q01、P15–16、L01–16、W | 替换恒真块写入命中 /dashboard。改捕获后的赋值或赋值依赖，仅影响仍读取活绑定的页面。未知分支提示不确定，局部遮蔽不连到同名顶层变量。[写入用例](../tests/behavior/writes.test.mjs) |
| S01–30、N01–10、X、Y、U、T | 比较真实绑定身份。共享捕获点可合并，分别捕获同一个值仍歧义。验证显式覆盖前后顺序、星号不传 default、环、空名、字面星号、缺文件和语法坏分支。[独立清单](../samples/esm-matrix/manifest.ts)与[观察标准](../tests/matrix/evidence.ts) |
| Q03、P01–14、P17–21、D、M、H01 | 改来源行命中两个槽的消费者。单项不串兄弟，出口编辑排除旁路。本地使用与再导出并存时都保留。同一行的显式转发不消失。替换命名槽与星号历史不足时留缺口。[逐行](../tests/behavior/ranges.test.mjs)与[真实 Git](../tests/behavior/edits.test.mjs) |
| Q02、Q13、R10 | 删除私有函数体内一行只命中 /home，避免串到同名公共出口。分叉提交只命中功能分支改动。验证历史不可读、改名、整段删除、忽略文件及提交身份。[分支对照](../tests/integration/workspace.test.ts) |
| Q04–06、V01–07 | 改标题与注册行命中 / 和 /orders，单改注册行只命中对应页面。别名只用于注册时阻断外溢，同一别名用作普通属性时仍影响外层。动态路径保留直接位置及 unknown-route。[路由与范围](../tests/integration/routes-scope.test.ts) |
| Q07、P22–30、L17–42、TS、NS | 接口计算键只留类型证据，运行时计算键参与传播。类型与同名本地值独立。命名空间未建模时保留默认兄弟值。动态、资源和互操作诊断定位到具体位置。[类型交叉](../tests/behavior/spaces.test.mjs)与[语法用例](../tests/integration/language-v3.test.ts) |
| Q08–09、F01–27 | 显式 JS、无后缀、目录、唯一包根、重名包、缺入口分别比较全量、缩小、排除和拒读。范围外源码不读取，不能换成 TS 兄弟或错误消除包歧义 |
| Q10–12、K01–05 | 传入完整 ReadSymbol 作为 Location 后能编译和执行。越界 ID、错误本地来源、错误捕获、跨范围来源、别名环、非初始化证据及旧版本均被拒绝。[受控写入](../samples/installed-sdk/evidence.mts)与[损坏快照](../tests/integration/codec.test.ts) |
| Q14、B01、R13 | 分开、部分汇合、完全汇合、环、重复、倒序、无使用、未知及范围外输入分别核验状态、解释和总集。单独查询作为附加对照。[部分汇合](../tests/behavior/batches.test.mjs) |
| A1–A7、B1–B6、C1–C3 | [原复核逐项依据](26-m1-acceptance.md#原问题逐项核对)保留，原集成标题 IT01–42 全部重跑。版本、证据与未完成项以本次记录为准 |

矩阵中 X 为 864 格，Y 为 576 格，U 为 392 格，三分支 T 有 4 格，专项 S 和 N 合计 40 格。1,580 格运行 Node 原生 ESM 对照，只执行固定模板产生的纯 JS。296 格因静态依赖断裂无法实例化，分别核对预写缺口、排除和仍可用的出口。TS 和路由语义由人工样例定义。各组维度、独立编号与不适用项见[清单](04-validation.md)。这些枚举不能推算任意业务项目的准确率。

行为组由 Q 14、P 30、D 29、M 24、W 4、H01、B01、TS 81 和 NS 8 项组成。集成组由 IT 42、L 42、F 27、V 7 和 K 5 项组成。复核中先收紧 Git 与行号诊断，得到 8 个失败，消除存活绑定的错误历史告警与单个合法入口的误报。K04 还证实同一组件的普通属性读曾可替换挂载的初始化证据。现在写入、打开对象和解析 JSON 都拒绝该错误。

## 架构与离线复核

- [Core](20-core-contract.md)保存只读记录、校验、反向访问与通用注册。每对端点只保留一条 Edge，每个使用点的 Rule 和 Reference 均可核对。按需恢复解释。快照没有常驻路径列表。
- [独立 Engine](../packages/engine/src/plugins.ts)调度 setup、plan、access、analyze、resolve、link、graphReady、dispose。验证未选工厂不加载、任务隔离、失败释放、只读通知、非法写入，以及 0、1、20 个订阅者共用一次提取。工作区定位只在访问策略下发现候选路径和必要清单。
- [语言适配器](../packages/language-javascript/)处理 Babel、词法绑定和 ESM 链接。React 插件提交路由事实。Git Provider 取共同祖先和区间。三个[独立 Consumer](../packages/consumers/)共用 query 的定位、证据与遍历。包与职责见[设计索引](README.md#m1-工程边界)。
- 隔离进程只有文件读取白名单，复制查询入口、选定 Consumer、快照和必要输入，不能启动 Git。安装后的 Windows `depfox.cmd` 单独核对了两种路径分隔符，Button 第 2 行只命中 /order，路径为 Button → InternalButton → OrderPage。直接使用者和该页直接组件均为 InternalButton。

## 固定项目和性能

[人工预期](../samples/real-world/expected.json)固定 `2b4c04c` 到 `cde269d` 的 src。Register.js 第 99 行通过第 113 行包装与第 61 行挂载仅到 /register，排除另八个入口。ArticlePreview 由 ArticleList.js 第 25 行直接使用，影响首页及两个个人页。动态 URL 变体不误归首页。两个环境的快照身份一致，38 个文件、141 个符号、226 条边、373 条引用，JSON 180,560 字节。articleList.js 第 11、12 行和 common.js 第 14 行保留三条 unresolved-import，结果为 incomplete。

| 同一回归轮次 | 构图 ms / 峰值 KiB | 其中提取 / Link ms | 写入 ms / KiB | 重读 ms / KiB | 查询 ms / KiB |
| --- | --- | --- | --- | --- | --- |
| 工作区 | 436.79 / 116340 | 110.49 / 3.74 | 1.88 / 116592 | 44.69 / 64084 | 31.52 / 71556 |
| 安装版 | 363.77 / 114256 | 88.33 / 3.15 | 1.62 / 114556 | 33.30 / 62128 | 21.86 / 69668 |

以上为单次运行观测，存在其他并行验收任务，不比较两个发行入口的快慢。[独立性能对照](../tests/performance/consumers.ts)在每种规模下交替运行两种算法各五次，先检查结果摘要相同。32 个起点、16 个挂载时，累计展开 4,160 次降至 161 次，规则检查 4,640 次降至 176 次，均有 512 条路径。传播中位数从 7.898 ms 降至 0.746 ms，解释生成从 14.106 ms 增至 18.238 ms。增加 1,000 个无关项后联合遍历仍展开 161 个状态。完整路径的输出成本仍需单独评估。

## 从 alpha.1 迁移与未完成项

1. 安装新归档，指定新输出文件重新 build，重跑 diff 生成配套变更文件。真实 v2 图经新 CLI 读取时明确提示按 v3 重建。旧变更文件缺少格式号或使用旧版本同样拒绝。不能只改版本号。
2. 公开入口仍为 `depfox`、`depfox/build` 和三个 Consumer 子路径。自定义适配器和变更提供者按[模型](../packages/core/src/model.ts)更新声明。Changes 要有 schemaVersion 3，存活声明重放采用 declaration 模式。导入区分 namespace，转发保留来源行和条目区间，按语法区分声明、别名和捕获。别名初始化用 aliasOf，事实关联证据须符合初始化链。alpha 接口可调整，变动时附迁移说明。
3. **R18 原生 POSIX 仍未完成。** 按维护者决定在原生 Linux 或 macOS 补跑锁定安装与 `pnpm check`，核对目录和显式 index 指向同一声明且保留两个使用位置。上游业务方未复核 RealWorld 标注。未确认的区域不计入准确率。
4. 仍为 M1 分期。复杂包子路径、完整命名空间和动态加载语义、嵌套路由、成员级精确传播、完整历史消费者等见[里程碑](16-milestones.md)。已知不支持的分支按适用场景报告缺口或扩大范围。
