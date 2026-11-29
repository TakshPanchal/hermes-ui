import { describe, expect, it } from 'vitest'
import { anonymizeFixture, anonymizeSessionRows, frameToEvent, parseHello } from '../../../scripts/gateway-session'

describe('parseHello', () => {
  it('projects the ticket server hello endpoint fields', () => {
    expect(
      parseHello(
        JSON.stringify({
          type: 'hello',
          protocol: 1,
          endpoint: {
            api_origin: 'http://127.0.0.1:43123',
            capabilities: ['session-authority-v1', 'event-replay-v1'],
            runtime_protocol: 1,
          },
        }),
      ),
    ).toEqual({
      apiOrigin: 'http://127.0.0.1:43123',
      capabilities: ['session-authority-v1', 'event-replay-v1'],
      runtimeProtocol: 1,
    })
  })

  it('rejects an error hello and a hello without an endpoint', () => {
    expect(() => parseHello('{"type":"error","error":{"code":"no_gateway"}}')).toThrow('no_gateway')
    expect(() => parseHello('{"type":"hello","protocol":1}')).toThrow('ticket hello is missing endpoint')
  })
})

describe('frameToEvent', () => {
  it('returns only event notification parameters', () => {
    const event = frameToEvent({
      jsonrpc: '2.0',
      method: 'event',
      params: {
        type: 'gateway.ready',
        payload: { session_authority: true },
        replay_epoch: 'epoch-1',
      },
    })

    expect(event).toMatchObject({ type: 'gateway.ready', replay_epoch: 'epoch-1' })
    expect(frameToEvent({ jsonrpc: '2.0', id: '1', result: { ok: true } })).toBeNull()
    expect(frameToEvent({ jsonrpc: '2.0', method: 'event', params: { payload: {} } })).toBeNull()
  })
})

describe('anonymizeSessionRows', () => {
  it('limits rows, redacts session data, and retains a nullable row', () => {
    const rows = anonymizeSessionRows(
      [
        {
          session_id: 'secret-a',
          id: 'secret-a',
          title: 'private',
          preview: 'private',
          last_reply: 'private',
          cwd: '/private',
          workspace: '/private',
          git_branch: 'feature/private',
          system_prompt: 'private instructions',
          skills: ['private-skill'],
          mcp_servers: [{ name: 'private-server' }],
        },
        { session_id: 'secret-b', id: 'secret-b', title: null, preview: null, last_reply: null, cwd: null, workspace: null, git_branch: null },
        { session_id: 'secret-c', id: 'secret-c', title: 'private', preview: 'private', last_reply: 'private', cwd: '/private', workspace: '/private', git_branch: 'feature/private' },
      ],
      2,
    )

    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      session_id: 'fixture-session-1',
      id: 'fixture-session-1',
      title: '[fixture]',
      preview: '[fixture]',
      last_reply: '[fixture]',
      cwd: '/tmp/hermes-ui-fixture',
      workspace: '/tmp/hermes-ui-fixture',
      git_branch: 'main',
      system_prompt: '[fixture system prompt]',
      skills: [],
      mcp_servers: [{ name: 'fixture-mcp' }],
    })
    expect(rows[1]).toMatchObject({ session_id: 'fixture-session-2', id: 'fixture-session-2', title: null, preview: null, last_reply: null, cwd: null, workspace: null, git_branch: null })
  })
})

describe('anonymizeFixture', () => {
  it('redacts nested gateway metadata while retaining its JSON shape', () => {
    expect(anonymizeFixture({
      info: {
        system_prompt: 'private instructions',
        skills: { private: ['skill'] },
        mcp_servers: [{ name: 'private-server' }],
        profile_id: '/Users/private/.hermes',
        cwd: '/Users/private/work',
      },
      attachment: { path: '/Users/private/.hermes/cache/images/upload.png' },
    })).toEqual({
      info: {
        system_prompt: '[fixture system prompt]',
        skills: [],
        mcp_servers: [{ name: 'fixture-mcp', status: 'unavailable' }],
        profile_id: 'fixture-profile',
        cwd: '/tmp/hermes-ui-fixture',
      },
      attachment: { path: '/tmp/hermes-ui-fixture/cache/upload.png' },
    })
  })
})
