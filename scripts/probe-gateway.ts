import { openLiveSession } from './gateway-session'

const session = await openLiveSession()
try {
  const stored = await session.request('session.list', { scope: 'stored', limit: 1, picker: true })
  const live = await session.request('session.list', { scope: 'live', limit: 1 })
  const ready = session.events.find((event) => event.type === 'gateway.ready')

  console.log(JSON.stringify(session.hello))
  console.log(JSON.stringify(ready?.payload ?? {}))
  console.log(
    JSON.stringify({
      storedPickerKeys: Object.keys(stored.sessions[0] ?? {}),
      liveKeys: Object.keys(live.sessions[0] ?? {}),
    }),
  )
} finally {
  await session.close()
}
