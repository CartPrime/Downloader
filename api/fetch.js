const SAVER_API_KEY =
  process.env.SAVER_API_KEY ||
  "sk_mx7ores3_b74458c697d2174fe653d701cc938058500f994b8788394685155d3ffcc9225f";
const SAVER_API_BASE = "https://saverapi.net";
const ENDPOINT_PATH = "/api/all-in-one-downloader-api";

function isAudioUrl(url) {
  return /\.(mp3|m4a|aac|ogg|wav|opus)(\?|&|$)/i.test(url);
}

function isVideoUrl(url) {
  return /\.(mp4|webm|mov|m3u8|3gp|flv|mkv)(\?|&|$)/i.test(url);
}

function collectMedia(data, state = { mp4: "", mp3: "", fallback: "" }, depth = 0) {
  if (!data || depth > 9) return state;

  if (typeof data === "string" && /^https?:\/\/.+/i.test(data)) {
    if (isAudioUrl(data) && !state.mp3) {
      state.mp3 = data;
    } else if (isVideoUrl(data) && !state.mp4) {
      state.mp4 = data;
    } else if (!state.fallback) {
      state.fallback = data;
    }
    return state;
  }

  if (Array.isArray(data)) {
    for (const item of data) {
      collectMedia(item, state, depth + 1);
    }
    return state;
  }

  if (typeof data === "object") {
    for (const [key, val] of Object.entries(data)) {
      const k = key.toLowerCase();

      if (typeof val === "string" && /^https?:\/\//i.test(val)) {
        const looksLikeAudio =
          k.includes("mp3") ||
          k.includes("audio") ||
          k.includes("sound") ||
          isAudioUrl(val);

        const looksLikeVideo =
          k.includes("mp4") ||
          k.includes("video") ||
          isVideoUrl(val);

        if (looksLikeAudio && !looksLikeVideo && !state.mp3) {
          state.mp3 = val;
        } else if (looksLikeVideo && !state.mp4) {
          state.mp4 = val;
        } else if (
          (k.includes("download") || k.includes("media") || k.includes("url") || k.includes("link")) &&
          !state.mp4 &&
          !looksLikeAudio
        ) {
          state.mp4 = val;
        } else if (!state.fallback) {
          state.fallback = val;
        }
      } else {
        collectMedia(val, state, depth + 1);
      }
    }
  }

  return state;
}

function findTitle(data) {
  if (!data || typeof data !== "object") return "Media Ready to Download";
  return (
    data.title ||
    (data.data && data.data.title) ||
    (data.result && data.result.title) ||
    "Media Ready to Download"
  );
}

function safeJsonParse(text) {
  const trimmed = (text || "").trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return null;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed." });
  }

  const targetUrl = req.body && typeof req.body.url === "string" ? req.body.url.trim() : "";
  if (!targetUrl) {
    return res.status(400).json({ success: false, error: "Please provide a link." });
  }

  try {
    new URL(targetUrl);
  } catch {
    return res.status(400).json({ success: false, error: "Invalid link format." });
  }

  const paramVariants = [
    `url=${encodeURIComponent(targetUrl)}&api_key=${encodeURIComponent(SAVER_API_KEY)}`,
    `url=${encodeURIComponent(targetUrl)}&key=${encodeURIComponent(SAVER_API_KEY)}`,
    `link=${encodeURIComponent(targetUrl)}&api_key=${encodeURIComponent(SAVER_API_KEY)}`
  ];

  for (const queryString of paramVariants) {
    try {
      const fullUrl = `${SAVER_API_BASE}${ENDPOINT_PATH}?${queryString}`;
      const apiRes = await fetch(fullUrl, {
        method: "GET",
        headers: {
          "Accept": "application/json",
          "Authorization": `Bearer ${SAVER_API_KEY}`,
          "x-api-key": SAVER_API_KEY
        }
      });

      const rawText = await apiRes.text();
      const parsed = safeJsonParse(rawText);

      if (apiRes.ok && parsed && !parsed.error) {
        const collected = collectMedia(parsed);

        // Only assign mp4Url when a video/media URL exists; do NOT fall back to mp3
        const mp4Url = collected.mp4 || (!collected.mp3 ? collected.fallback : "");
        // Only assign mp3Url when an actual audio/mp3 URL exists; do NOT use video URL as mp3
        const mp3Url = collected.mp3 || "";

        if (mp4Url || mp3Url) {
          return res.status(200).json({
            success: true,
            title: findTitle(parsed),
            mp4Url,
            mp3Url
          });
        }
      }
    } catch {
      // Try next variant
    }
  }

  return res.status(404).json({
    success: false,
    error: "Media not found for this link."
  });
}
