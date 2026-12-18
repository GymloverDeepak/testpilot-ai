// Google Gemini access through the official @google/genai SDK. Backend only.
//
// Safety rules enforced here:
// - The API key comes from server/.env and is never returned, stored or logged.
// - No tools, function calling, URL context or search are ever configured, so the
//   model can only return text.
// - Every call has a hard timeout and an output size limit.
// - Provider error messages are mapped to fixed, user-safe messages.
import { GoogleGenAI, ApiError as GenAiApiError } from '@google/genai';

import env from '../config/env.js';
import ApiError from '../utils/ApiError.js';

const MAX_RESPONSE_CHARS = 200000;

// Tests replace the network layer with a mock fetch; production uses the SDK's default.
let fetchOverride = null;

/** For automated tests only: route SDK HTTP requests to `fetchImpl` (null restores the default). */
export function setGeminiFetchForTests(fetchImpl) {
  fetchOverride = fetchImpl;
}

export const isGeminiConfigured = () => Boolean(env.geminiApiKey);

/** Public status: never includes the key. */
export function getGeminiStatus() {
  return { configured: isGeminiConfigured(), model: env.geminiModel, timeoutSeconds: Math.round(env.geminiTimeoutMs / 1000) };
}

export function assertGeminiConfigured() {
  if (!isGeminiConfigured()) {
    throw new ApiError(
      503,
      'Gemini is not configured. Add GEMINI_API_KEY to server/.env and restart the backend.',
      { code: 'GEMINI_NOT_CONFIGURED' }
    );
  }
}

function createClient() {
  return new GoogleGenAI({
    apiKey: env.geminiApiKey,
    httpOptions: {
      timeout: env.geminiTimeoutMs,
      retryOptions: { attempts: 1 }, // retries are decided by the caller, never silently
      ...(fetchOverride && { fetch: fetchOverride }),
    },
  });
}

/** Runs an SDK call with a hard deadline, whether or not the SDK honours the abort signal. */
async function withTimeout(run) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ApiError(504, 'Gemini did not respond in time. Try again, or request fewer test cases.', { code: 'GEMINI_TIMEOUT' }));
    }, env.geminiTimeoutMs);
  });
  try {
    return await Promise.race([run(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** Maps SDK and network errors to safe ApiErrors. Provider messages are not passed through. */
function toSafeError(err) {
  if (err instanceof ApiError) return err;
  if (err instanceof GenAiApiError) {
    const status = err.status;
    if (status === 429) {
      return new ApiError(429, 'Gemini quota or rate limit reached. Wait a minute and try again, or check your Gemini plan.', {
        code: 'GEMINI_RATE_LIMITED',
      });
    }
    // Gemini reports an invalid key as HTTP 400 with reason API_KEY_INVALID.
    if (status === 401 || status === 403 || (status === 400 && /API_KEY_INVALID|API key not valid/i.test(err.message || ''))) {
      return new ApiError(502, 'Gemini rejected the API key. Check GEMINI_API_KEY in server/.env.', { code: 'GEMINI_AUTH_FAILED' });
    }
    if (status === 404) {
      return new ApiError(502, `The Gemini model "${env.geminiModel}" was not found. Check GEMINI_MODEL in server/.env.`, {
        code: 'GEMINI_MODEL_NOT_FOUND',
      });
    }
    if (status === 400) {
      return new ApiError(502, 'Gemini could not process the request. Check GEMINI_MODEL, or try again with fewer test cases.', {
        code: 'GEMINI_BAD_REQUEST',
      });
    }
    return new ApiError(502, 'Gemini is temporarily unavailable. Try again in a few minutes.', { code: 'GEMINI_UNAVAILABLE' });
  }
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError') {
    return new ApiError(504, 'Gemini did not respond in time. Try again, or request fewer test cases.', { code: 'GEMINI_TIMEOUT' });
  }
  return new ApiError(502, 'Could not reach Gemini. Check the server internet connection and try again.', { code: 'GEMINI_UNREACHABLE' });
}

/** Logs a provider failure without request content or the key. */
function logFailure(operation, err) {
  const detail = err instanceof GenAiApiError ? `HTTP ${err.status}` : err?.name || 'error';
  console.warn(`[gemini] ${operation} failed (${detail}) model=${env.geminiModel}`);
}

/**
 * Asks Gemini for structured JSON.
 * @returns {Promise<{text: string, finishReason: string|null, usage: object|null}>}
 */
export async function generateStructuredJson({ systemInstruction, userText, responseJsonSchema, maxOutputTokens, temperature = 0.3 }) {
  assertGeminiConfigured();
  const client = createClient();
  let response;
  try {
    response = await withTimeout((abortSignal) =>
      client.models.generateContent({
        model: env.geminiModel,
        contents: [{ role: 'user', parts: [{ text: userText }] }],
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseJsonSchema,
          maxOutputTokens,
          temperature,
          candidateCount: 1,
          abortSignal,
          // No `tools`, `toolConfig` or URL access: the model can only answer with text.
        },
      })
    );
  } catch (err) {
    const safe = toSafeError(err);
    logFailure('generateContent', err);
    throw safe;
  }

  if (response?.promptFeedback?.blockReason) {
    throw new ApiError(502, 'Gemini declined to process this project context. Review the uploaded documents and try again.', {
      code: 'GEMINI_BLOCKED',
    });
  }
  const candidate = response?.candidates?.[0];
  const finishReason = candidate?.finishReason || null;
  if (finishReason === 'SAFETY' || finishReason === 'PROHIBITED_CONTENT' || finishReason === 'BLOCKLIST') {
    throw new ApiError(502, 'Gemini stopped the response for safety reasons. Review the uploaded documents and try again.', {
      code: 'GEMINI_BLOCKED',
    });
  }

  let text = '';
  try {
    text = response.text || '';
  } catch {
    text = '';
  }
  if (text.length > MAX_RESPONSE_CHARS) text = text.slice(0, MAX_RESPONSE_CHARS); // will fail JSON parsing => repair path
  return { text, finishReason, usage: response?.usageMetadata || null };
}

/**
 * Connectivity check: looks up the configured model (no text generation, no project data sent).
 */
export async function testGeminiConnection() {
  assertGeminiConfigured();
  const client = createClient();
  try {
    const model = await withTimeout((abortSignal) => client.models.get({ model: env.geminiModel, config: { abortSignal } }));
    return {
      reachable: true,
      model: env.geminiModel,
      displayName: typeof model?.displayName === 'string' ? model.displayName.slice(0, 100) : null,
    };
  } catch (err) {
    const safe = toSafeError(err);
    logFailure('models.get', err);
    throw safe;
  }
}
