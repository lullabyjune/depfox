import type { Frame } from './camera.ts'
import { fold, type Disclosure } from './cards.ts'

type Snapshot = { frame: Frame; signature: string }
// 只在收起后回到完全相同的展开组合时恢复视口，避免把后来打开的兄弟分支移出画面。
export class ExpansionHistory {
  open = new Map<string, Disclosure>()
  snapshots = new Map<string, Snapshot>()
  signature() {
    return [...this.open.keys()].join(';')
  }
  add(a: Disclosure, frame: Frame) {
    if (this.open.has(a.key)) return
    this.snapshots.set(a.key, { frame, signature: this.signature() })
    this.open.set(a.key, a)
  }
  remove(key: string) {
    const previous = this.snapshots.get(key)
    this.open = fold(this.open, key)
    for (const id of this.snapshots.keys()) if (!this.open.has(id)) this.snapshots.delete(id)
    if (previous?.signature === this.signature()) return previous.frame
  }
}
