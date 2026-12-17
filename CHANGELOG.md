# Changelog

## 1.0.0
- Initial baseline release of the official `openai` provider package (`provider.json` + `adapter.cjs`).
- Implemented OpenAI Chat Completions adapter (`https://api.openai.com/v1`) with Bearer authentication, `reasoning_effort` forwarding, `tool_choice: 'auto'` tool calling, SSE stream parsing, non-streaming response parsing, and `/models` discovery.
- Configured default models (`gpt-4.1`, `o3`, `o4-mini`, `gpt-4.1-mini`, `gpt-4o`) and `tierDefaults` (`reasoning`, `coding`, `fast`).
