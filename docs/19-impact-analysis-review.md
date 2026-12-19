# impact-analysis 2.0.8 源码与 CLI 对照

[返回设计索引](README.md) · [复现实验](experiments/compareImpactAnalysis.mjs) · [实测结果](experiments/impact-analysis-2.0.8.win32.json) · [我们的验收目标](16-milestones.md)

**最关键的差异在查询。** 这个包用 Babel 建立双向文件图。Button 这条链在缓存中有五条连续的边，最终报告只返回直接转发 Button 的那一个文件。它适合快速回答“这次 Git 改动有哪些直接导入文件”。我们希望回答“具体改动了什么、通过谁传到了哪个页面”，还要让另一个人拿到产物后换个问题继续查。

这里的“我们”指设计和计划中的验收标准，目前没有可运行的自研引擎。下文实测仅针对第三方发布包。没有对双方做性能或准确率排名。

## 1. 版本和证据

- 核对的是无 scope 的 [npm impact-analysis](https://registry.npmjs.org/impact-analysis) 在调研时的 latest，即 [2.0.8](https://registry.npmjs.org/impact-analysis/2.0.8)，发布于 2025-12-24。发布信息未指定 repository，源码结论以[原始发布包](https://registry.npmjs.org/impact-analysis/-/impact-analysis-2.0.8.tgz)为准。已校验 npm 元数据中的完整性值。
- 核对了归档的 14 个文件，沿着 [CLI](https://unpkg.com/impact-analysis@2.0.8/dist/cli.js) 实际调用链检查。实验在 Windows、Node 22.22.3、Git 2.52.0 上运行。解析依赖实际解析到 @babel/parser 7.29.21、@babel/traverse 7.29.20，文件扫描用 fast-glob 3.3.3，Git 使用 simple-git 3.36.0。
- 工具安装在独立临时目录。生成另一个临时 Git 仓库，不安装样例依赖，不执行样例应用。用 main 为基线，改动是已跟踪文件的未提交编辑。未启用 AI，未打开 HTML 报告。每次通过子进程真实调用发布的 dist/cli.js，读取其 JSON 报告和图缓存。

## 2. 五次调用看到了什么

### 改同文件的两个不同导出

第一轮仅修改 money.ts 的 amount，第二轮还原 amount 后仅修改 date。两轮均清缓存。Order 只使用 amount，Audit 只使用 date，Types 只导入类型，Unused 只导入值但没有消费。

| 输入 | 实际报告 | 我们希望的值传播结果 |
| --- | --- | --- |
| 只改 amount | Audit、Order、Types、Unused，MEDIUM | 仅 Order |
| 只改 date | Audit、Order、Types、Unused，MEDIUM | 仅 Audit |

两次输出完全相同。对文件级的导入清单而言，四条记录都有语法依据。用它来圈页面回归范围时，导入其他成员、类型和未使用的值就会产生噪音。两次变更都没改模块初始化行为。

### 跨文件传递与解析能力

第三轮还原 money.ts，同时编辑四个彼此独立的源文件，清缓存后分别核对每个文件的报告条目。

| 变更 | 实际报告 | 从缓存和源码确认的原因 |
| --- | --- | --- |
| ui/controls/Button.tsx | 只列 ui/controls/index.ts，LOW | 完整文件路径已进入图，查询只取一跳 |
| packages/ui/src/index.ts | 空列表，LOW | packages/ui 声明 @corp/ui 和源码 exports，shop 使用 workspace:*。图没有将包名绑定到该入口 |
| lib/index.ts | 只有 Explicit.ts，LOW | 显式 ./lib/index 命中，目录简写 ./lib 在本次 Windows 测试中未命中 |
| source.ts | Lazy.ts 和 Legacy.js，LOW | 字符串字面量的动态 import 与 require 都成功连边 |

缓存中可以直接重建下面这条链。为单独验证传递深度，这组转发显式写出 index，避开目录解析的额外变量。

```text
ui/controls/Button.tsx
  → ui/controls/index.ts   export *
  → ui/index.ts            具名转发并改名
  → Internal.tsx           JSX 使用别名 B
  → Page.tsx               JSX 使用 Internal
  → Routes.tsx             /orders 挂载 Page
```

即使额外对文件图求传递闭包，也只能得到 Routes.tsx。图里没有记录 JSX 的直接使用者、具体导出和路由 path。若该文件还挂载了其他页面，仅凭到达它无法确定是哪条路由受影响。

目录简写的问题有平台边界。[路径解析器](https://unpkg.com/impact-analysis@2.0.8/dist/graph/buildGraph.js) 第 73–86 行先规范化路径，再用字符串拼接以正斜杠开头的 index 候选，与扫描出的绝对路径做严格比较。这与本次 Windows 的混合分隔符现象吻合，未在 Linux 或 macOS 实测。

### 同一工作树，缓存与重建给出不同答案

在第三轮的工作树中让已有文件 Late.ts 新增一个对 source.ts 的值引用。第四、五轮的源码和基线完全相同。

| 第几轮 | 操作 | source.ts 的使用者 | 风险 |
| --- | --- | --- | --- |
| 4 | 默认复用缓存，日志确认命中 | Lazy、Legacy | LOW |
| 5 | 加 --clear-cache | Late、Lazy、Legacy | MEDIUM |

这说明消费历史快照和对当前源码重新分析需要清晰区分。读取指定的旧快照时保留旧答案符合预期。用户主动要求分析当前代码时，只因磁盘有文件就复用旧结果会给出错误的使用者名单。

## 3. 从 CLI 到结果的实现

| 部分 | 发布代码与定位 | 本版行为 |
| --- | --- | --- |
| Git 基线 | [cli.js 51–76](https://unpkg.com/impact-analysis@2.0.8/dist/cli.js) · [getChangedFiles.js 9–17](https://unpkg.com/impact-analysis@2.0.8/dist/git/getChangedFiles.js) | 默认 main，可传其他基线。执行 git diff --name-only 加基线，比较基线与工作树，不计算行区间或共同祖先 |
| 文件发现 | [scanRepo.js 9–25](https://unpkg.com/impact-analysis@2.0.8/dist/scanner/scanRepo.js) | 扫描 js、jsx、ts、tsx、vue。解析器有 mjs/cjs 候选，但默认扫描与变更筛选不包含它们 |
| JS/TS 提取 | [parseJS.js 9–69](https://unpkg.com/impact-analysis@2.0.8/dist/parser/parseJS.js) | Babel 识别静态导入、字面量动态导入、具名及星号转发、字面量 require。最后仅保留去重的模块请求字符串。未保存绑定、使用位置或成员路径。捕获解析异常后没有输出相应诊断 |
| 框架 | [parseVue.js](https://unpkg.com/impact-analysis@2.0.8/dist/parser/parseVue.js) · [parseVueTemplate.js](https://unpkg.com/impact-analysis@2.0.8/dist/parser/parseVueTemplate.js) | Vue 合并两个 script 区域分析，并按模板大写标签收集组件名。CLI 计算影响时使用 importedBy。React 的 TSX 走普通 JS 提取流程，未见 Route 或 JSX 使用点提取 |
| 路径与图 | [buildGraph.js 12–131](https://unpkg.com/impact-analysis@2.0.8/dist/graph/buildGraph.js) | 相对路径、根路径和若干写死的别名，按文件维护 imports、importedBy，另存 Vue componentUsage。未见读取 workspace 清单或 tsconfig paths。每个候选用数组 includes 查找，需要用大仓测试量化成本 |
| 传播与风险 | [cli.js 76–104](https://unpkg.com/impact-analysis@2.0.8/dist/cli.js) · [analyzer.js 4–18](https://unpkg.com/impact-analysis@2.0.8/dist/core/analyzer.js) | 每个变更文件直接取一次反向邻接列表。0–2 个文件为 LOW，3–5 个为 MEDIUM，6 个以上为 HIGH。无传递遍历，也未根据解析覆盖度修正风险 |
| 缓存 | [graphCache.js 9–38](https://unpkg.com/impact-analysis@2.0.8/dist/cache/graphCache.js) · [buildGraph.js 90–95](https://unpkg.com/impact-analysis@2.0.8/dist/graph/buildGraph.js) | .impact-analysis-cache.json 保存三张映射，使用绝对路径。可读时直接返回，未见校验源码、版本和配置是否变化 |
| 报告与扩展 | [html-generator.js 435–443](https://unpkg.com/impact-analysis@2.0.8/dist/report/html-generator.js) · [package.json](https://unpkg.com/impact-analysis@2.0.8/package.json) | 有变更时默认写 .impact-analysis/impact.json 和 report.html，--html 额外打开浏览器。报告只含该次变更的结果。包声明的 main 是 dist/index.js，本版归档未包含该文件。CLI 入口可用，未见公开的快照查询或插件入口 |
| AI 解释 | [explain.js 5–25](https://unpkg.com/impact-analysis@2.0.8/dist/ai/explain.js) | 可选 Gemini 解释接收变更文件路径、直接影响数量和风险级别。提示输入不含完整依赖链、变更行或使用点。此项仅审阅源码 |

## 4. 对我们有价值的结论

1. **在单文件阶段就保存语义。** 提取结束后如果只剩请求字符串，后续遍历再深入也恢复不了哪个成员被谁使用。先验收 amount 和 date 互换的负例，再看图是否足够快。
2. **把断链和无消费者分开。** 同一个空列表可能来自真实零引用、workspace 未解析、路径规范化或语法错误。输出覆盖缺口，与选测风险分开。
3. **用两个方向验证同一产物。** 在没有源码的进程中，先问 Button 影响哪些页面，再问 /orders 直接使用谁。检查未出现在首份报告里的符号仍可查。这个能力比单独导出 JSON 更能说明产品定位。
4. **给快照明确的时间语义。** 旧快照回答旧版本的问题。新增 Late 后应生成新快照，旧快照仍能还原变更前的关系。首版未实现正确失效前，显式构图可以从头计算。
5. **保留可取之处。** 字符串动态导入与静态 require 的正例、一条命令生成可读的结果、双向索引都值得作为对照。旧版遇到的完整 TraceList 内存问题不能与这个工具的一跳查询做速度比较。

## 5. 复现方式

在临时工具目录安装指定版本，再把 CLI 路径传给[独立实验脚本](experiments/compareImpactAnalysis.mjs)。无需在本项目添加依赖。

```powershell
$tool = Join-Path ([System.IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $tool | Out-Null
npm install --prefix $tool --ignore-scripts --no-audit --no-fund --save-exact impact-analysis@2.0.8
node ./docs/experiments/compareImpactAnalysis.mjs (Join-Path $tool 'node_modules/impact-analysis/dist/cli.js')
```

脚本新建并保留临时 Git 样例，输出 cwd 供检查。仓库内的[实测 JSON](experiments/impact-analysis-2.0.8.win32.json)省略随机目录，将路径转为相对路径并对文件列表排序。各次调用的报告在下次执行前读入，保留相关字段。未固定第三方包传递依赖锁文件，复跑时依赖小版本可能变化。
