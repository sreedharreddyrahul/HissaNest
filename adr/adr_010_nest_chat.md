# ADR 10 — Ask Nest

Chat is optional. An authenticated resident starts a conversation for one selected Nest and month. The [HTTP contract](../src/contracts/chat.ts) distinguishes questions from explicit decisions. The [integration tests](../tests/integration/chat.test.ts) use synthetic data.

Use the app's in-process MCP tool registry and executor. The browser and OpenRouter never receive the database connection, OAuth grant, session cookie or provider key. This avoids a second OAuth login and keeps the remote Inspector endpoint isolated. Send only recent conversation text and bounded tool results to OpenRouter after the user chooses to send. Treat tool results and prior messages as untrusted. Default to private routing and offer a disclosed standard free route per message if unavailable. Limit turns, model calls, tokens and duration.

The model can propose one change per turn. A separate browser action confirms or rejects the server-generated preview. Recheck account, Nest, session, expiration and current effects. The same request ID cannot be used to commit twice. Keep chat text in memory only. Reuse short-lived MCP review storage, with a separate internal resource and no redeemable codes. Disable the feature if the key or configuration is absent. Do not enable it on a database without migrations 002 and 011.

## Operations

Configure the server only. Store OPENROUTER_API_KEY as a sensitive Vercel secret. NEST_CHAT_ENABLED=true enables dashboard discovery. OPENROUTER_MODEL defaults to z-ai/glm-5.3:free. Only named :free models are accepted and request, prompt and completion price caps are zero. If the private route is unavailable, a separate button retries that message with openrouter/free and discloses possible provider retention. No paid fallback is configured.

The app limits each account to 8 questions per minute and 20 per 24-hour window starting with the first request. NEST_CHAT_DAILY_LIMIT defaults to 100 questions per 24 hours across the deployment. Each question can use up to six completions, twelve tool calls and 42 seconds of provider time. OpenRouter may throttle earlier. MCP_WRITES_ENABLED enables proposals and decisions only after the review tables are installed. Disable chat and redeploy to roll back. No model key is needed during builds.

Verify GET /api/chat returns enabled and writes flags, anonymous POST returns 401, and a signed-in synthetic account can read a balance, review a proposed change and reject it without a ledger mutation. Verify acceptance updates the dashboard and duplicate decisions produce the same receipt. Avoid logging messages, headers, tool data or tokens.

References include OpenRouter's [chat quickstart](https://openrouter.ai/docs/cookbook/get-started/quickstart), [human review](https://openrouter.ai/docs/cookbook/building-agents/hitl-tools), [free routing](https://openrouter.ai/docs/cookbook/get-started/free-models-router-playground) and [MCP integration](https://openrouter.ai/docs/cookbook/coding-agents/mcp-servers).

## Incremental answers

Questions with `Accept: application/x-ndjson` receive newline-delimited JSON after authorization. Text deltas are provisional. A tool event clears any provisional preamble. Only a final validated reply enters history or displays a review. An error or interrupted connection discards the draft. Tool arguments, provider reasoning and raw errors stay off the wire. Cancellation aborts generation. Decisions and older clients retain JSON responses.

## Tool activity

A streamed tool event starts a numbered step. After a successful transaction the server sends its elapsed milliseconds and a bounded display projection of the inputs and result. Only selected fields from validated tools may appear. Never forward the provider stream, tool call IDs, cursors, grants, review URLs or internal arguments. Only the current browser conversation keeps this activity. It is excluded from model history. A proposal remains pending until a separate decision succeeds. Failed or stopped calls have no fabricated result.
