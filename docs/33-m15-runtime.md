# M1.5 · 从分支改动到可核对的功能影响

[里程碑](16-milestones.md) · [验收契约](34-m15-validation.md) · [执行状态](STATUS.md) · [原有语义基线](29-corpus.md)

2026-12-28 确认。本文规定目标，执行状态另记。一次交付 CLI、源码视图、业务 Consumer、功能标注、影响报告、图探索和首次自举。M2 的完整历史关系与动态路由、M3 的字段级排除仍单列。首版不做增量缓存、复杂配置继承、外部 Plugin/Provider 自动加载、在线托管或测试裁剪。

## 开发者从子包发起查询

在 `packages/app` 修改订单后，开发者想知道本地还有哪些改动、整个分支需要回归哪些功能、为什么某个页面入选。默认发现全仓，跨包使用者也应可见。旧版先分析磁盘再尝试证明等于 HEAD，子目录、无关未跟踪文件都可能使证明失败。现在先选择数据来源，固定身份后才发现清单与源码。

| 输入 | 旧侧 | 构图及新侧 |
| --- | --- | --- |
| `depfox consume impact` | HEAD | 最终工作区 |
| `depfox consume impact --base master` | merge-base(master, HEAD) | HEAD |
| `depfox consume impact --base master --head featA` | merge-base(master, featA) | featA |
| `depfox consume impact --base master --worktree` | merge-base(master, HEAD) | 最终工作区 |
| `depfox consume impact --file src/price.ts` | 无 | 文件所有适用归属，逐个解释 |
| `--file … --symbol calculate` | 无 | 当前视图的声明或出口，有歧义时要求指定 |
| `--file … --line 12-30` | 无 | 从 1 开始的闭区间 |
| `--file … --export x` 或 `--declaration x` | 无 | 指定公共出口或本地声明，保留首跳条件 |

选择器与 Git 比较互斥，`--head` 要求 `--base`，不能同时选择工作区。普通查询和 `snapshot` 可以用 `--ref`。`--root` 显式选择项目边界，`--scope` 可重复，限制构图。在线路径相对执行目录解析并统一到项目坐标，越界报错。离线路径按图内坐标。无 Git 可查源码，不能猜测基线。

`depfox snapshot -o graph.json` 显式生成可移交的工作区图，`--ref HEAD` 绑定提交。`consume … --snapshot graph.json` 强制离线，拒绝 root、scope、ref、比较来源。离线 Impact 需要选择器。撤销旧 build、diff 和独立查询命令，SDK 仍提供 Changes 与 replay，用户无须管理中间文件。v4 图与变更需重新生成。

## 数据来源与身份

- 只读 Source View 负责枚举与读取。Commit 从固定树和 blob 批量取源码、工作区配置及清单，不借用磁盘清单。不得切换分支、写 index、创建 worktree 或 stash。Workspace 覆盖 tracked 和符合规则的非忽略 untracked，排除嵌套工作树、工具产物、依赖目录。无 Git 有显式默认规则。未能解释的链接、子模块、LFS、不可读及范围外输入必须定位缺口。
- 以两端最终内容求净变更。暂存后撤销、提交后恢复均不重复计入。变更行号与分析字节一致，监测读入期间的内容、文件集合及 HEAD 漂移并拒绝混合。保留旧侧位置和删除、改名证据，不能证明旧使用者时报告不完整。
- v5 分开表达来源身份（提交或工作区内容）、分析身份（范围、影响图的有效配置、适配器与插件版本）、快照身份（完整证据）及查询身份（Consumer、输入与基线）。工作区不能直接冒用 HEAD。拒绝混用快照、变更、历史映射和报告。图上保留包和文件的实际归属，Explorer 不猜目录语义。无须写盘时直接在内存打开 GraphReader。

## 编排与扩展

独立 Runtime 供 CLI 与 SDK 共用。识别命令和公共参数，再解析选中 Consumer 的参数声明，验证互斥和类型，选 Source View 或显式图，按需调用 Engine 和 Provider，最后执行 Consumer 与 Renderer。Engine 不依赖 Consumer。Core 提供只读数据、角色契约及 Registry。Provider 归一输入，Consumer 只依赖 GraphReader 和输入。复用惰性实例化、异步落定及异常时释放。Graph、Impact、Refs、Components 都是独立 Consumer。

根 `depfox.config.json` 或显式 `--config` 声明配置。`consumers` 映射 ID 到配置相对路径、file URL 或已安装的 npm ESM 模块。模块导出 `cli` 参数描述与默认 Consumer。仅导入选中的可信工具，不安装依赖，不执行应用配置、历史提交或快照指示的模块。扩展有 Node 进程权限。离线仅允许查询方配置。ID 冲突、描述符非法、模块错误与销毁失败均可定位。`consume --list` 不加载实现，`consume <id> --help` 不构图、不运行查询。`doctor` 解释来源、路径、范围、扩展、证据与缺口。支持 `--help`、`--version`。

## 功能声明与传播

```ts
/** @feat order.submit 提交订单 */
export function submitOrder() { return calculatePrice() }
```

`@feat <key> <name>` 的 key 是稳定标识，name 是面向人的名称，支持中文和空格。两项均必填。修改名称不会改变功能身份。声明级 JSDoc 由语言适配器提取合法位置及绑定证据，官方可选插件显式启用后提交带版本、来源、位置和声明的 Fact。Core 不解释注释语法。非法、歧义和无法绑定的标签要有诊断。相同标签去重并保留位置。同 key 多声明保留各自的名称和证据，不以名称串联。只改注释应标记元数据变化，混合改动仍分析运行时影响。

Impact 沿有效状态同时观察 Feature 和 React 注册。Feature 不截断传播，不增加边。注册仍只停止所认领的引用。每个 origin 独立保留目标、实际声明、mount、路径与诊断，允许重复输入、环与晚到的汇合。保留符号与文件，汇总可按 key 或 URL 归并。区分是否命中、证据完整性和终点适用性。纯 TS 显式启用功能分析时无须 React 页面。保留已启用页面分析的 unknown-page 与 unknown-route。未标注代码继续传播，标签不代表全部业务。

## 交付给人和机器

TTY 默认文本，管道默认 JSON，显式 `--format` 优先。任意可序列化结果均支持 JSON，无相应 Renderer 的格式报错。`-o` 只保存最终产物，拒绝静默覆盖。日志和 metrics 走 stderr。命令失败非零退出，查询中的 incomplete、out-of-scope 和零命中保持可区分。

- Impact 文本与离线 HTML 围绕一次查询组织版本、范围、改动、功能、页面、逐起点证据及缺口。支持搜索、筛选和展开代表链路，展示 Reference、别名、出口、挂载与 Fact。代表路径不承诺唯一。
- Graph Consumer 提供包、文件、符号的分层探索。展示依赖方向与影响方向、上下游、转发、未解析请求、规则及 Fact。只展开可见局部，明确剩余数量，可继续检索。显示深度不改变传播。
- 同一次查询可以同时导出多格式和同源 Explorer。报告提供局部下钻，完整 Explorer 可独立导出。只允许同 snapshotId 关联。离线直接打开，不联网，不执行输入，不在浏览器重算影响。大图单列体积、首屏、搜索、展开与内存。
