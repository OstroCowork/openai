# OpenAI (`openai`)

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./provider.json)
[![Version](https://img.shields.io/badge/version-v1.0.0-green.svg)](./CHANGELOG.md)
[![Type](https://img.shields.io/badge/type-providers-purple.svg)](https://marketplace.ostrojs.com/providers/openai)
[![Category](https://img.shields.io/badge/category-cloud--llm-orange.svg)](https://marketplace.ostrojs.com/providers/openai)
[![Marketplace](https://img.shields.io/badge/Marketplace-providers%2Fopenai-0ea5e9.svg)](https://marketplace.ostrojs.com/providers/openai)
[![Team](https://img.shields.io/badge/team-%40OstroCowork%2Fproviders-181717.svg)](https://github.com/OstroCowork)

> Official OpenAI provider supporting GPT-4.1, o3, o4-mini, and GPT-4.1-mini with automatic prefix KV caching and reasoning effort control.

- **Marketplace**: [https://marketplace.ostrojs.com/providers/openai](https://marketplace.ostrojs.com/providers/openai)
- **Maintainer Team**: `@OstroCowork/providers`

## Endpoint & Protocol

| Field | Value |
| :--- | :--- |
| **Default Base URL** | `https://api.openai.com/v1` |
| **Provider Type / Protocol** | `openai` (OpenAI Chat Completions REST / SSE) |
| **Auth Type** | `bearer` |
| **Entry Point** | `adapter.cjs` |
| **Publisher Tier** | `official_default` |
| **Audience** | `system_only` |
| **Removable** | `true` |

## Adapter Implementation (`adapter.cjs`)

Exports `id: 'openai'` along with `buildRequest`, `parseStreamLine`, `parseResponse`, `buildModelsRequest`, and `parseModelsResponse`:

- **Request Formatting (`buildRequest`)**:
  - Normalizes `baseUrl` (default `https://api.openai.com/v1`) and detects versioned suffixes (`/v\d+(?:beta\d*)?|openai|gateway/`) via `hasVersionSuffix`, targeting `${root}/chat/completions` (or `${root}/v1/chat/completions` if unversioned, or `root` if already ending in `/chat/completions`).
  - Sets `Content-Type: application/json` and `Authorization: Bearer <apiKey>` when `apiKey` is provided.
  - Sends `{ model, stream: input.stream !== false, messages }`, forwards `reasoning_effort` (lowercased with spaces replaced by `_`) when `input.effort` is set, and includes `tools` with `tool_choice: 'auto'` when tools are present.
- **Streaming & SSE Parsing (`parseStreamLine`)**:
  - Parses `data:` SSE lines (`[DONE]` or empty payload returns `{ done: true }`).
  - Extracts `choices[0].delta.content` as `delta`, `reasoning_content || reasoning || thinking` as `reasoningDelta`, incremental `tool_calls` (`index`, `id`, `function.name`, `function.arguments`), and `parsed.usage` when present.
- **Non-Streaming Parsing (`parseResponse`)**:
  - Reads `choices[0].message` (`content`, `reasoning_content`, `tool_calls`) and returns `rawJson.usage`.
- **Model Discovery (`buildModelsRequest` / `parseModelsResponse`)**:
  - Queries `GET` `${root}/models` (or `${root}/v1/models` when unversioned) with optional `Authorization: Bearer <apiKey>`.
  - Maps `rawJson.data` entries to `{ id, name: m.name || m.id }`.

## Efforts & Capabilities

- **Supported Efforts**: `low`, `medium`, `high`
- **Tier Defaults**:
  - `reasoning`: `o3` (`effort: "high"`)
  - `coding`: `gpt-4.1` (`effort: "medium"`)
  - `fast`: `gpt-4.1-mini` (`effort: "low"`)

## Supported Models

| Model ID | Display Name | Default |
| :--- | :--- | :---: |
| `gpt-4.1` | GPT-4.1 | Yes |
| `o3` | OpenAI o3 (Reasoning) | No |
| `o4-mini` | OpenAI o4-mini | No |
| `gpt-4.1-mini` | GPT-4.1 Mini | No |
| `gpt-4o` | GPT-4o | No |

## Package Files

| File | Purpose |
| :--- | :--- |
| `provider.json` | Extension manifest, default models, tier defaults, and repository metadata |
| `adapter.cjs` | OpenAI Chat Completions request builder, SSE/response parser, and model discovery adapter |
| `README.md` | Package documentation |
| `CHANGELOG.md` | Version release history |

## Install

```text
ostro-cowork://install?type=providers&slug=openai&repo=https://github.com/OstroCowork/openai
```

---

© 2026 Amar Kumar Singh (OstroJS / Ostro Cowork) — Apache-2.0
