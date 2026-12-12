import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

const MAX_CONTENT_LENGTH = 12000;

export function providerConfigured(configuration = env) {
  return Boolean(configuration.aiChatCompletionsUrl && configuration.aiApiKey && configuration.aiModel);
}

function responseContentText(content) {
  if (typeof content === 'string') return content;
  // Gemini's OpenAI-compatible layer normally returns a string, but some
  // compatible responses have returned text-part arrays. Accept text only.
  if (Array.isArray(content) && content.every((part) => part && typeof part.text === 'string')) {
    return content.map((part) => part.text).join('');
  }
  return null;
}

function logProviderDiagnostics({ status = null, contentType = null, payload = null, content = null }) {
  const keys = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? Object.keys(payload).slice(0, 30)
    : [];
  const finishReason = payload?.choices?.[0]?.finish_reason ?? null;
  const text = responseContentText(content);
  console.warn('AI provider response diagnostic', JSON.stringify({
    status,
    contentType,
    responseKeys: keys,
    finishReason,
    contentLength: typeof text === 'string' ? text.length : 0,
  }));
}

export function readJsonContent(payload) {
  const choice = payload?.choices?.[0];
  if (!choice || !choice.message || typeof choice.message !== 'object') {
    throw new AppError('The AI provider response did not contain a chat completion message.', 502, 'AI_UNEXPECTED_RESPONSE');
  }

  if (!Object.hasOwn(choice.message, 'content') || choice.message.content === null) {
    throw new AppError('The AI provider returned an empty response. Try again.', 502, 'AI_EMPTY_CONTENT');
  }
  const content = responseContentText(choice.message.content);
  if (content === null || content.length > MAX_CONTENT_LENGTH) {
    throw new AppError('The AI provider returned an unsupported response content format.', 502, 'AI_UNEXPECTED_RESPONSE');
  }
  if (!content.trim()) {
    throw new AppError('The AI provider returned an empty response. Try again.', 502, 'AI_EMPTY_CONTENT');
  }

  const unfenced = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(unfenced);
  } catch {
    throw new AppError('The AI provider response was not valid JSON. Try again.', 502, 'AI_MALFORMED_JSON');
  }
}

async function readResponsePayload(response) {
  const raw = await response.text();
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function requestAiJson({ system, user, maxTokens = 900 }) {
  if (!providerConfigured()) throw new AppError('AI assistance is unavailable until the server AI provider is configured. You can continue without it.', 503, 'AI_UNAVAILABLE');
  let url;
  try { url = new URL(env.aiChatCompletionsUrl); }
  catch { throw new AppError('AI provider configuration is invalid. Contact an administrator.', 503, 'AI_CONFIGURATION_ERROR'); }
  if (!['https:', 'http:'].includes(url.protocol) || (process.env.NODE_ENV === 'production' && url.protocol !== 'https:')) {
    throw new AppError('AI provider configuration must use HTTPS in production.', 503, 'AI_CONFIGURATION_ERROR');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.aiTimeoutMs);
  try {
    const response = await fetch(url, {
      method: 'POST', signal: controller.signal,
      headers: { Authorization: `Bearer ${env.aiApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: env.aiModel, temperature: 0.2, max_tokens: maxTokens, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    const contentType = response.headers?.get?.('content-type') || null;
    if (!response.ok) {
      logProviderDiagnostics({ status: response.status, contentType });
      throw new AppError(`The AI provider returned HTTP ${response.status}. Try again later.`, 502, 'AI_PROVIDER_HTTP_ERROR');
    }
    const payload = await readResponsePayload(response);
    if (payload === null) {
      logProviderDiagnostics({ status: response.status, contentType });
      throw new AppError('The AI provider returned malformed response data.', 502, 'AI_MALFORMED_RESPONSE');
    }
    try {
      return readJsonContent(payload);
    } catch (error) {
      // Include transport metadata while never logging response values or prompts.
      logProviderDiagnostics({ status: response.status, contentType, payload, content: payload?.choices?.[0]?.message?.content });
      throw error;
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error.name === 'AbortError') throw new AppError('The AI request timed out. Try again or continue without AI.', 504, 'AI_TIMEOUT');
    throw new AppError('The AI provider could not be reached. Try again later.', 502, 'AI_PROVIDER_ERROR');
  } finally { clearTimeout(timer); }
}
