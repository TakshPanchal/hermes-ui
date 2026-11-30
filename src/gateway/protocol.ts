import type { BackendGatewayEventMap, CanonicalRpcMethods, RpcMethods } from './contract'
import type { ControlEventMap } from './control-events'

export const GATEWAY_PROTOCOL = 'hermes-gateway-v1'

/** Canonical methods, plus the verified-live legacy methods the canonical map lacks, plus the heartbeat
 *  the WS loop answers itself (tui_gateway/ws.py:716 → {ok: true}). */
export type Methods = CanonicalRpcMethods &
  Pick<RpcMethods, 'client.capabilities' | 'model.options' | 'session.active_list' | 'subagent.list' | 'cron.manage' | 'profiles.get_asset' | 'skills.manage'> & {
    'gateway.ping': { params: Record<string, never>; result: { ok: boolean } }
  }
export type MethodName = keyof Methods
export type ParamsOf<M extends MethodName> = Methods[M]['params']
export type ResultOf<M extends MethodName> = Methods[M]['result']

export type EventMap = Omit<BackendGatewayEventMap, keyof ControlEventMap> & ControlEventMap
export type EventName = keyof EventMap

/** One `event` notification's params (apps/shared/src/gateway-events.ts GatewayEvent, wire fields only). */
export interface GatewayEvent<K extends EventName = EventName> {
  type: K
  payload: EventMap[K]
  session_id?: string
  seq?: number
  execution_generation?: number
  authority_epoch?: number
  replay_epoch?: string
  admission_id?: string
}
export type AnyGatewayEvent = { [K in EventName]: GatewayEvent<K> }[EventName]
