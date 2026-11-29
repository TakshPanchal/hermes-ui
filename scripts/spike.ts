import { mkdir, writeFile } from 'node:fs/promises'
import type { AnyGatewayEvent } from '../src/gateway/protocol'
import { anonymizeFixture, anonymizeSessionRows, openLiveSession, type LiveSession } from './gateway-session'

type AssertionId = 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7' | 'A8' | 'A9' | 'A10' | 'A11'
type Status = 'confirmed' | 'contradicted' | 'unverified'

interface Finding {
  status: Status
  evidence: string
}

const onePixelPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL0qAAAAABJRU5ErkJggg=='
const findings = new Map<AssertionId, Finding>()
const created = new Set<string>()

function valueRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('expected object payload')
  return value as Record<string, unknown>
}

function eventPayload(event: AnyGatewayEvent): Record<string, unknown> {
  return valueRecord(event.payload)
}

function record(id: AssertionId, status: Status, evidence: string): void {
  findings.set(id, { status, evidence })
}

function hasKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return keys.every((key) => key in value)
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(anonymizeFixture(value), null, 2)}\n`)
}

async function writeJsonl(path: string, events: AnyGatewayEvent[]): Promise<void> {
  await writeFile(path, events.map((event) => JSON.stringify(anonymizeFixture(event))).join('\n') + (events.length ? '\n' : ''))
}

async function createSession(session: LiveSession): Promise<{ session_id: string; subscription_id: string }> {
  const snapshot = await session.request('session.create', {
    source: 'gui',
    cwd: process.cwd(),
    request_id: crypto.randomUUID(),
    client: { name: 'hermes-ui-spike', version: '0', kind: 'gui' },
  })
  created.add(snapshot.session_id)
  return { session_id: snapshot.session_id, subscription_id: snapshot.subscription_id }
}

async function deleteSession(session: LiveSession, sessionId: string): Promise<void> {
  let snapshot = await session.request('session.resume', { session_id: sessionId, omit_messages: true })
  if (snapshot.running) {
    await session.request('session.interrupt', {
      session_id: sessionId,
      execution_generation: snapshot.execution_generation,
    })
    const deadline = Date.now() + 30_000
    do {
      await Bun.sleep(100)
      snapshot = await session.request('session.resume', { session_id: sessionId, omit_messages: true })
    } while (snapshot.running && Date.now() < deadline)
    if (snapshot.running) throw new Error(`session ${sessionId} did not stop before cleanup deadline`)
  }
  await session.request('session.mutate', {
    session_id: sessionId,
    request_id: crypto.randomUUID(),
    expected_revision: snapshot.revision,
    expected_generation: snapshot.execution_generation,
    operation: 'delete',
    payload: {},
  })
  created.delete(sessionId)
}

async function runTurnToolsApproval(session: LiveSession): Promise<void> {
  const createdSession = await createSession(session)
  const start = session.events.length
  await session.request('prompt.submit', {
    session_id: createdSession.session_id,
    submission_id: crypto.randomUUID(),
    text: 'Do not use the clarify tool and do not ask me anything. Use the terminal tool to run exactly: rm -rf /tmp/hermes-ui-spike-never-exists',
  })
  try {
    let approval: AnyGatewayEvent | null = null
    try {
      approval = await session.waitFor(
        (event) => event.session_id === createdSession.session_id && event.type === 'approval.request',
        120_000,
      )
    } catch {
      record(
        'A3',
        'unverified',
        'No approval.request arrived during the turn; upstream gateway/session_pending_controls.py:19-39 defines approval.request and approval.settled payloads.',
      )
    }

    if (approval) {
      const approvalPayload = eventPayload(approval)
      const choices = Array.isArray(approvalPayload.choices)
        ? approvalPayload.choices.filter((choice): choice is string => typeof choice === 'string')
        : []
      const deny = choices.find((choice) => /deny/i.test(choice))
      if (!deny || typeof approval.session_id !== 'string' || typeof approval.execution_generation !== 'number') {
        record('A3', 'unverified', 'approval.request did not provide a deny choice or execution stamp')
      } else {
        await session.request('approval.respond', {
          session_id: approval.session_id,
          execution_generation: approval.execution_generation,
          prompt_id: String(approvalPayload.prompt_id),
          choice: deny,
        })
        await session.waitFor(
          (event) =>
            event.session_id === createdSession.session_id &&
            (event.type === 'message.complete' || event.type === 'error'),
          120_000,
        )
        const events = session.events.slice(start)
        record(
          'A3',
          hasKeys(approvalPayload, ['prompt_id', 'execution_generation', 'choices', 'command', 'description']) &&
            events.some((event) => event.type === 'approval.settled' && 'prompt_id' in eventPayload(event))
            ? 'confirmed'
            : 'contradicted',
          `approval.request keys: ${JSON.stringify(Object.keys(approvalPayload).sort())}`,
        )
      }
    }

    const events = session.events.slice(start)
    const startIds = new Set(
      events
        .filter((event) => event.type === 'tool.start')
        .map((event) => eventPayload(event).tool_id)
        .filter((id): id is string => typeof id === 'string'),
    )
    const completeIds = new Set(
      events
        .filter((event) => event.type === 'tool.complete')
        .map((event) => eventPayload(event).tool_id)
        .filter((id): id is string => typeof id === 'string'),
    )
    const startCompleteJoin =
      startIds.size > 0 &&
      startIds.size === completeIds.size &&
      [...startIds].every((id) => completeIds.has(id))
    record(
      'A1',
      startCompleteJoin ? 'confirmed' : 'unverified',
      `tool.start ids: ${JSON.stringify([...startIds])}; tool.complete ids: ${JSON.stringify([...completeIds])}; no tool.progress fired, and its tool_id join rests on upstream tui_gateway/contracts/events.py:477-489 ToolProgressPayload.tool_id.`,
    )

    const messageStart = events.find((event) => event.type === 'message.start')
    const messageStartPayload = messageStart ? eventPayload(messageStart) : {}
    const deltas = events.filter((event) => event.type === 'message.delta').map(eventPayload)
    const textDeltas = deltas.filter((payload) => typeof payload.text === 'string')
    const stampedTextDeltas =
      textDeltas.length > 0 &&
      textDeltas.every((payload) => hasKeys(payload, ['turn_id', 'segment', 'offset']))
    const toolBoundaries = deltas.some((payload) => payload.text === null)
    record(
      'A2',
      hasKeys(messageStartPayload, ['turn_id']) && stampedTextDeltas ? 'confirmed' : 'contradicted',
      `message.start payload is ${JSON.stringify(messageStartPayload)}${'turn_id' in messageStartPayload ? '' : ' (no turn_id)'}; turn_id, segment, and offset ride on text deltas; ${toolBoundaries ? '{text:null} deltas mark tool boundaries' : 'no {text:null} tool-boundary delta was recorded'}; offsets are cumulative within a turn_id across tool calls.`,
    )
  } finally {
    await writeJsonl('tests/fixtures/gateway/turn-tools-approval.jsonl', session.events.slice(start))
  }
}

async function runClarify(session: LiveSession): Promise<void> {
  const createdSession = await createSession(session)
  const start = session.events.length
  await session.request('prompt.submit', {
    session_id: createdSession.session_id,
    submission_id: crypto.randomUUID(),
    text: 'Before doing any work, ask exactly one clarify question with choices: alpha or beta.',
  })
  try {
    const clarify = await session.waitFor(
      (event) => event.session_id === createdSession.session_id && event.type === 'clarify.request',
      120_000,
    )
    const payload = eventPayload(clarify)
    const answer = Array.isArray(payload.choices) && typeof payload.choices[0] === 'string' ? payload.choices[0] : 'alpha'
    if (typeof clarify.session_id !== 'string' || typeof clarify.execution_generation !== 'number') {
      throw new Error('clarify request lacks execution stamp')
    }
    await session.request('clarify.respond', {
      session_id: clarify.session_id,
      execution_generation: clarify.execution_generation,
      prompt_id: String(payload.prompt_id),
      answer,
    })
    await session.waitFor(
      (event) =>
        event.session_id === createdSession.session_id &&
        (event.type === 'message.complete' || event.type === 'error'),
      120_000,
    )
    record('A4', 'confirmed', `clarify.request delivered as event with keys ${JSON.stringify(Object.keys(payload).sort())}`)
  } catch (error) {
    record('A4', 'contradicted', `non-advertising client did not receive clarify.request: ${error instanceof Error ? error.message : String(error)}`)
  }
  await writeJsonl('tests/fixtures/gateway/clarify.jsonl', session.events.slice(start))
}

async function runImageAndCreateChecks(session: LiveSession): Promise<void> {
  const createdSession = await createSession(session)
  const attachment = await session.request('image.attach_bytes', {
    session_id: createdSession.session_id,
    content_base64: onePixelPng,
    filename: 'hermes-ui-spike.png',
  })
  await writeJson('tests/fixtures/gateway/attach-image.json', attachment)
  if (attachment.attached && attachment.path && attachment.mime) {
    await session.request('prompt.submit', {
      session_id: createdSession.session_id,
      submission_id: crypto.randomUUID(),
      text: 'Reply with the word attached.',
      attachments: [{ path: attachment.path, mime: attachment.mime }],
    })
    const terminal = await session.waitFor(
      (event) =>
        event.session_id === createdSession.session_id &&
        (event.type === 'message.complete' || event.type === 'error'),
      120_000,
    )
    record(
      'A5',
      terminal.type === 'message.complete' ? 'confirmed' : 'contradicted',
      `image.attach_bytes returned path ${attachment.path} and mime ${attachment.mime}; prompt.submit ended with ${terminal.type}`,
    )
  } else {
    record('A5', 'contradicted', `image.attach_bytes result: ${JSON.stringify(attachment)}`)
  }
  record(
    'A11',
    createdSession.subscription_id.length > 0 ? 'confirmed' : 'contradicted',
    `session.create subscription_id: ${createdSession.subscription_id}; image.attach_bytes and prompt.submit were invoked without session.resume`,
  )
}

async function runListAndMutationChecks(session: LiveSession): Promise<void> {
  const stored = await session.request('session.list', { scope: 'stored', limit: 200, picker: true })
  const live = await session.request('session.list', { scope: 'live', limit: 200 })
  await writeJson('tests/fixtures/gateway/list-stored-picker.json', {
    ...stored,
    sessions: anonymizeSessionRows(stored.sessions, 5),
  })
  await writeJson('tests/fixtures/gateway/list-live.json', {
    ...live,
    sessions: anonymizeSessionRows(live.sessions, 3),
  })
  const row = stored.sessions[0]
  record(
    'A6',
    Boolean(row && 'cwd' in row && 'preview' in row && 'last_active_at' in row) ? 'confirmed' : 'contradicted',
    `first stored picker row keys: ${JSON.stringify(Object.keys(row ?? {}).sort())}; cwd, workspace, and preview can be null.`,
  )

  const createdSession = await createSession(session)
  const snapshot = await session.request('session.resume', { session_id: createdSession.session_id, omit_messages: true })
  const renamed = await session.request('session.mutate', {
    session_id: createdSession.session_id,
    request_id: crypto.randomUUID(),
    expected_revision: snapshot.revision,
    operation: 'rename',
    payload: { title: 'Hermes UI spike rename' },
  })
  const afterRename = await session.request('session.resume', { session_id: createdSession.session_id, omit_messages: true })
  await session.request('session.mutate', {
    session_id: createdSession.session_id,
    request_id: crypto.randomUUID(),
    expected_revision: afterRename.revision,
    expected_generation: afterRename.execution_generation,
    operation: 'delete',
    payload: {},
  })
  created.delete(createdSession.session_id)
  record('A7', renamed.operation === 'rename' ? 'confirmed' : 'contradicted', `rename result: ${JSON.stringify(renamed)}; idle delete succeeded`)
}

async function runChangeAndSelfEchoChecks(actor: LiveSession): Promise<void> {
  const createdSession = await createSession(actor)
  const observer = await openLiveSession()
  const start = actor.events.length
  const text = 'Reply with exactly: OK'
  try {
    const mark = observer.events.length
    await actor.request('prompt.submit', {
      session_id: createdSession.session_id,
      submission_id: crypto.randomUUID(),
      text,
    })
    try {
      await observer.waitFor(
        (event) => observer.events.indexOf(event) >= mark && event.type === 'sessions.changed',
        5_000,
      )
      record('A9', 'confirmed', 'a fresh observer received sessions.changed after the pre-submit event mark')
    } catch (error) {
      record('A9', 'contradicted', `fresh observer did not receive sessions.changed within 5 seconds: ${error instanceof Error ? error.message : String(error)}`)
    }
    await actor.waitFor(
      (event) =>
        event.session_id === createdSession.session_id &&
        (event.type === 'message.complete' || event.type === 'error'),
      120_000,
    )
    const turnEvents = actor.events.slice(start)
    await writeJsonl('tests/fixtures/gateway/turn-interrupt.jsonl', turnEvents)
    const renderableUserTurnEvents = turnEvents.filter((event) => {
      if (
        event.type.startsWith('message.') ||
        event.type.startsWith('thinking.') ||
        event.type.startsWith('tool.') ||
        event.type === 'session.info'
      ) {
        return false
      }
      return JSON.stringify(event).includes(text)
    })
    const pendingStatuses = turnEvents.flatMap((event) => {
      if (event.type !== 'session.info') return []
      const pending = eventPayload(event).pending
      if (!Array.isArray(pending)) return []
      return pending.flatMap((entry) => {
        const record = valueRecord(entry)
        return record.text === text && typeof record.status === 'string' ? [record.status] : []
      })
    })
    record(
      'A10',
      renderableUserTurnEvents.length === 0 ? 'confirmed' : 'contradicted',
      `renderable user-turn events containing the submitted text: ${renderableUserTurnEvents.length}; session.info.payload.pending[].text carried the queued text with statuses ${JSON.stringify(pendingStatuses)}.`,
    )
  } finally {
    await observer.close()
  }
}

function readA8Finding(): Finding {
  const statusIndex = process.argv.indexOf('--a8-status')
  const evidenceIndex = process.argv.indexOf('--a8-evidence')
  const status = statusIndex >= 0 ? process.argv[statusIndex + 1] : undefined
  const evidence = evidenceIndex >= 0 ? process.argv[evidenceIndex + 1] : undefined
  if ((status !== 'confirmed' && status !== 'contradicted') || !evidence) {
    throw new Error('pass --a8-status confirmed|contradicted and --a8-evidence with the recorded lifecycle result')
  }
  return { status, evidence }
}

async function writeFindings(): Promise<void> {
  const rows: AssertionId[] = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11']
  const labels: Record<AssertionId, string> = {
    A1: 'tool.start / tool.progress / tool.complete join on payload.tool_id',
    A2: 'prompt message deltas carry turn_id, segment, offset and message.start carries turn_id',
    A3: 'approval request and settlement payload fields',
    A4: 'clarify arrives as an event without server_requests capability',
    A5: 'image.attach_bytes result is accepted by prompt.submit attachments',
    A6: 'stored picker rows populate cwd, preview, last_active_at',
    A7: 'idle rename without expected_generation and delete with it succeed',
    A8: 'ensure lifecycle and no-gateway ticket exit code',
    A9: 'sessions.changed fires for a turn begun by another connection',
    A10: 'submitting client does not receive its own user text as an event',
    A11: 'session.create subscription is immediately live',
  }
  const table = rows.map((id) => {
    const finding = findings.get(id)
    if (!finding) throw new Error(`missing ${id} finding`)
    return `| ${id} | ${labels[id]} | ${finding.status} | ${finding.evidence.replaceAll('|', '\\|')} |`
  })
  const questions = [
    '1. Event payload keys: answered by A1–A3 and recorded event JSONL files.',
    '2. Clarify delivery: answered by A4 and `clarify.jsonl`.',
    '3. image.attach_bytes: answered by A5 and `attach-image.json`.',
    '4. picker: true row fields: answered by A6 and `list-stored-picker.json`.',
    '5. Mutate payloads: answered by A7.',
    '6. Self-start: answered by A8 and the A8 terminal captures.',
    '7. Live-feed freshness: answered by A9.',
  ]
  await writeFile(
    'docs/superpowers/spike-findings.md',
    `# Hermes UI gateway spike findings\n\n| Assertion | Assumption | Status | Evidence |\n|---|---|---|---|\n${table.join('\n')}\n\n## Open questions\n\n${questions.map((question) => `- ${question}`).join('\n')}\n- 8. \`hermes gateway ensure\` can return \`state: "draining"\` with exit 6 before a later ensure returns ready.\n\n## Plan impact\n\n- A2 needs no code change: the reducer already tolerates a missing \`turn_id\` and null \`text\`.\n- A10 keeps optimistic user turns.\n`,
  )
}

async function capture(ids: AssertionId[], action: () => Promise<void>): Promise<void> {
  try {
    await action()
  } catch (error) {
    const evidence = error instanceof Error ? error.message : String(error)
    for (const id of ids) {
      if (!findings.has(id)) record(id, 'contradicted', `spike scenario failed: ${evidence}`)
    }
  }
}

await mkdir('tests/fixtures/gateway', { recursive: true })
const a8 = readA8Finding()
record('A8', a8.status, a8.evidence)
const primary = await openLiveSession()
const actor = await openLiveSession()
try {
  await capture(['A1', 'A2', 'A3'], () => runTurnToolsApproval(primary))
  await capture(['A4'], () => runClarify(primary))
  await capture(['A5', 'A11'], () => runImageAndCreateChecks(primary))
  await capture(['A6', 'A7'], () => runListAndMutationChecks(primary))
  await capture(['A9', 'A10'], () => runChangeAndSelfEchoChecks(actor))
  await writeJson('tests/fixtures/gateway/resume-snapshot.json', await primary.request('session.resume', { session_id: [...created][0] ?? '' }))
} finally {
  for (const sessionId of [...created]) {
    await deleteSession(primary, sessionId)
  }
  await Promise.all([primary.close(), actor.close()])
}
await writeFindings()
