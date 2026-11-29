# Hermes UI gateway spike findings

| Assertion | Assumption | Status | Evidence |
|---|---|---|---|
| A1 | tool.start / tool.progress / tool.complete join on payload.tool_id | confirmed | tool.start ids: ["toolu_012Q6YM7ib9xps2yFTSxPoKW"]; tool.complete ids: ["toolu_012Q6YM7ib9xps2yFTSxPoKW"]; no tool.progress fired, and its tool_id join rests on upstream tui_gateway/contracts/events.py:477-489 ToolProgressPayload.tool_id. |
| A2 | prompt message deltas carry turn_id, segment, offset and message.start carries turn_id | contradicted | message.start payload is {} (no turn_id); turn_id, segment, and offset ride on text deltas; {text:null} deltas mark tool boundaries; offsets are cumulative within a turn_id across tool calls. |
| A3 | approval request and settlement payload fields | confirmed | approval.request keys: ["choices","command","description","execution_generation","kind","prompt_id","timeout_s"] |
| A4 | clarify arrives as an event without server_requests capability | confirmed | clarify.request delivered as event with keys ["choices","execution_generation","kind","multi_select","prompt_id","question","timeout_s"] |
| A5 | image.attach_bytes result is accepted by prompt.submit attachments | confirmed | image.attach_bytes returned a fixture cache path and mime image/png; prompt.submit ended with message.complete |
| A6 | stored picker rows populate cwd, preview, last_active_at | confirmed | first stored picker row keys: ["cwd","git_branch","id","last_active_at","last_reply","message_count","model","pinned","preview","resolved_id","running","session_id","source","started_at","title","workspace"]; cwd, workspace, and preview can be null. |
| A7 | idle rename without expected_generation and delete with it succeed | confirmed | rename result: {"session_id":"local-d7861e78bb67b90b7249a8575104d1b839d4a0a86e8e6cf32c1c707a4d7bb187","revision":1,"execution_generation":0,"operation":"rename","title":"Hermes UI spike rename"}; idle delete succeeded |
| A8 | ensure lifecycle and no-gateway ticket exit code | confirmed | original listener python3.1 PID 23190 on 127.0.0.1:61966; tickets_exit=6 = ensure_exit=6; first post-stop ensure returned state:"draining" with exit 6; second ensure returned ready on 127.0.0.1:62073 |
| A9 | sessions.changed fires for a turn begun by another connection | confirmed | a fresh observer received sessions.changed after the pre-submit event mark |
| A10 | submitting client does not receive its own user text as an event | confirmed | renderable user-turn events containing the submitted text: 0; session.info.payload.pending[].text carried the queued text with statuses ["queued","started"]. |
| A11 | session.create subscription is immediately live | confirmed | session.create subscription_id: 26624963e13c49628dbe3d9f36d5461a; image.attach_bytes and prompt.submit were invoked without session.resume |

## Open questions

- 1. Event payload keys: answered by A1–A3 and recorded event JSONL files.
- 2. Clarify delivery: answered by A4 and `clarify.jsonl`.
- 3. image.attach_bytes: answered by A5 and `attach-image.json`.
- 4. picker: true row fields: answered by A6 and `list-stored-picker.json`.
- 5. Mutate payloads: answered by A7.
- 6. Self-start: answered by A8 and the A8 terminal captures.
- 7. Live-feed freshness: answered by A9.
- 8. `hermes gateway ensure` can return `state: "draining"` with exit 6 before a later ensure returns ready.

## Plan impact

- A2 needs no code change: the reducer already tolerates a missing `turn_id` and null `text`.
- A10 keeps optimistic user turns.
