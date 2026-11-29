#!/usr/bin/env bun
import { appendFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'

const env = process.env
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const log = async (path: string | undefined, value: string) => { if (path) await appendFile(path, `${value}\n`) }

await log(env.FAKE_HERMES_LOG, JSON.stringify(process.argv.slice(2)))

const [group, command, ...args] = process.argv.slice(2)
if (group === 'gateway' && command === 'ensure') {
  await sleep(Number(env.FAKE_ENSURE_DELAY_MS ?? '0'))
  console.log(JSON.stringify({
    state: Number(env.FAKE_ENSURE_EXIT ?? '0') === 0 ? 'ready' : 'inaccessible',
    reason_code: env.FAKE_ENSURE_REASON ?? null,
    detail: env.FAKE_ENSURE_DETAIL ?? null,
    endpoint: {
      api_origin: env.FAKE_GATEWAY_ORIGIN ?? 'http://127.0.0.1:9',
      authority_epoch: 1,
      capabilities: ['durable-admission-v1', 'event-replay-v1', 'session-authority-v1'],
      runtime_protocol: 1,
      instance_id: 'fake',
    },
  }))
  process.exit(Number(env.FAKE_ENSURE_EXIT ?? '0'))
}

if (group === 'gateway' && command === 'tickets' && args.join(' ') === '--serve --json') {
  if (env.FAKE_TICKETS_EXIT !== undefined) {
    console.log(JSON.stringify({ type: 'error', error: { code: 'absent', reason_code: null, message: 'no gateway' } }))
    process.exit(Number(env.FAKE_TICKETS_EXIT))
  }

  console.log(JSON.stringify({
    type: 'hello',
    protocol: Number(env.FAKE_TICKETS_PROTOCOL ?? '1'),
    endpoint: {
      api_origin: env.FAKE_GATEWAY_ORIGIN,
      capabilities: (env.FAKE_CAPABILITIES ?? 'durable-admission-v1,event-replay-v1,session-authority-v1').split(','),
      runtime_protocol: Number(env.FAKE_RUNTIME_PROTOCOL ?? '1'),
      instance_id: 'fake',
      authority_epoch: 1,
    },
  }))

  let ticket = 0
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
  for await (const line of input) {
    const request = JSON.parse(line)
    if (env.FAKE_TICKET_UNAVAILABLE === '1') {
      console.log(JSON.stringify({ id: request.id, ok: false, error: { code: 'ticket_unavailable', message: 'gateway refused the ticket' } }))
    } else {
      ticket += 1
      const value = `fake-${ticket}`
      await log(env.FAKE_TICKET_LOG, value)
      console.log(JSON.stringify({ id: request.id, ok: true, ticket: value, expires_in: 30 }))
    }
  }
  process.exit(0)
}

process.exit(64)
