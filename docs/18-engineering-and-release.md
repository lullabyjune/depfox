# 工程约定、样例回归与 alpha 发布

[返回设计索引](README.md) · [里程碑](16-milestones.md) · [测试矩阵](04-validation.md) · 2026-12-19

## GitHub 和 npm 共用首页

只维护[根目录 README](../README.md)。[打包脚本](../scripts/stage-package.mjs)将仓库相对链接转换为 GitHub `main` 上的文件、目录或原始图片地址。正文、代码块和页内锚点保持一致。发布前先将新增图片和文档合入 `main`，旧版本的链接也会指向该分支的当前内容。

[安装包验收](../scripts/verify-distribution.mjs)核对实际安装的 README，检查 `@latest` 安装示例、图片、源码行号和目录链接。在临时 Git 项目分别验证指定行、工作区改动、分支提交，确保只命中购物车并排除审计页。再执行进阶教程，生成快照后移走源码和配置，验证 CLI、HTML 报告与 SDK。`pnpm test:browser` 在断网环境打开演示生成的两份 HTML，沿促销页链路核对导入别名及调用行，在完整依赖图搜索结算组件。修改示例时需同时核对命中、排除与可追溯路径。首页动图的[录制与复核步骤](../samples/showcase/commerce/README.md#维护演示)独立于打包流程。

## 本地候选的验收顺序

1. 锁定依赖后执行 `pnpm test:plan` 和 `pnpm check`。前者核对用例和能力的映射，后者运行类型、Lint、格式、构建、包内、集成、行为清单、完整 ESM 矩阵、[固定 Corpus 和变异检查](29-corpus.md)、[订单声明及扩大提示](../samples/react-enterprise/README.md)和[售后与账期变形](31-operations.md)。工作区和安装版都必须通过 `pnpm test:enterprise:diagnostics`。另用 `pnpm test:enterprise:precision` 核对成员精度，[大图容量](30-enterprise.md)单独留证。新增分支先补人工预期和反例，再更新[适用清单](04-validation.md)。禁止从实现的结果自动录制期望。
2. 定位检出问题可单独运行 `pnpm test:mutations`。先证实未变异候选通过，再要求对应的业务断言失败。构建失败、找不到注入点和用例未运行都算实验失败。
3. `pnpm realworld` 与 `node --import tsx tests/performance/consumers.ts` 分开运行。记录真实项目版本、正反例、未解析项，比较逐个和联合计算的输出，再讨论时间与内存。
4. `pwsh -NoProfile -File scripts/verify-alpha.ps1` 打包并离线安装到空目录，严格编译并运行用户代码，用安装版入口再跑集成、行为、矩阵、Corpus 与固定项目。可用 `-Destination` 指定归档目录。记录归档摘要和未验证平台。变更格式时给出重建办法。发布由维护者另行决定。

[执行脚本](../scripts/check-suite.mjs)在 `.depfox/verification/{workspace,installed}` 写入本次状态、TAP 和清单。先核对本次进程退出码与 `*.status.json`，仅通过后读取同轮清单。矩阵按次保存完整报告。单例调试不得替代完整验收。

**已确定**　每个包有单测，仓库根目录用多组 samples 做集成回归。项目代码使用卫语句和提前退出，禁止 `else` 与 `else if`。通过复用、清晰的职责和适当的抽象限制文件、函数长度。每次正式发布之前必须有通过测试的 alpha。

**工程实现**　采用 pnpm workspace、TypeScript、Node 内置测试运行器与 tsx。ESLint 9 的 flat config 使用 JS 推荐规则和 typescript-eslint 类型感知规则，Prettier 独立检查格式。对照 Modern.js 的风格基线，额外强制分支、文件及函数长度规则。见[生效配置回归](../tests/integration/engineering.test.ts)。下文的 Rstest、Changesets 与发布渠道仍为建议。

## 1. 以 @modern-js/eslint-config 为参考

以 [@modern-js/eslint-config 2.59.0 的入口](https://unpkg.com/@modern-js/eslint-config@2.59.0/index.js)和它实际继承的 [@modern-js-app/eslint-config 2.59.0](https://registry.npmjs.org/@modern-js-app%2feslint-config/2.59.0) 为准。Modern.js 主仓后续更换的 lint 工具不影响本项目选择。测试框架与 lint 分开决策。

| 来源 | 核实到的内容 | 项目取舍 |
| --- | --- | --- |
| [默认入口](https://unpkg.com/@modern-js/eslint-config@2.59.0/index.js) 与 [lite](https://unpkg.com/@modern-js/eslint-config@2.59.0/lite.js) | 默认入口组合基础、TS、带类型信息的 TS、Prettier 与 Node 配置，lite 省略带类型信息的那组 | 优先对照完整预设。工具仓库 lint 可使用自己的 tsconfig，与被分析项目是否安装依赖无关 |
| [底层规则包](https://registry.npmjs.org/@modern-js-app/eslint-config/-/eslint-config-2.59.0.tgz) | 文件超过 300 行告警，空行、纯注释行不计。关闭 no-else-return，开启 no-nested-ternary。未发现显式 max-lines-per-function | 借鉴文件长度口径，单独限制函数长度和分支 |
| [版本依赖](https://registry.npmjs.org/@modern-js-app%2feslint-config/2.59.0) | 使用传统 extends 配置，依赖 ESLint 8、typescript-eslint 5、Prettier 2，TypeScript peer 范围为 4 或 5 | 初始化时先验证项目选定版本与实际生效规则。若需迁移配置，逐项比对差异，不直接假定旧预设支持新版 flat config |

### 可自动检查的规则

| 规则 | 初始建议 | 验收 |
| --- | --- | --- |
| 提前退出 | 对项目维护的 JS/TS 源码与测试驱动禁用所有带 alternate 的 IfStatement，禁止嵌套三元表达式 | 普通 if/else、else if、没有 return 的 else 都必须报错。独立的 guard clause、字符串和注释中的 else 通过 |
| [max-lines](https://eslint.org/docs/latest/rules/max-lines) | 文件最多 300 行，跳过空行和纯注释行 | 300 通过，301 失败 |
| [max-lines-per-function](https://eslint.org/docs/latest/rules/max-lines-per-function) | 函数最多 60 行，同样跳过空行和纯注释行 | 60 通过，61 失败。函数声明、箭头函数和类方法分别测 |

[no-else-return](https://eslint.org/docs/latest/rules/no-else-return) 只覆盖已有 return 的分支。项目在预设之上用 [no-restricted-syntax](https://eslint.org/docs/latest/rules/no-restricted-syntax) 的 `IfStatement[alternate]` 禁止 else 与 else if。初始化时用正反例验证最终配置。代码审查还要检查正向分支是否过深。

### 代码如何拆分

- 先处理边界、错误和可提前结束的分支。函数用 return 或 throw，循环用 continue 或 break。避免用多层三元或重复互斥条件掩盖原来的控制流。
- 解析行区间、归一化路径、匹配成员、合并传播状态优先写成输入输出明确的函数。性能敏感的图遍历可以用显式队列，避免反复复制完整路径。
- 有状态和资源寿命的对象用清晰的接口封装，例如 PluginRegistry 管理订阅与释放，SnapshotReader 管理只读索引。可复用的查询算法由 Consumer 导出，只有一组无状态函数时，直接导出函数。

### 查询边界的回归验证

- 包依赖检查应禁止 Core 直接或间接依赖具体 Consumer、CLI 和 SDK 入口。构图与快照测试应能独立运行。
- 用[同一组件的两处使用](11-config-and-consumers.md)做集成回归。Refs 查到 JSX 渲染和属性传值两处。业务 Consumer 复用导出的函数限定 JSX 时只返回第一处，并保留相同的引用 ID 和位置。再次查询全部引用仍返回两处，验证查询没有改写快照。
- 抽取具名的领域操作。两处逻辑语义相同才复用，避免拿一个带大量开关的函数同时处理路由识别、链接和影响传播。文件超长先检查职责，再按阶段或稳定接口拆开。

## 2. 用样例验证工具真正交付的东西

建议用 [Rstest 的多项目配置](https://rstest.rs/guide/basic/projects) 分开运行包内单测和根目录集成测试。包内测试聚焦 Binding、名称解析、行区间、传播和插件顺序。集成测试从真实 CLI 入口运行，输入是小型项目或固定版本的实际项目。

```text
packages/<package>/src/…/*.test.ts
tests/integration/                   # 运行 CLI、读 JSON、对照期望
samples/
  react-orders/                     # 真实 TSX 项目
    src/
    cases/
      change-button/
        input.json                  # 文件行号或符号选择器
        expected.json               # 必须命中、排除、证据与诊断
      change-button-by-git/
        change.patch                # M1 在临时副本里应用
        expected.json
  esm-barrels/
  usage-kinds/
  graph-cycles/
  workspace-ui/
  custom-routes/
  multi-target/
  custom-model/
  real-world/
```

| 阶段 | 样例优先覆盖 | 最容易漏掉的失败 |
| --- | --- | --- |
| M1 基础样例 | react-orders、esm-barrels、usage-kinds、graph-cycles | 同文件兄弟页面误报，属性传值算成直接渲染，循环导致不可终止，离线查询偷读源码 |
| M1 内部试用 | workspace-ui、Git 变更、固定版本真实项目 | 只改公共包找不到应用，Git 删除误命中下一行，分支与手工查询结果不一致，断链被当作无影响 |
| M2 | workspace-ui 子路径与条件入口、custom-routes、更多真实项目 | 嵌套路由漏报，跨包配置泄漏，旧关系丢失 |
| M3 | multi-target、custom-model、成员路径和副作用样例 | Web 与 H5 拼出不存在的路径，写一个状态字段影响整个 Store |

**样例输入和测试程序分别管理。** 样例源码允许包含旧代码、if/else、长文件、未使用 import、歧义转发甚至故意写错的语法。对这些输入禁用自动格式化和仓库风格修复，避免改变行号和用例语义。测试驱动、工具源码照常 lint。样例留在 monorepo 内，默认不参与工具的依赖安装或 npm 发布，内部 workspace 样例保留自己的清单。

每个回归用例先写人工期望。至少检查命中与排除集合、直接使用位置、代表链路、诊断。断言使用文件、声明、成员、路径等可读身份，避免依赖某次构图分配的整数 ID。增加或修复能力时先补能暴露差异的用例。不能通过覆盖 expected.json 消除失败。

关键验收在隔离目录执行。进程 A 用待测试的 CLI 生成 JSON。进程 B 只有查询工具和该产物，不能访问样例源码、Git、业务插件或原工作区的 node_modules。比较两边的查询结果和证据。Git 用例在临时副本建立基线，原始样例保持不变。固定真实项目需记录来源、提交、运行范围和人工标注依据。

## 3. 当前单包 alpha 发布

[双平台 CI](../.github/workflows/verify.yml) 在 Linux 和 Windows 分别运行工作区、真实项目及安装包验收。CI 只读仓库，不能发布 npm。准备[指定版本的 RealWorld](24-m1-validation.md#复现) 后，在仓库根目录运行以下命令。

```powershell
pnpm install --frozen-lockfile
pnpm test:plan
pnpm check
pnpm realworld
pwsh -NoProfile -File scripts/verify-alpha.ps1 -Destination .depfox/nightyang-alpha3
```

构建从 esbuild 的实际输出收集依赖及许可证。[打包脚本](../scripts/stage-package.mjs)按本轮构建清单核对摘要，向空目录复制入口、类型、第三方许可、项目许可证、说明及变更日志。工作区开发依赖只留在源码仓库。验收脚本离线安装生成的 tarball，检查文件集合和内容，直接从 README 读取示例，同时运行 SDK 与跨模块回归。

维护者确认发布后，对**验收过的同一份归档**执行 `npm publish <归档路径> --access public --tag alpha`。发布前后分别查询 registry，确认版本、`alpha` 与 `latest`，核对下载摘要并在空目录安装 `@nightyang/depfox@alpha` 复验。首次发布没有既有稳定版，需实查 dist-tags。切勿把 alpha 当作稳定版提升。后续正式版另行设置版本与标签。

## 4. 每次正式发布前必须通过 alpha

建议遵循 [SemVer 预发布版本](https://semver.org/#spec-item-9)、[Changesets 预发布流程](https://changesets.dev/guide/prereleases) 和 [npm dist-tag](https://docs.npmjs.com/cli/v11/commands/npm-dist-tag/)。这些机制提供版本和渠道管理。强制每个正式版本先通过 alpha 是本项目的发布要求，包括补丁版本。

| 阶段 | 操作 | 放行条件 |
| --- | --- | --- |
| PR | 格式、lint、类型检查、构建、单测、集成回归，涉及发布包的改动附 changeset | 预期差异经过审查，分析失败没有被记为零命中 |
| alpha 候选 | 在发布分支执行 `pnpm changeset pre enter alpha`，再执行 `pnpm changeset version`，例如生成 0.1.0-alpha.0。进入模式一次即可 | 检查待发布清单、内部依赖和版本，使用 [pnpm pack](https://pnpm.io/cli/pack) 产出安装包 |
| alpha 测试 | 在干净目录安装本批次包，运行 CLI、单测、全部已启用样例、离线复查和真实项目回归。失败修复后生成下一个 alpha | 保存候选提交、包清单、测试结果、已知缺口。确保内部依赖实际解析到候选版本，未借用 workspace 源码 |
| 正式候选 | 对通过的候选执行 `pnpm changeset pre exit` 后再执行 `pnpm changeset version`，生成 0.1.0。重新打包，核对版本、内部依赖、变更日志与实际文件 | 仅允许必要的版本及发布元数据差异。正式包重新隔离安装并复跑集成回归。若实现、构建输入或实际行为变化，返回 alpha |
| 正式发布 | 由受控发布任务发布正式版本，核实 registry 中的版本与 latest | 没有对应 alpha 通过记录时拒绝发布。发布后按实际安装版本做最小 CLI 验证 |

**未来采用 Changesets 时需重新检查首次发布行为。** Changesets 的[新包说明](https://changesets.dev/guide/prereleases)涉及预发布模式中新增包的 latest 行为。多包相互依赖时可在隔离的临时 registry 测试整批包。当前单包使用上一节的显式 npm 标签流程。

已有正式版本的包可以走公开 alpha 渠道。发布前后核对 latest 仍指向原正式版本，试用者显式安装 `@alpha` 或锁定完整版本。正式发布必须生成稳定版本号，单纯把 latest 移到带 alpha 后缀的版本不能满足要求。Changesets 的预发布模式作用于整个仓库，版本规划时要一起检查受影响的内部依赖和新增包。
