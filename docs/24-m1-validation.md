# M1 内部试用记录

> 本文为 alpha.0 的历史基线。新包、快照重建方式和复验结果见 [alpha.1 验收记录](26-m1-acceptance.md)。

[当前状态](STATUS.md) · [验收标准](16-milestones.md) · [用法](../README.md) · 2026-12-20

## 结论

本地候选 `depfox@0.1.0-alpha.0` 通过 Windows 的 10 个包内测试、15 个集成测试和 1 个固定项目回归。安装包另行离线安装，使用安装后的 CLI 再跑 15 个集成测试及真实回归，全部通过。R18 已验证两种路径分隔符，原生 POSIX 运行待补。候选基于 `9fffe5e` 上的工作区改动，尚未形成发布提交或对外发布。

## 真实项目与预期

选择 [React Redux RealWorld](https://github.com/gothinkster/react-redux-realworld-example-app) 的 [注册按钮文案合并提交](https://github.com/gothinkster/react-redux-realworld-example-app/commit/cde269d554ac2f1f298c56dbeff1fbd12ee08b92)。只扫描 `src`，不安装该项目的依赖。先用 Git 和源码走读标记[预期](../samples/real-world/expected.json)，再运行[测试](../tests/realworld.test.ts)。标注由开发 Agent 完成，未经上游业务维护者复核。

| 输入 | 走读依据 | 实际结果 |
| --- | --- | --- |
| `2b4c04c..cde269d`、`Register.js:99`、符号 `Register` | 只有 Sign in 改为 Sign up。第 29 行的类由第 113 行的 connect 包装，默认导出在 App.js 第 61 行挂载 | 三者的路径和证据一致，只命中 `/register`。离线重放与 Git 结果完全一致 |
| 8 条排除路径 | App.js 第 59–67 行的其余挂载。包括首页、登录页、两个编辑路径、文章页、设置页和两个个人页路径 | 8 条均在快照中，均未命中。共 10 个挂载、9 个不同的路径字符串，外层 App 与首页同为 `/` |
| `ArticlePreview.js` 中的 `ArticlePreview` 及其默认导出 | 默认导出仅在 ArticleList.js 第 25 行直接渲染。列表经 MainView 到 Home，另由 Profile 使用，ProfileFavorites 继承 Profile | 一处直接渲染。恰好命中 `/`、`/@:username` 和 `/@:username/favorites` |

**首次回归纠正的误报**　注册页曾经命中外层 `/`。具体原因是 App 在 `src/index.js:15` 也被挂载，内部的 Route 声明向 App 传播了页面实现变更。插件现在把挂载关联到具体 Reference。Impact 只在该条挂载证据处停止，普通的组件使用仍然传播，Refs 仍然可以定位挂载位置。若以后支持更多路由语法，识别逻辑放在构图插件，已有消费者能沿用同一事实契约。

**仍有三条诊断**　`src/reducers/articleList.js:11–12` 和 `src/reducers/common.js:14` 导入了未导出的 `PROFILE_FAVORITES_PAGE_LOADED` 或 `PROFILE_FAVORITES_PAGE_UNLOADED`。用 `git -C .realworld grep -n PROFILE_FAVORITES HEAD -- src` 复核。保留已证明的页面并返回 `incomplete`。未标注的行为、外部依赖、运行时状态和真实导航结果均不计入准确率。

### 复现

在 DepFox 根目录执行。已有干净的同版本副本时，直接指定环境变量 `DEPFOX_REALWORLD` 或使用默认目录 `.realworld`，跳过克隆和检出。

```sh
pnpm install --frozen-lockfile
pnpm check
git clone --no-checkout https://github.com/gothinkster/react-redux-realworld-example-app.git .realworld
git -C .realworld checkout --detach cde269d554ac2f1f298c56dbeff1fbd12ee08b92
git -C .realworld diff -U0 HEAD~1 HEAD
pnpm realworld
```

### 安装包实测

Windows、Intel Core Ultra 7 265K、Node 22.22.3、pnpm 11.25.0。范围内有 38 个文件、141 个符号、373 处引用、226 条边。JSON 170,860 字节。注册页查询访问 2 个状态、2 条边、2 条规则，输出 1 条路径。

| 阶段 | 单次耗时 | 截至阶段末进程峰值 RSS |
| --- | ---: | ---: |
| 构图，含 Git 身份、扫描、校验和快照标识 | 159.75 ms | 133,488 KiB |
| JSON 编码与写盘 | 1.29 ms | 134,408 KiB |
| 新进程读盘、校验和重建索引 | 16.64 ms | 86,480 KiB |
| 符号定位、传播与代表路径生成 | 0.77 ms | 86,520 KiB |

构图内含源码读取与 Babel 提取 69.10 ms、链接 2.48 ms。构图与写盘共用进程，读取与查询共用另一个进程。峰值取自 `process.resourceUsage().maxRSS`，不能相加。查询计时不含 Node 启动和打印 JSON。此处是单次观察，未据此设性能预算。

安装包 SHA-256 为 `90bfc584fdfba186eff61366294f4aa7899ea48c07b453169ca3390107c314f8`。包含清单和两个打包入口，没有运行时 npm 依赖。以下 PowerShell 命令在已构建的工作区复验。测试会在系统临时目录保留 `depfox-*` 副本。

```powershell
$dest = New-Item -ItemType Directory -Force .depfox
pnpm --filter depfox pack --pack-destination $dest.FullName
$archive = Join-Path $dest.FullName 'depfox-0.1.0-alpha.0.tgz'
$install = Join-Path $env:TEMP ('depfox-install-' + [guid]::NewGuid())
npm.cmd install --prefix $install --offline --ignore-scripts --no-audit --no-fund $archive
$env:DEPFOX_CLI = Join-Path $install 'node_modules/depfox/dist/depfox.js'
pnpm test:integration
pnpm realworld
```

## 回归依据与实现边界

| 验收 | 可核对的行为 |
| --- | --- |
| [R01、R17](../tests/integration/orders.test.ts) | 两层转发与 B 别名。OrderPage 和 Preview 复用一个直接渲染点。只命中订单页。旧快照不受新增使用者影响 |
| [R02、R13、R15–R16、R18](../tests/integration/matrix.test.ts) | 遮蔽、私有变量、同行 JSX、属性传值、类型、目录入口、星号转发。同源汇合不丢来源。100 个扇出节点和 24 层菱形共访问 174 个状态，输出一条 50 节点路径 |
| [R03、R10](../tests/integration/workspace.test.ts) | 共享包单独变更命中两个应用，排除 Badge。范围裁剪、断链、版本错配、旧侧函数与删除历史缺口均有对照。另用 DepFox 自身验证 Core 到 CLI 的跨包使用 |
| [工程约束](../tests/integration/engineering.test.ts) | 对真实 ESLint 配置验证分支、300 行文件和 60 行函数边界。检查 Core 依赖方向与离线入口模块清单 |
| [隔离](../tests/helpers.ts) | 新目录只复制查询入口、快照和可选变更输入。Node 权限仅开放该目录的读取，禁用子进程。无生产端模块、解析器或构图插件可加载 |

- Core 使用[运行时 schema](../packages/core/src/schema.ts)和[校验器](../packages/core/src/validate.ts)。单目标下以相对路径标识文件，显式 ID 对应表内偏移，引用保留导入绑定与链接结果。JSON 不含 AST、工作队列或路径缓存。大规模快照仍受整串 JSON 和内存限制。
- Babel 使用顶层声明和词法绑定。命名空间、动态加载、CommonJS、复杂解构与嵌套路由不在完整支持范围。成员读取扩大到整个声明。类型记录与裸导入不生成普通值传播边。只在扫描范围内查找唯一包名和静态入口，不推断条件导出、业务别名或运行时分包。
- 受控插件只接收 JSX 摘要，在链接阶段通过 API 提交事实和诊断。路由识别依赖静态 `Route` 写法，未执行路由器，未验证所有同名组件的库身份。按路径反查返回挂载符号的一跳 JSX，不能自动穿透任意高阶组件。
- Git 只比较提交。函数内纯删除按旧侧所属声明的名字、文件与种类映射。整段删除、改名和无法定位的变更保留诊断。未恢复旧消费者。复杂混合替换仍以新侧区间为主。
- R18 在 Windows 上验证 `./lib`、`./lib/index` 和查询路径的两种分隔符。原生 Linux 或 macOS 上的补验命令为 `pnpm install --frozen-lockfile && pnpm check`。
