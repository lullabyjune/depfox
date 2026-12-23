# 离线快照关系图与部署示例

[返回设计索引](README.md) · 设计讨论稿 · [成员传播与源码契约](13-source-contract.md) · [应用和 Target](11-config-and-consumers.md)

## v3 实际离线交付

构图和分支归一化分别产出 schemaVersion 为 3 的快照与变更文件。按行、符号和页面查询只带快照与输入。重放 Diff 另带同一 snapshotId 与 HEAD 的变更文件。离线读者不需要业务源码、Git、Babel 或构图插件。旧图缺少绑定、区间与别名证据，不能只改版本号。用新版本重新运行 build 和 diff，保留旧产物供原工具复查。

[安装包回归](../scripts/verify-package.mjs)和[隔离进程](../tests/helpers.ts)检查实际可用入口。[验收记录](28-m1-v3-acceptance.md)说明迁移与限制。下文图表为设计示意。

**一份 ProjectSnapshot 对应一次确定的分析结果。** CI 用待部署版本的源码、配置和插件生成快照。查询方拿到快照就能列页面、查组件、按行定位和解释影响。当前哪个版本在线，由发布系统提供。

## 1. 先看一个页面

ERP 的订单页从 ui.tsx 导入 Button，本地名是 B。Order.tsx 第 8 行有两个 `<B/>`。同文件还声明了 AuditPage。Button 内部使用了私有的 Icon。下图中的编号对应文末的示例数据。

```mermaid
flowchart TB
  F2["SourceFile F2 · Order.tsx"] -->|声明| I1["Import I1 · Button as B"]
  I1 -->|链接| X1["Export X1 · Button"]
  F1["SourceFile F1 · ui.tsx"] -->|声明| X1
  X1 -->|指向| S7["CodeSymbol S7 · Button"]
  R["Reference R8、R9 · 两处 JSX"] -->|via| I1
  R -->|location| L8["SourceLocation L8 · 第 8 行"]
  L8 -->|fileId| F2
  R -->|source 被引用者| S7
  R -->|owner 直接使用者| S8["CodeSymbol S8 · OrderPage"]
  S7 ==>|from| E["Edge E6 · S7 → S8"]
  E ==>|to| S8
  E -.->|rules 中的 evidence| R
  M["RouteMount · ERP Web /erp/order"] -->|pageId| P["PageFact P1 · 订单管理"]
  P -->|symbolId| S8
```

**粗线表示一条传播边 S7 → S8。** 中间展开的是 E6 这条边本身，方便看它如何关联证据。其他连线表示记录之间的关联，传播算法不会沿着这些连线遍历。

| 想知道什么 | 读取哪些数据 | 示例结果 |
| --- | --- | --- |
| 线上有哪些页面 | 先选部署和 Target，再查挂载与页面事实 | /erp/order 订单管理、/erp/audit 审计 |
| 订单管理直接使用了哪些组件 | P1 → S8，按 owner 查 JSX 引用，再看 source | R8、R9 都指向 S7，1 种组件、2 处使用、1 个源码行 |
| Button 在哪些地方被使用 | 按 source 查 S7 的引用，取 owner、位置、via | OrderPage 第 8 行两处，局部别名 B，经 I1 引入 |
| 修改 Button 会影响哪些页面 | 从 S7 沿命中规则走到 S8，再反查页面与挂载 | 订单管理。AuditPage 与 OrderPage 同文件，未命中 |
| 修改私有 Icon 会怎样 | 从 S9 经 E7 到 S7，再经 E6 到 S8 | Icon 可以影响订单管理，直接使用 Icon 的是 Button |

### 为什么只要一种符号

图节点统一叫 **CodeSymbol**，主键是 **SymbolId**。之前的 Symbol 和 CodeSymbol 指向同一概念。当前没有第二类节点需要共享基类，因此无需继承。函数、变量、文件执行点、插件提供的虚拟状态等可用 kind 区分。页面是符号在业务里的角色，交给 Fact 表达。同一个声明可以关联多个页面与路径。

SourceFile 记录文件身份和路径。SourceLocation 保存 fileId、startLine、endLine，行号从 1 开始，首尾均包含。位置可共享，出现次数由 ReferenceId 区分。只给第 8 行，工具可以返回两处引用，无法指明用户选中了哪一处。

### 两种方向不同的查询

```mermaid
flowchart LR
  subgraph A["查直接使用 · 读 Reference"]
    direction LR
    U["OrderPage"] -->|查 owner| R["两处 JSX"] -->|取 source| B["Button"]
  end
  subgraph C["查影响 · 读 Edge 及命中规则"]
    direction LR
    I["Icon"] -->|E7| T["Button"] -->|E6| O["OrderPage"]
  end
```

页面直接使用按可静态识别的 JSX 使用点计算。仅导入、类型、预加载、纯转发各自保留，均不计入。需要看组件树时，按同一 Target 的 JSX 关系继续展开，按符号去重防环。普通值依赖不能证明渲染关系，未知的动态组件标记为缺口。包装归因、组件分类和采用率由业务 Consumer 定义。

直接使用点与传播关系各有独立用途。一个没有下游导出的使用点仍然可以被查到。一条传播边可以有多条成员规则，每条规则引用自己的证据。查询按命中的规则取证，据此生成解释，不为每个页面预存整棵依赖树或完整路径列表。

## 2. 快照与部署如何衔接

```mermaid
flowchart LR
  V["本次构建的源码和配置"] --> CI["CI 提取与链接"]
  CI --> A["不可变快照 A"]
  V --> D["构建产物 v42"]
  D -->|实际生效| P["发布系统记录环境、应用、Target 和版本"]
  P -->|按构建身份关联| A
  Q["查生产环境 ERP Web"] --> P
  A --> READ["离线读取页面、使用点和影响链路"]
```

建议发布系统维护两个关联。**环境 × 应用 × Target** 找当前生效的构建，**构建身份** 找与之匹配的快照及其内部目标。快照可在多个环境复用。若环境参数会改变解析结果或路由，需要匹配对应的构建条件。全仓共享图中的其他应用不会自动随这次部署上线。

| 事件 | 生产环境查询应返回 |
| --- | --- |
| ERP Web 的 v42 已上线并关联 A，v43 的快照 B 刚上传 | 仍查 A |
| v43 部署失败或旧任务晚到 | 仍按发布系统当前的生效记录查 A |
| v43 已上线且关联 B | 查 B，ERP H5 和 CRM 的版本各自独立 |
| 回滚到 v42 | 恢复查 A，无需重新分析源码 |
| 已上线 v44，但找不到匹配快照 | 显示 v44 缺少分析数据。旧版本只能作为历史结果查看 |
| 灰度期间同时有 v42 和 v43 | 分版本列出 A、B 的结果，保留各自来源 |

完全离线时，连同选中的快照导出一份带确认时间的部署清单。查询结果注明环境、应用、Target、生效构建、快照身份和最后确认时间。清单停止更新后，只能说明当时的部署状态。运行时动态开关、真实访问次数和实际渲染次数需要额外数据。

这套关联可以由业务平台实现。核心只需能生产、读取和校验快照，无需内建上传服务或持有发布平台凭据。

## 3. 快照至少要能恢复什么

| 信息 | 需要保留的关系 | 读取时可以派生 |
| --- | --- | --- |
| 版本与覆盖范围 | 快照身份、格式版本、源码版本、实际纳入的应用和 Target、配置与插件版本、诊断和未解析项 | 判断当前问题能否完整回答 |
| 文件与位置 | 文件路径及身份、行区间、声明和成员等起点对应关系 | 按文件和行查一个或多个起点 |
| 声明与链接 | CodeSymbol、Import、Export、按解析上下文生效的绑定及转发 | 最终声明、别名和中间出口 |
| 使用与传播 | Reference 的 source、owner、usage、位置及访问路径，Edge 及其规则和证据 | 按 source 或 owner 查引用，按 from 或 to 查边 |
| 业务事实 | PageFact、局部路由、目标挂载及识别依据，其他插件按需补充 | 按页面列组件、按组件找挂载、按路径聚合 |

顶层私有声明和有查询价值的局部锚点在构图时保留。允许压缩其他局部步骤，前提是仍能恢复原始直接使用者。行区间到成员或出口的映射也须保留，仅存外层声明的首尾行无法定位具体变更。无需保存源码全文、AST、Binding 或逐行 CodeBlock 节点。

同一快照可以覆盖多个 Target。若同一处 JSX 在 Web 和 H5 下绑定不同组件，保留同一 ReferenceId，按目标分别保存 source 的解析结果。第 13 篇的 Reference 展示选定上下文后的视图。普通边传播时每一跳都要检查上下文，只有显式跨目标关系可以切换。见[双端订单页实验](15-snapshot-internals.md)。合并多个应用的线上结果时，分别查询各自生效的快照，再按有依据的业务身份聚合。不能用不同快照内恰好相同的 S7 连接两张图。

## 4. 可复算的最小例子

以下只展示 ERP Web 在快照 A 中需要的记录切片。根路径简写为 `$`。路由已经完成挂载。示例省略声明位置、完整转发表、诊断和其他元数据，字段组织不限定存储格式。

<details>
<summary>展开示例数据</summary>

```json
{
  "snapshotId": "A",
  "app": "erp",
  "target": "web",
  "files": { "F1": "ui.tsx", "F2": "Order.tsx" },
  "locations": {
    "L3": { "fileId": "F1", "startLine": 3, "endLine": 3 },
    "L8": { "fileId": "F2", "startLine": 8, "endLine": 8 }
  },
  "symbols": {
    "S7": { "fileId": "F1", "name": "Button" },
    "S8": { "fileId": "F2", "name": "OrderPage" },
    "S9": { "fileId": "F1", "name": "Icon" },
    "S10": { "fileId": "F2", "name": "AuditPage" }
  },
  "imports": { "I1": { "fileId": "F2", "request": "./ui", "imported": "Button", "local": "B", "resolvedExport": "X1" } },
  "exports": { "X1": { "fileId": "F1", "name": "Button", "symbolId": "S7" } },
  "references": [
    { "id": "R8", "source": "S7", "owner": "S8", "location": "L8", "access": "$", "usage": "jsx", "via": "I1" },
    { "id": "R9", "source": "S7", "owner": "S8", "location": "L8", "access": "$", "usage": "jsx", "via": "I1" },
    { "id": "R10", "source": "S9", "owner": "S7", "location": "L3", "access": "$", "usage": "jsx" }
  ],
  "edges": {
    "E6": { "from": "S7", "to": "S8", "rules": [{ "input": "$", "output": "$", "mode": "derive", "evidence": ["R8","R9"] }] },
    "E7": { "from": "S9", "to": "S7", "rules": [{ "input": "$", "output": "$", "mode": "derive", "evidence": ["R10"] }] }
  },
  "pages": {
    "P1": { "name": "订单管理", "symbolId": "S8" },
    "P2": { "name": "审计", "symbolId": "S10" }
  },
  "mounts": [
    { "pageId": "P1", "path": "/erp/order" },
    { "pageId": "P2", "path": "/erp/audit" }
  ]
}
```

</details>

后续集成验收应在断开源码、Git、项目依赖和提取插件后执行。对照第 1 节五个问题，再加入同行多候选、动态组件未解析、缺少路由插件、回滚、灰度和跨快照 ID 误用。只在分析范围和所需证据齐备时，零命中才表示范围内没有发现匹配记录。
