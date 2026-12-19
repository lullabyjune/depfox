# Trace 实验与链接设计复盘

[返回设计索引](README.md) · 2026-12-17 · 本轮讨论记录。实验只隔离数据结构的成本，尚无真实业务仓库的性能结论。

## 1. 先区分三个问题

- **用户确认的旧版内存热点**是计算影响时记录的 impact Trace list。纯粹构图可以接受。旧项目的具体实现、堆快照及 16 GB 内存耗尽过程在此没有复现。
- 逐模块扫描消费者是另一项时间成本。出边索引可以直接定位候选，反向索引不解决路径复制。
- 文件内保留多少节点会改变状态、边和映射的规模。允许两端都是已保留 CodeSymbol 的文件内边。先固定 Trace 策略，再比较节点保留方式，避免把两种成本混为一谈。

## 2. 查询分开处理可达性与解释

```text
金额计算 → 列表列定义 ─┐
         → 导出列定义 ─┼→ useOrderTable → 订单页
         → 合计行配置 ─┘
```

假设三条路径以同一个影响状态进入 useOrderTable。下游传播一次就够了。若保存从根到当前的每一条完整路径，新增下一层汇合时旧路径会被再次复制。

| 需要回答的问题 | 查询时保存 | 输出时做什么 |
| --- | --- | --- |
| 哪些页面、模块受到影响 | 已访问的传播状态、待处理队列、结果集合 | 按业务身份去重 |
| 给每个目标一条原因 | 每状态一条 (前驱状态 ID, Edge ID)，一条边多条规则时还需匹配规则 ID | 对选中的目标回溯，按稳定顺序选择代表路径 |
| 目标还有哪些来源和解释 | 在需要时保留命中过滤条件的状态转移，或对指定起点在已建图上重查 | 返回共享子图，按需展开路径，标记循环、上限和截断 |
| 定位代码用法 | 直接引用位置 ID | 查询位置索引，与路径条数解耦 |

状态至少要区分 CodeSymbol、规范化成员路径和会改变后续传播的类别。若使用调用上下文、不同插件状态，也要纳入等价判断。相同状态的新前驱可以补记而无需重新展开。如果结果要求每条变更独立归因，仍需传播新增来源或按起点重查。不能在首次可达后丢失其余起点。

有环时共享前驱关系是图，不能默认当作树或 DAG。求一条路径可保留首次到达前驱。查看多条解释要有环检测、条数和深度预算。若路径随循环增长，需有归并规则和精度诊断。完整输出所有路径本身就可能呈指数增长，流式输出只能减少驻留，不能消除这部分时间。

## 3. 两个存储微实验

Windows，Node.js v22.22.3。每组独立进程，使用数字 ID，比较强制 GC 后的 heapUsed 增量，单位 MiB。每组一次，预分配的容器不计入增量。没有 AST、图链接、业务插件、索引加载或完整报告序列化。不能作为峰值 RSS、端到端运行时间或旧工具节省比例。

### 3.1 固定状态数，改变链深

24 万个状态分成互相独立的链。每个状态分别存到达它的完整数字数组或一个普通前驱对象。验证所有链尾能恢复相同的边序列。

| 链深 | 链数 | 各状态复制到达路径 | 记录一个前驱 |
| ---: | ---: | ---: | ---: |
| 8 | 30,000 | 19.23 | 9.16 |
| 24 | 10,000 | 33.88 | 9.16 |
| 48 | 5,000 | 55.85 | 9.16 |

### 3.2 固定 500 个终点，重复分叉再汇合

从一个根到 500 个独立分组。每组每轮分三支再汇回同一状态。实验特意让状态等价，不模拟实际字段筛选。每个顶点按拓扑序处理一次。全路径组保留每个状态的所有路径前缀，共享组只保留即时前驱，通过动态规划核对终点的路径数量。

| 汇合轮数 | 状态 / 转移 | 每终点路径数 | 全路径数组 | 单前驱 | 所有即时前驱 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 8,501 / 12,500 | 81 | 14.35 | 1.55 | 1.71 |
| 5 | 10,501 / 15,500 | 243 | 47.28 | 1.92 | 2.11 |

最后一组全路径保存 363,500 个非根路径数组。单前驱保留 10,500 个记录，仅能提供一个解释。共享全部前驱保留 15,500 个记录，在此无环图上能表示相同的路径集合。后两组未展开输出所有路径。若只保留最终结果的路径，或旧版 Trace 存储方式不同，数字会不同。

<details>
<summary>复现实验的 PowerShell 命令，只使用 Node 内置功能</summary>

```powershell
$probe=@'
const [mode,levels,width]=process.argv.slice(1)
const count=levels*width
const records=new Array(count)
global.hold=records
global.gc()
const before=process.memoryUsage().heapUsed
for(let i=0;i<count;i++){
  const parent=i<width?-1:i-width
  records[i]=mode==='full'? (parent<0?[i]:records[parent].concat(i)): {parent,edge:i}
}
global.gc()
const delta=(process.memoryUsage().heapUsed-before)/1048576
let sum=0
for(let i=count-width;i<count;i++){
  let path=[]
  if(mode==='full') path=records[i]
  else {
    for(let j=i;j>=0;j=records[j].parent) path.push(records[j].edge)
    path.reverse()
  }
  if(path.length!==Number(levels)) throw Error('depth')
  for(let k=0;k<path.length;k++){
    if(path[k]!==i-(levels-1-k)*width) throw Error('edge')
    sum+=path[k]
  }
}
console.log({mode,levels,width,count,MiB:delta.toFixed(2),sum})
'@
foreach($case in @(@(8,30000),@(24,10000),@(48,5000))){foreach($mode in 'full','parent'){node --expose-gc -e $probe $mode $case[0] $case[1]}}

$probe=@'
const [mode,waves]=process.argv.slice(1)
const groups=500
const vertices=1+groups*(1+waves*4)
const edges=[]
const out=Array.from({length:vertices},()=>[])
const link=(a,b)=>{out[a].push(edges.length);edges.push(b)}
const ends=[]
for(let i=0;i<groups;i++){
  let v=1+i*(1+waves*4)
  link(0,v)
  for(let j=0;j<waves;j++){
    for(let k=1;k<=3;k++){link(v,v+k);link(v+k,v+4)}
    v+=4
  }
  ends.push(v)
}
const records=Array.from({length:vertices},()=>[])
global.hold=[records,edges,out,ends]
global.gc()
const before=process.memoryUsage().heapUsed
let entries=0
if(mode==='all')records[0].push([])
for(let i=0;i<vertices;i++){
  for(const eid of out[i]){
    const target=records[edges[eid]]
    if(mode==='all'){for(const trace of records[i]){target.push(trace.concat(eid));entries++}}
    else if(mode==='dag'||target.length===0){target.push({parent:i,edge:eid});entries++}
  }
}
global.gc()
const m=(process.memoryUsage().heapUsed-before)/1048576
const counts=Array(vertices).fill(0)
counts[0]=1
for(let v=1;v<vertices;v++){
 if(!records[v].length)throw Error('missing')
 counts[v]=mode==='all'?records[v].length:records[v].reduce((n,r)=>n+counts[r.parent],0)
}
if(!ends.every(v=>counts[v]===(mode==='one'?1:3**waves))) throw Error('count')
console.log(mode,waves,vertices,edges.length,entries,m.toFixed(2),ends.length,counts[ends[0]])
'@
foreach($waves in 4,5){foreach($mode in 'all','one','dag'){node --expose-gc -e $probe $mode $waves}}
```

</details>

## 4. Edge 的两端始终为 CodeSymbol，链接前先记录待办

提案：不暴露第二套 Relation 图。文件分析阶段只在导入记录上挂一组待连接的消费者，包含目标 SymbolId、生成好的规则和可选位置 ID。来源已知时直接连边，来源未知时登记。所有文件的出口表齐备后，遍历待办，确定来源，再创建最终 Edge。按来源分组复用解析结果。既不回写全部导入 AST，也不全表替换已生成的边。

```ts
// packages/billing/src/money.ts
export function formatMoney(value: number) { /* ... */ }

// packages/billing/src/format/index.ts
export { formatMoney as render } from '../money'

// packages/billing/src/public.ts
export * from './format'

// packages/billing/src/index.ts
export * as pricing from './public'

// apps/erp/orders/columns.tsx
import { pricing as p } from '@company/billing'
export const amountColumn = { render: (row) => p.render(row.total) }
```

1. resolve 按挂载顺序完成包名、别名、子路径和入口定位。它解决来源文件，不负责求导出名的最终声明。
2. analyze 看到 p.render，绑定到本地导入项，在其下记录消费者 amountColumn.render、成员选择 render 和使用位置。业务插件可用本地绑定句柄，不依赖目标文件处理顺序。
3. link 处理待办。先解析 index 的 pricing 得到 public 的命名空间，再消费 render 这一段，沿星号转发和显式别名找到 money 中的 formatMoney。具体来源和路径规则齐备后写入 CodeSymbol → CodeSymbol 边。若仍有值成员后缀，留给路径规则。
4. graphReady 可查询最终身份。需要判断组件是否真正来自指定库的插件在 link 取得结果，可继续用原有 hook 顺序。普通路由和埋点插件不关心待办结构。

有一次对待办的遍历。最坏情况下待办可覆盖全部活跃导入及每个消费者，不能声称没有第二阶段成本。相同解析条件下复用 (目标模块, 导出名, 类型或值空间) 的完成结果。对不同解析条件隔离缓存。多层转发不需要逐个导入递归重走整条链。

### export * 与 export * as ns

- 普通星号不转发 default。显式导出优先。多个星号命中同一最终绑定可合并，命中不同绑定记歧义。保留导入和转发位置，供按某个旧导出名称下线时查询。
- 命名空间是一个具名出口。ns.x 可静态选择 x。ns.default 可显式访问目标模块的默认导出。ns[key]、枚举或把 ns 整体传走时，需保留命名空间依赖及候选成员关系，不能猜一个来源。可按模块共享一个命名空间 CodeSymbol，在构图期关联可见出口。
- 解析环按 (模块, 导出名) 跟踪当前分支，某条支路遇环不能让其他出口失效。不能将依赖当前调用栈的临时未命中缓存成全局失败。
- 基本语义对照 [ECMAScript ResolveExport](https://tc39.es/ecma262/multipage/ecmascript-language-scripts-and-modules.html#sec-resolveexport)。TypeScript、CommonJS、框架扩展另定规则。

### 引用最少记录什么

如果只查“哪几个 CodeSymbol 使用了 Button”，目标 SymbolId 足够描述邻接。要分辨同一函数里两处 JSX，每次使用都分配独立的 ReferenceId，记录文件和行区间，按来源建立索引，必要时保留转发入口身份。无需在 Edge 上复制名称、owner、整段源码和完整引用链。

## 5. 函数调用分开判断

以 `return { birthday: formatDate(user.birthday), name: user.name }` 为例。

1. 调用方可见的实参表达式读取 user.birthday，调用结果被放在返回对象的 birthday 字段。无需理解 formatDate 的内部实现即可产生一条可能依赖。不能据此证明它使用了这个参数。
2. 若能读到 `formatDate(x) { return x.year }`，可构造参数 0 的 year 到返回值的关系。若它总返回常量且无相关副作用，可消除此参数到返回值的依赖。跨调用点分别应用，避免无关入参相互污染。
3. 改 formatDate 函数体与改 user.birthday 是两种不同起点。前者要区分返回值变化、执行副作用、闭包捕获和异步回调。不能沿用参数规则断言函数体变化只影响某个字段。

## 6. 大型项目如何比较 B 与 C

这是节点保留策略的 B/C，与已经选定的构图期分析方案 A 属于两个维度。当前基线 B 保留全部顶层声明，包括私有变量。C 是后续实验，须保证离线起点、引用和解释等价，仅压缩可安全组合的局部关系，候选保留点包括业务锚点、环、无法等价合成的规则和压缩后映射数量暴涨的汇合点。判定时按实际可组合的成员映射估算，入度乘出度只能给出粗略提示。

真实验证要覆盖上千行业务文件、100–200 行导入、跨包转发、权限与字段配置、列表列定义、导出、批量操作、Hook、状态订阅、重复汇合与多入口。先选择有真实标注的工程样例。对同一批变更分别比较 B/C 的页面与模块集合、引用位置、成员归因、潜在项和诊断。再对比构图峰值、冻结驻留、查询增量、实际访问状态与转移、输出体积。不能用以上存储微实验决定最终保留策略。
