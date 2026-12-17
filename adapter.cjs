'use strict';

/**
 * openai Provider Adapter (adapter.cjs)
 * Owns request URL/headers/body formatting, SSE chunk parsing, non-streaming response parsing,
 * and /models discovery at the provider plugin level.
 */

function normalizeRoot(baseUrl) {
  return String(baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
}

function hasVersionSuffix(root) {
  return /\/(v\d+(?:beta\d*)?|openai|gateway)$/i.test(root);
}

function buildRequest(input) {
  const root = normalizeRoot(input.baseUrl);
  const url = root.endsWith('/chat/completions')
    ? root
    : hasVersionSuffix(root)
      ? `${root}/chat/completions`
      : `${root}/v1/chat/completions`;

  const headers = { 'Content-Type': 'application/json' };
  const key = String(input.apiKey || '').trim();
  if (key) headers['Authorization'] = `Bearer ${key}`;

  const body = {
    model: input.model,
    stream: input.stream !== false,
    ...(input.effort ? { reasoning_effort: String(input.effort).toLowerCase().replace(/\s+/g, '_') } : {}),
    ...(input.tools && input.tools.length > 0 ? { tools: input.tools, tool_choice: 'auto' } : {}),
    messages: input.messages,
  };

  return { url, method: 'POST', headers, body };
}

function parseStreamLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed.startsWith('data:')) return null;
  const payload = trimmed.slice(5).trim();
  if (!payload || payload === '[DONE]') return { done: true };

  let parsed;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }

  const deltaObj = parsed.choices && parsed.choices[0] && parsed.choices[0].delta ? parsed.choices[0].delta : null;
  const toolCalls = deltaObj && Array.isArray(deltaObj.tool_calls)
    ? deltaObj.tool_calls.map((tc) => ({
        index: typeof tc.index === 'number' ? tc.index : 0,
        id: tc.id,
        name: tc.function && tc.function.name,
        argumentsDelta: tc.function && tc.function.arguments,
      }))
    : undefined;

  return {
    delta: deltaObj ? deltaObj.content || '' : '',
    reasoningDelta: deltaObj ? deltaObj.reasoning_content || deltaObj.reasoning || deltaObj.thinking || '' : '',
    ...(toolCalls ? { toolCalls } : {}),
    ...(parsed.usage ? { usage: parsed.usage } : {}),
  };
}

function parseResponse(rawJson) {
  const msg = (rawJson && rawJson.choices && rawJson.choices[0] && rawJson.choices[0].message) || {};
  const toolCalls = Array.isArray(msg.tool_calls)
    ? msg.tool_calls.map((tc, i) => ({
        id: String(tc.id || `call_${i}`),
        name: String((tc.function && tc.function.name) || ''),
        arguments: String((tc.function && tc.function.arguments) || '{}'),
      }))
    : [];
  return {
    content: typeof msg.content === 'string' ? msg.content : '',
    reasoning: typeof msg.reasoning_content === 'string' ? msg.reasoning_content : '',
    toolCalls,
    usage: rawJson && rawJson.usage ? rawJson.usage : undefined,
  };
}

function buildModelsRequest(baseUrl, apiKey) {
  const root = normalizeRoot(baseUrl);
  const url = hasVersionSuffix(root) ? `${root}/models` : `${root}/v1/models`;
  const headers = {};
  if (apiKey && String(apiKey).trim()) headers['Authorization'] = `Bearer ${String(apiKey).trim()}`;
  return { url, headers };
}

function parseModelsResponse(rawJson) {
  const list = Array.isArray(rawJson && rawJson.data) ? rawJson.data : [];
  return list
    .filter((m) => m && typeof m.id === 'string')
    .map((m) => ({ id: m.id, name: m.name || m.id }));
}

module.exports = {
  id: 'openai',
  buildRequest,
  parseStreamLine,
  parseResponse,
  buildModelsRequest,
  parseModelsResponse,
};
