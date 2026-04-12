/**
 * Cloudflare Worker – TTS Relay Proxy
 *
 * Proxies text-to-speech requests to the ElevenLabs streaming API and
 * relays chunked audio/mpeg back to the browser.  Keeps the ElevenLabs
 * API key server-side so it is never exposed in client code.
 *
 * Endpoints
 *   POST /tts   – JSON body { text, voiceId?, modelId? }
 *   GET  /tts   – query params ?text=…&voiceId=…&modelId=…
 *   OPTIONS /tts – CORS preflight
 *
 * Deploy
 *   cd tts-worker
 *   npx wrangler secret put ELEVENLABS_API_KEY   # paste your key
 *   npx wrangler deploy
 */

const DEFAULT_VOICE = 'EXAVITQu4vr4xnSDxMaL';   // "Sarah" – see https://elevenlabs.io/docs/voices
const DEFAULT_MODEL = 'eleven_multilingual_v2';
const OUTPUT_FORMAT = 'mp3_44100_128';

// CORS headers – restrict Allow-Origin to your GitHub Pages domain in production
function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function jsonError(message, status) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  });
}

async function handleTTS(text, voiceId, modelId, apiKey) {
  if (!text || !text.trim()) return jsonError('Missing "text" parameter', 400);
  if (!apiKey) return jsonError('ELEVENLABS_API_KEY not configured', 500);

  const voice = voiceId || DEFAULT_VOICE;
  const model = modelId || DEFAULT_MODEL;
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/stream?output_format=${OUTPUT_FORMAT}`;

  const upstream = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
      'Accept': 'audio/mpeg',
    },
    body: JSON.stringify({
      text: text.trim(),
      model_id: model,
    }),
  });

  if (!upstream.ok) {
    let detail = '';
    try { detail = await upstream.text(); } catch {}
    return jsonError(detail || `ElevenLabs returned ${upstream.status}`, upstream.status);
  }

  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': 'audio/mpeg',
      'Cache-Control': 'no-store',
      ...corsHeaders(),
    },
  });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    // CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (pathname === '/tts') {
      const apiKey = env.ELEVENLABS_API_KEY;

      if (request.method === 'POST') {
        let body;
        try { body = await request.json(); } catch { return jsonError('Invalid JSON body', 400); }
        return handleTTS(body.text, body.voiceId, body.modelId, apiKey);
      }

      if (request.method === 'GET') {
        const params = new URL(request.url).searchParams;
        return handleTTS(params.get('text'), params.get('voiceId'), params.get('modelId'), apiKey);
      }

      return jsonError('Method not allowed', 405);
    }

    return jsonError('Not found', 404);
  },
};
