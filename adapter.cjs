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
    ...(Number(input.maxTokens) > 0 ? { max_tokens: Number(input.maxTokens) } : {}),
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

function heuristicTiers(list, fallback) {
  const pick = (regex) => list.find((m) => regex.test(m));
  const reasoningModel = pick(/(o[134](-pro|-mini)?|gpt-5(?!-mini|-nano)|gpt-4\.5|pro\b|reason)/i) || fallback;
  const codingModel = pick(/(codex|gpt-4\.1(?!-mini|-nano)|gpt-4o(?!-mini)|coder)/i) || fallback;
  const fastModel = pick(/(nano\b|mini\b|3\.5-turbo|fast|instant)/i) || fallback;
  return {
    reasoning: { modelId: reasoningModel, effort: 'high' },
    coding: { modelId: codingModel, effort: 'medium' },
    fast: { modelId: fastModel, effort: 'low' },
  };
}

function clampSuggestionSet(obj, list, fallbackSet, allowed, defaultModel) {
  let validCount = 0;
  const pickSlot = (tier, defEffort) => {
    const raw = obj && obj[tier];
    const id = raw && typeof raw.modelId === 'string' ? raw.modelId.trim() : '';
    const eff = raw && typeof raw.effort === 'string' ? raw.effort.trim().toLowerCase() : '';
    const effort = eff === 'low' || eff === 'medium' || eff === 'high' ? eff : defEffort;
    if (id && allowed.has(id)) {
      validCount += 1;
      return { modelId: id, effort };
    }
    const fb = fallbackSet[tier] && allowed.has(fallbackSet[tier].modelId) ? fallbackSet[tier].modelId : defaultModel;
    return { modelId: fb, effort };
  };
  const set = {
    reasoning: pickSlot('reasoning', 'high'),
    coding: pickSlot('coding', 'medium'),
    fast: pickSlot('fast', 'low'),
  };
  return validCount > 0 ? set : null;
}

async function suggestTiers(req, fetchFn) {
  const imported = Array.isArray(req && req.importedModels) ? req.importedModels : Array.isArray(req) ? req : [];
  const list = Array.from(new Set(imported.map((m) => String(m || '').trim()).filter(Boolean)));
  if (list.length === 0) throw new Error('No imported models found for this provider. Fetch or add models first.');
  const allowed = new Set(list);
  const rawDefault = req && typeof req.defaultModel === 'string' ? req.defaultModel.trim() : '';
  const fallback = rawDefault && allowed.has(rawDefault) ? rawDefault : list[0];
  const pluginSet = heuristicTiers(list, fallback);
  const cleanUrl = req && typeof req.baseUrl === 'string' ? req.baseUrl.trim() : '';
  const cleanKey = req && typeof req.apiKey === 'string' ? req.apiKey.trim() : '';
  const providerId = (req && req.providerId) || 'openai';
  const httpFetch = typeof fetchFn === 'function' ? fetchFn : fetch;

  if (cleanUrl && cleanKey) {
    try {
      const httpReq = buildRequest({
        baseUrl: cleanUrl,
        apiKey: cleanKey,
        model: fallback,
        stream: false,
        effort: 'low',
        tools: [],
        messages: [
          { role: 'system', content: 'Return strict JSON only. Use only model IDs listed by the user.' },
          {
            role: 'user',
            content:
              `Classify ONLY from these imported model IDs into reasoning/coding/fast tiers: ${JSON.stringify(list)}\n` +
              'Every "modelId" MUST be copied verbatim from the array above. ' +
              'Respond ONLY with raw JSON: {"reasoning":{"modelId":"...","effort":"high"},"coding":{"modelId":"...","effort":"medium"},"fast":{"modelId":"...","effort":"low"}}',
          },
        ],
      });
      const res = await httpFetch(httpReq.url, {
        method: httpReq.method,
        headers: httpReq.headers,
        body: JSON.stringify(httpReq.body),
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const parsed = parseResponse(await res.json());
        const clean = String(parsed.content || '').replace(/```json|```/gi, '').trim();
        const start = clean.indexOf('{');
        const end = clean.lastIndexOf('}');
        if (start !== -1 && end > start) {
          const obj = JSON.parse(clean.slice(start, end + 1));
          const aiSet = clampSuggestionSet(obj, list, pluginSet, allowed, fallback);
          if (aiSet) return { tierMap: { providerId, ...aiSet }, source: 'ai', usedProvider: 'openai', usedModel: fallback };
        }
      }
    } catch {
      // fall back to plugin heuristic
    }
  }
  return { tierMap: { providerId, ...pluginSet }, source: 'plugin' };
}

function applyPromptCache(input) {
  const nextBody = { ...(input.body || {}) };
  let cacheApplied = false;
  if (nextBody.stream === true) {
    nextBody.stream_options = { include_usage: true };
    cacheApplied = true;
  }
  if (input.cacheKey) {
    nextBody.prompt_cache_key = input.cacheKey;
    cacheApplied = true;
  }
  if (input.toolChoice && Array.isArray(nextBody.tools) && nextBody.tools.length > 0) {
    nextBody.tool_choice = input.toolChoice;
  }
  return { body: nextBody, headers: input.headers, cacheApplied };
}

module.exports = {
  id: 'openai',
  buildRequest,
  applyPromptCache,
  parseStreamLine,
  parseResponse,
  buildModelsRequest,
  parseModelsResponse,
  suggestTiers,
};
