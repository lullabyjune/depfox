import { useEffect, type ComponentType } from 'react'
import { useTenant } from '@ops/order'

export function withPermission(permission: string) {
  return function secure(Screen: ComponentType) {
    return function PermissionGate() {
      const { permitted } = useTenant()
      if (!permitted.includes(permission)) return <p>Access denied</p>
      return <Screen />
    }
  }
}

export function withAudit(Screen: ComponentType) {
  return function AuditedScreen() {
    const { contract } = useTenant()
    useEffect(() => {
      document.title = 'Order ' + contract
    }, [contract])
    return <Screen />
  }
}
