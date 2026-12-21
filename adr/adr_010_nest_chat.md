# ADR 10 — Ask Nest

Chat is optional. An authenticated resident starts a conversation for one selected Nest and month. The [HTTP contract](../src/contracts/chat.ts) accepts questions only. The [integration tests](../tests/integration/chat.test.ts) use synthetic data.

Use the app's in-process MCP tool registry and executor. The browser and OpenRouter never receive the database connection, OAuth grant, session cookie or provider key. This avoids a second OAuth login and keeps the remote Inspector endpoint isolated. Send only recent conversation text and bounded tool results to OpenRouter after the user chooses to send. Treat tool results and prior messages as untrusted. Default to private routing and offer a disclosed standard free route per message if unavailable. Limit turns, model calls, tokens and duration.

Ask Nest is read-only. It exposes the ten scoped reads and previews plus live merchant lookup. Its server never grants write scopes, creates proposals or accepts decisions. The external MCP integration has independent permissions. Chat messages stay in browser memory. Rate limiting still uses the application throttle table. No MCP grant or change tables are required for chat.

## Operations

Configure the server only. Store OPENROUTER_API_KEY as a sensitive Vercel secret. NEST_CHAT_ENABLED=true enables dashboard discovery. OPENROUTER_MODEL defaults to z-ai/glm-5.3:free. Only named :free models are accepted and request, prompt and completion price caps are zero. On a temporary provider failure, retry once through openrouter/free with the same zero retention, data collection and price restrictions, then keep that route for the rest of the turn. Users may opt in before sending or retry after a private routing failure with openrouter/free after a provider retention disclosure. No paid fallback is configured.

The three suggested questions and simple paid-total questions use scoped read tools directly. Their answers can appear in recent history on a later AI question. The app limits each account to 8 questions per minute and 20 AI questions per 24-hour window starting with the first request. NEST_CHAT_DAILY_LIMIT defaults to 100 AI questions per 24 hours across the deployment. Each question can use up to six completions plus one routing retry, twelve tool calls and 42 seconds of provider time. OpenRouter may throttle earlier. MCP_WRITES_ENABLED controls only external MCP connections. Disable chat and redeploy to roll back. No model key is needed during builds.

Verify GET /api/chat returns writes=false and anonymous POST returns 401. Check that a signed-in synthetic account can read balances and merchants, and that injected write calls and approval requests fail. Avoid logging messages, headers, tool data or tokens.

References include OpenRouter's [chat quickstart](https://openrouter.ai/docs/cookbook/get-started/quickstart), [human review](https://openrouter.ai/docs/cookbook/building-agents/hitl-tools), [free routing](https://openrouter.ai/docs/cookbook/get-started/free-models-router-playground) and [MCP integration](https://openrouter.ai/docs/cookbook/coding-agents/mcp-servers).

## Incremental answers

Questions with `Accept: application/x-ndjson` receive newline-delimited JSON after authorization. Text deltas are provisional. A tool event clears any provisional preamble. Only a final validated reply enters history. An error or interrupted connection discards the draft. Tool arguments, provider reasoning and raw errors stay off the wire. Cancellation aborts generation. Older clients retain JSON responses.

## Tool activity

A streamed tool event starts a numbered step. After a successful transaction the server sends its elapsed milliseconds and a bounded display projection of the inputs and result. Only selected fields from validated tools may appear. Never forward the provider stream, tool call IDs, cursors, grants, review URLs or internal arguments. Only the current browser conversation keeps this activity. It is excluded from model history. Failed or stopped calls have no fabricated result.
