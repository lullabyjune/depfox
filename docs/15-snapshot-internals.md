# 快照内部如何组织

[返回设计索引](README.md) · [源码契约](13-source-contract.md) · [部署与离线查询](14-offline-snapshot.md) · 首版使用 JSON。下文的 SQLite 实验仅检验关系语义。

## 1. 用一个会产生错误答案的例子检验设计

沿用订单页场景，把两个按钮抽到共享的 OrderActions 中。Web 和 H5 的构建配置把同一个 `@ui/button` 分别解析到 WebButton 和 MobileButton。两个页面只在各自的 Target 下挂载。本例有明确的入口和别名证据，不能单凭文件名推断目标。

```tsx
import { Button as B } from '@ui/button'

export function OrderActions() {
  return <><B /><B /></>
}
```

```mermaid
flowchart LR
  W["WebButton"] -->|Web| A["OrderActions"]
  H["MobileButton"] -->|H5| A
  A -->|Web| P["OrderPage · /erp/order"]
  A -->|H5| Q["QuickOrderPage · /m/order"]
```

问题是修改 WebButton 后会不会影响 QuickOrderPage。若先忽略条件求可达节点，再看这些节点分别在哪个端挂载，就能拼出一条不存在的路径。

| 查询 | 小样例的正确结果 |
| --- | --- |
| 两端合计，OrderActions 源码里写了几处按钮 JSX | 两处，同行也要区分 |
| 按目标展开绑定，有几条使用记录 | 四条，Web 和 H5 各两条 |
| OrderPage 直接使用谁 | OrderActions |
| OrderPage 展开一层后使用谁 | WebButton |
| 全部目标内查 WebButton 的影响 | 仅 /erp/order |
| 全部目标内查共享的 OrderActions 的影响 | /erp/order 和 /m/order |

相同提取配置下文件只提取一次，共享符号只保留一份。**共享图中的一次到达要携带仍然成立的上下文。** 普通边只在当前上下文和边的适用范围有交集时通过，下一跳只带交集。多目标一起查时，如果 OrderActions 先收到 Web、再收到 H5，就为新增的 H5 继续传播。只按 SymbolId 标记 visited 会漏掉第二个端。成员路径、传播类别等沿用已有状态键。遇环也只传播新增信息。

只有明确的跨目标消费声明才能把一个上下文映射到另一个，例如微前端暴露与消费的绑定。没有足够证据判定目标时，保留未知及其来源，不能把未知当成已证明的空交集。详见[目标条件与插件边界](10-lifecycle-and-language.md)。

## 2. 直接使用证据与传播关系

引用次数是业务统计可选的汇总结果。产品要回答的是“去哪里改代码”和“这次为什么命中”。例如 `<Button />` 与 `<Slot component={Button} />` 在同一个 OrderActions 中都可能形成 Button → OrderActions。两者都能查到 Button 的使用位置。只有前者可以直接确认在这里用 JSX 渲染了 Button，后者只证明传入了一个值。即便两者都只出现一次，也要保留这个区别。

如果每个使用点只服务一条规则，位置和用法可以直接附在规则上。第 14 篇的示例选择在同一个 JSON 中保存一份 `references`，规则通过 ID 复用证据。这样可以统一处理下述多对多和无传播边的情况。无需增加引用计数、独立存储服务或常驻的完整引用链。

第 13 篇的 `Reference.source` 适用于已解析、已选定上下文的结果。将这个结果直接按 ReferenceId 存成唯一记录，会覆盖另一个端的来源。建议保留以下信息。

| 逻辑关系 | 示例 | 需要回答的问题 |
| --- | --- | --- |
| 源码使用点 | R8、R9，各有 owner、location、usage、access，均通过本地绑定 I1 | 写在哪里，由谁以何种方式直接使用 |
| 绑定结果 | I1 在 Web 指向 WebButton，在 H5 指向 MobileButton | 这个使用点在当前目标引用谁，经哪个出口 |
| 传播规则 | WebButton → OrderActions 限 Web，MobileButton → OrderActions 限 H5 | 什么变化可以传到哪里 |
| 命中证据 | 两条规则都可以关联 R8 和 R9 | 为什么在当前目标命中这条规则 |

**对外仍可只返回 Reference。** 内部可复用已有的导入绑定与转发索引。文件内来源固定的引用可以直接存 source。命名空间访问还要结合成员路径，同一导入项的不同成员可能指向不同声明。无法解析时仍保留使用点、原始请求和诊断，不能凑出一个确定的 source。

同一语义使用点在一份快照内按 ReferenceId 计一次。按目标统计时用目标和 ReferenceId，按实现统计还需关注解析结果。若单个目标有多个候选来源，应标记歧义，不能把一次使用算成多次确定使用。不同提取配置改变了使用点的语义时，不能仅因行号相同就合并。

### 哪些情况会打破一条边对应一个使用点的假设

- 有使用点但没有所选类别的传播边。例如类型引用可被下线扫描查到，默认不进入运行时影响传播。
- 同一使用点可以参与多条规则。本例中两个端复用相同证据。同一端也可能把一次读取得到的值转发到多个输出成员。
- 插件可以根据框架约定连接一次状态写入与对应订阅。两者之间可能没有任何源码直接引用。保存插件来源和推断依据即可。

因此规则只引用证据 ID，证据要能回到对应的使用点、声明或插件依据。传播主循环只读取满足条件所需的字段。按特定出口查询时，先用绑定和证据筛选合格的规则或起点。生成解释时再取位置详情。

## 3. CodeSymbol 如何表达不同来源

保留一个节点类型。建议在 TypeScript 里让 `origin` 成为可辨识联合，区分来源，`kind` 继续表达函数、变量等语义。下表是字段约束，具体命名待定。

| 来源 | 必要身份 | 例子 |
| --- | --- | --- |
| declaration | 所属源码和声明锚点 | 私有 OrderActions、匿名默认导出 |
| file-execution | FileId，存在多种求值身份时附上下文 | 裸导入引发的文件初始化 |
| plugin | 插件实例、业务作用域和局部键，保留依据 | 框架生成的共享状态 |
| external | 已知外部边界、请求、出口和可确定的解析上下文 | 未纳入构图的依赖包导出 |

存在源码声明时优先复用原身份。只有需要独立寻址、作为传播端点或承接没有声明的使用点时，才引入额外节点。外部包无法确认实例一致时，不按同名合并。虚拟节点可以有关联证据，不能伪造声明位置。文件执行点与文件内导出共享 FileId，也不能据此自动连边。

例如业务插件发现 `handlers.confirm` 对外叫 `submit`，可能写入 `state.status`，而页面只订阅 `canSubmit`。若已有 OrderModel 声明，优先用它的成员路径。框架独立创建且可确认共享的状态容器才需要额外身份。

```text
OrderModel.handlers.confirm
  ├─ 可能写入 → OrderModel.state.status → OrderModel.computed.canSubmit → OrderActions
  └─ 对外暴露 → OrderModel.actions.submit → Toolbar
```

成员规则允许同一个符号的不同路径之间传播。处理环时保持路径与上下文，不能看到 from 等于 to 就丢弃。只需要展示所属页面、功能或埋点时使用 Fact。无需为每个业务标签增加节点。

## 4. 一份快照，三种不同寿命的数据

| 数据 | 例子 | 缺失或更新时的处理 |
| --- | --- | --- |
| 构图缓存 | 文件摘要、待链接句柄、插件中间产物 | 可以删除并重新构图。离线查询不能依赖它 |
| 不可变快照 | 清单、源码身份和行区间、链接结果、使用点、带条件的传播规则、业务事实、证据与诊断 | 缺少必需记录时拒绝依赖它的查询或明确标为不完整 |
| 可再生索引 | 由 owner 查使用点、由 source 查消费者、由 from 查出边 | 可随快照交付或在只读快照之外缓存。必须能仅由快照内容重建，不能重读源码 |

可独立重建是判断标准。例如行区间关联到哪个成员，需要提取期语义，应随快照保存。加快区间查找的排序结构可以重建。部署清单在这三者之外，由发布系统维护。

**离线使用的是产物。** CI 用业务需要的源码、配置和插件完成分析，生成 JSON。后续消费者直接读取结果。插件数量、加载顺序与执行过程属于生产端，读端不加载项目配置或插件。插件版本可作来源记录。自定义统计由业务 Consumer 读取已产出的事实计算。

### 持久化建议

首版只实现 JSON。保留 schemaVersion、snapshotId、分析范围和来源版本。使用快照内 ID 连接记录，避免循环对象和重复嵌套。Map、Set、邻接索引和查询队列留在内存。构图结果与从磁盘重开的结果使用同一套只读查询入口。未知的必需格式应明确报错。以下是查询逻辑需要的信息，首版允许完整读取 JSON。

| 操作 | 应当访问 | 无需预先展开 |
| --- | --- | --- |
| 列线上页面 | 目标挂载、页面事实 | 全部引用和传播规则 |
| 页面查直接组件 | 页面符号、owner 下的真实使用点及绑定 | 全仓影响路径 |
| 组件查使用位置 | 来源到绑定及使用点的索引，或等价的来源索引 | 所有页面的组件树 |
| 组件查影响 | 按来源分组的边和规则、目标条件、结果对应的事实 | 全部位置文本或完整链路 |
| 解释一条命中 | 命中规则的证据和位置 | 所有可能路径 |

后续如需 SQLite，可把按 ID 组织的记录导入表中，把规则与证据的多对多关联写入关联表，再按访问方向建立索引。数据齐备时不需要重跑 Babel 或业务插件。按需读取、批量遍历和真实规模的性能需要另行验证。先记录 JSON 体积、读取耗时和内存峰值，暂不开发第二个存储后端。

用第 14 篇 JSON 切片做了一次内存导入检查。把使用点、边、规则、证据关联、页面与挂载转成 SQLite 记录。JSON 和 SQL 查询都返回 R8、R9 的位置与来源、E6 的命中证据，且从 Button 或 Icon 出发都只命中 /erp/order。该切片只涉及根路径，未覆盖完整格式迁移或大图性能。

## 5. 可复算的离线实验

在本地 Node.js 22.22.3、SQLite 3.51.3 上手工写入上述关系，关闭数据库后只读重开。执行查询时不访问项目源码、Git、Babel 或插件。保留目标条件后，WebButton 只命中 /erp/order，MobileButton 只命中 /m/order。删除递归连接中的目标条件，WebButton 额外命中 /m/order。使用点 R8 和 R9 在视图中共有四条绑定结果。

这是关系正确性实验。它没有验证解析器、规则生成、跨目标切换或大仓性能。实验只含两个已知目标、静态且唯一的导入绑定、根路径值依赖和每条边一条规则。符号名称简写为 ID，行号仅为样例输入，省略了文件表。完整实现仍须按规则关联证据。

<details>
<summary>展开 SQLite 实验数据与递归查询</summary>

```sql
CREATE TABLE site(id TEXT PRIMARY KEY, owner TEXT, line INT, slot TEXT);
CREATE TABLE binding(slot TEXT, target TEXT, source TEXT,
                     PRIMARY KEY(slot, target));
CREATE TABLE edge(id TEXT PRIMARY KEY, src TEXT, dst TEXT, target TEXT);
CREATE TABLE evidence(edgeId TEXT, refId TEXT, PRIMARY KEY(edgeId, refId));
CREATE TABLE mount(target TEXT, component TEXT, path TEXT);
CREATE INDEX by_owner ON site(owner);
CREATE INDEX by_slot ON site(slot);
CREATE INDEX by_source ON binding(source, target);
CREATE INDEX by_src ON edge(src, target);

INSERT INTO site VALUES
 ('R8','OrderActions',8,'I1'), ('R9','OrderActions',8,'I1'),
 ('R11','OrderPage',16,'I2'), ('R12','QuickOrderPage',21,'I3');
INSERT INTO binding VALUES
 ('I1','web','WebButton'), ('I1','h5','MobileButton'),
 ('I2','web','OrderActions'), ('I3','h5','OrderActions');
INSERT INTO edge VALUES
 ('E1','WebButton','OrderActions','web'),
 ('E2','MobileButton','OrderActions','h5'),
 ('E3','OrderActions','OrderPage','web'),
 ('E4','OrderActions','QuickOrderPage','h5');
INSERT INTO evidence VALUES
 ('E1','R8'), ('E1','R9'), ('E2','R8'), ('E2','R9'),
 ('E3','R11'), ('E4','R12');
INSERT INTO mount VALUES
 ('web','OrderPage','/erp/order'), ('h5','QuickOrderPage','/m/order');

CREATE VIEW resolved AS
 SELECT s.id, s.owner, s.line, b.target, b.source
 FROM site s JOIN binding b ON s.slot = b.slot;
```

绑定参数 `:symbol = WebButton`、`:target = web` 后执行。比较时只删掉 `AND e.target = h.target`。本例中 UNION 对符号和目标组合去重，不保留路径列表。

```sql
WITH RECURSIVE hit(symbol, target) AS (
  SELECT :symbol, :target
  UNION
  SELECT e.dst, e.target FROM hit h
  JOIN edge e ON e.src = h.symbol AND e.target = h.target
)
SELECT DISTINCT m.path FROM hit h
JOIN mount m ON m.component = h.symbol AND m.target = h.target
ORDER BY m.path;
```

</details>

下一步可在 samples 中加入同一绑定的多层转发、缺失的 H5 解析、跨目标微前端桥接、同符号成员自环和不同插件版本。对每个样例分别验证单目标独立分析、联合构图后按目标查询及断开源码重开快照，结果和解释证据应该一致。
