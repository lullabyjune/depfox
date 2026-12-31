# M1.5 验收与 alpha.4 发布记录

[放行标准及复现命令](34-m15-validation.md) · [使用与迁移](usage.md) · [当前状态](STATUS.md)

2026-12-31，已将通过验收的同一份归档以公开权限和 `alpha` 标签发布为 [@nightyang/depfox@0.1.0-alpha.4](https://www.npmjs.com/package/@nightyang/depfox/v/0.1.0-alpha.4)。发布前 `alpha` 和 `latest` 均指向 alpha.3，发布后仅 `alpha` 更新为 alpha.4。alpha.3 不能读取 v5 快照。

从公共 registry 重新下载的归档 SHA-256 与下文验收摘要一致。新缓存、空目录安装 `@nightyang/depfox@alpha` 后，CLI 返回 `0.1.0-alpha.4`，逐文件核验、README 示例、严格 TypeScript 编译、SDK 及离线重放均通过。归档内的 README 和变更日志保留了验收时的候选措辞，在线安装见[用法](usage.md)。

2026-12-31，代码提交 [395e4b8](https://github.com/lullabyjune/depfox/commit/395e4b8545b4d20961047500c382072264bd60b5) 在 [Windows](https://github.com/lullabyjune/depfox/actions/runs/52965275329/job/163987732954) 和 [Ubuntu](https://github.com/lullabyjune/depfox/actions/runs/52965275329/job/163987733116) 均通过锁定安装、工作区全量检查、真实工程、断网浏览器、离线安装、SDK 和逐项对账。两台机器生成的归档 SHA-256 均与本机相同。

## 业务结果怎样核对

- 在 Windows 交互终端用空目录安装的 CLI 查询 `samples/react-orders/src/ui/Button.tsx` 第 2 行。默认文本只展示 `/order`，代表链为 `Button → InternalButton → OrderPage`，挂载在 `src/routes.tsx:4`。管道输出 JSON，启用 metrics 后仍可直接解析。
- [跨应用样例](../samples/m15/README.md)的两个应用都有 `/order`。提交比较有两个起点，保留 4 条功能路径和 5 条挂载路径。工作区与分支叠加各自有三个起点，因撤销和新增操作而不同。缩小范围后，缺失的价格入口有位置和原因。
- [企业工程](31-operations.md)的日常样例有 1,024 个流程、2,048 个内部起点、32 个跨包环。最长业务文件 1,797 行，含 128 行导入、129 行导出。售后组合项目有 1,074 个文件、19,581 个 Symbol、78,037 条归并 Edge。
- 同一候选执行 `node --import tsx tests/performance/consumers.ts`，四组逐项对照的结果摘要一致。32 个起点和 16 个挂载的场景中，联合传播将展开次数从 4,160 降至 161，仍保留 512 条路径。这项实验只比较传播和解释成本。

## 测试能识别哪些偏差

1. 原 ESM 矩阵的 CLI 与 SDK 对照现在先校验 CLI 查询身份，再比较完整业务结果。空字符串出口名和字面量星号仍按 ESM 语义验证。IT38 保留忽略文件和清单的负例，改为验证读取固定 Git 树时不混入磁盘文件。
2. 重放负例先证明同一输入可以成功，再分别改动快照、HEAD、内容身份或来源类型。同时给错两个字段会让其中一个校验失效后仍然通过。删除快照身份检查时，UT06 在 `replay.mismatch` 拒绝该变异。
3. G03、R01、F03、H01 的四个额外实验分别在未跟踪页面、显式参数、逐起点功能路径和文本归因上检出问题。R03 在同一进程并发调用两个有状态实例，核对释放记录，并验证异步释放失败时可定位扩展名与模块。

## 安装版断网报告

Windows，Node.js 22.22.3，Chrome 159，独立浏览器配置，移走源码后打开 HTML。身份、重复挂载、搜索、引用跳转、可视化邻接边、环、恶意文本和 390px 窄屏均由真实浏览器观察。

| 产物 | 字节 | 本机一次打开 |
| --- | ---: | ---: |
| Impact | 166,977 | 18.4 ms |
| Explorer | 29,387,098 | 231.8 ms |

19,581 个声明中初始只显示 25 项，搜索 `refundPrincipal` 定位到 `packages/recovery/refund.ts:11`。搜索 18.1 ms，展开一层 12.0 ms，展开后 JS 堆 53,866,052 字节。未将单次耗时作为跨平台承诺。

## 本机验收和首次自举

工作区和独立安装包按[同一套命令](34-m15-validation.md#执行和证据)验收并完成对账。54 项包内、127 项集成、193 项行为、1,876 格 ESM、2 项 RealWorld 和另列的 27 项 M1.5 用例通过。51,448 组固定观察与 32,737 组售后观察逐项一致，37 项基础故障、17 项售后变异和 4 项新增故障均在指定观察检出。退款、退货运费、合并修改分别命中 9、8、12 页，合并结果保留 17 条解释。RealWorld 注册页只命中 `/register` 并保留三条缺失导入。换成动态路径后没有将注册页算到 `/`。

离线归档 `nightyang-depfox-0.1.0-alpha.4.tgz` 的 SHA-256 为 `ef02845d6b41ed86d5b66ec4ebb7e07f4121d48ec04a6657d5508ea237c3c128`。60 个分发文件，包含 25 项依赖的许可信息。其他构建须另行核对。

归档通过后，用它对 DepFox 的 `packages` 源码进行[自举](34-m15-validation.md#自举与后续评审)。从 92 份文件核对 9 个功能的 12 个真实声明。以下快照 ID 为固定时间生成的临时 Git 历史中的前 12 位，完整值、提交和查询身份保存在每次运行的 `evidence.json`。

| 改动 | 预期和实测功能 | 核对依据 | 快照 |
| --- | --- | --- | --- |
| `locate` | components、impact、refs | 三者均用共享定位器 | `fb0e1042ded6` |
| `walk` | impact、refs | refs 直接遍历，impact 经 collect 和 propagate，components 不遍历 | `dc9899187903` |
| `explain` | impact | 仅 propagate 恢复解释，保留 impact 与 replay 两个声明 | `8787aad5c64d` |

三个结果均明确为 `incomplete`。10 处动态导入未被静态连接，包括 CLI 按需加载 Consumer。另有 18 处跨范围请求来自包内测试对根目录测试辅助文件的引用。自举脚本直接检查动态导入诊断，未为 CLI 补造边。

另用修复前后两份本机归档分析真实提交范围 `c1ae423` 到 `395e4b8`，限制在 `packages`。完整 JSON 一致。快照 `71cba4f0c8f3` 有 156 个变更起点，命中 9 个功能、137 条功能路径。真实分支还涉及删除、未支持文件及范围外修改，结论为 `incomplete`，不能据此裁剪回归。

## Windows 短路径复验

[首轮 CI](https://github.com/lullabyjune/depfox/actions/runs/52961996958) 的 Windows 临时目录使用 8.3 短路径。Git 返回展开后的长路径，导致 G01 根目录比较失败，X02 把合法的同仓目录误判为越界。在启用短文件名的本机磁盘上，修复前重现两项失败。修复后通过 Git 的相对回退路径恢复调用者写法，先核实根目录物理身份，再计算作用域，不跟随被查询的文件。

短路径环境复验 27 项及浏览器交互。另在 G01 中通过目录别名进入子包，同时验证能访问兄弟包且拒绝仓库外路径。将修复前已在本机验收的归档和修复后的归档作用于相同提交，功能清单与三组自举的完整 JSON 逐字节一致。

## 已知边界

- `netAmount` 与 `campaignSaving` 均保留动态读取的 `/custom` 提示，确认页面无遗漏。前者还列出 `/currency`、`/discount`、`/fixed`，后者还列出 `/currency`、`/fixed`、`/orders`、`/preview`、`/summary`。字段级排除仍在 M3，精度检查未达到零误报。
- 本轮未复跑千万级压力档。[历史压力记录](30-enterprise.md)中的序列化问题仍未解除，日常样例不能证明千万级容量。
