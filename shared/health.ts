export type HealthState = 'starting' | 'ready' | 'no-cli' | 'incompatible' | 'failed'

export interface Health {
  state: HealthState
  detail?: string
  reasonCode?: string
  found?: { protocol?: number; runtimeProtocol?: number; capabilities?: string[] }
  expected?: { protocol: number; runtimeProtocol: number; capabilities: string[] }
}
