const SAVER_API_KEY =
  process.env.SAVER_API_KEY ||
  "sk_mx7ores3_b74458c697d2174fe653d701cc938058500f994b8788394685155d3ffcc9225f";
const SAVER_API_BASE = "https://saverapi.net";
const ENDPOINT_PATH = "/api/all-in-one-downloader-api";

function findMediaUrl(data, depth = 0) {
  if (!data || depth > 8) return null;

  if (typeof data === "string") {
    if (/^https?:\/\/.+/i.test(data) && /\.(mp4|webm|mov|m3u8|mp3|m4a|3gp|flv)(\?|$)/i.test(data)) {
      return data;
    }
    return null;
  }

  if (Array.isArray(data)) {
    for (const item of data) {
      const found = findMediaUrl(item, depth + 1);
      if (found) return found;
    }
    return null;
  }

  if (typeof data === "object") {
    const priorityKeys = [
      "downloadUrl",
      "videoUrl",
      "mediaUrl",
      "fileUrl",
      "streamUrl",
      "download_url",
      "video_url",
      "media_url",
      "url",
      "link"
    ];

    for (const key of priorityKeys) {
      const val = data[key];
      if (typeof val === "string" && /^https?:\/\//i.test(val)) {
        return val;
      }
    }

    for (const key of Object.keys(data)) {
      const found = findMediaUrl(data[key], depth + 1);
      if (found) return found;
    }
  }

  return null;
}

function findTitle(data) {
  if (!data || typeof data !== "object") return "Processed Media Link";
  return (
    data.title ||
    (data.data && data.data.title) ||
    (data.result && data.result.title) ||
    "Processed Media Link"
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
    return res.status(405).json({ success: false, error: "Method not allowed. Use POST." });
  }

  const targetUrl = req.body && typeof req.body.url === "string" ? req.body.url.trim() : "";
  if (!targetUrl) {
    return res.status(400).json({ success: false, error: "Missing target url." });
  }

  try {
    new URL(targetUrl);
  } catch {
    return res.status(400).json({ success: false, error: "Invalid target url format." });
  }

  // Try common query parameter names for GET /api/all-in-one-downloader-api
  const paramVariants = [
    `url=${encodeURIComponent(targetUrl)}&api_key=${encodeURIComponent(SAVER_API_KEY)}`,
    `url=${encodeURIComponent(targetUrl)}&key=${encodeURIComponent(SAVER_API_KEY)}`,
    `link=${encodeURIComponent(targetUrl)}&api_key=${encodeURIComponent(SAVER_API_KEY)}`
  ];

  let lastError = "Failed to fetch media from SaverAPI.";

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

      if (apiRes.ok && parsed) {
        const mediaUrl = findMediaUrl(parsed);
        if (mediaUrl) {
          return res.status(200).json({
            success: true,
            title: findTitle(parsed),
            mediaUrl,
            endpoint: `GET ${ENDPOINT_PATH}`
          });
        }

        // Return debug info if response JSON didn't match expected keys
        lastError = `API responded (${apiRes.status}) but no download URL was found in: ${rawText.slice(0, 220)}`;
        break;
      }

      if (apiRes.status !== 400 && apiRes.status !== 404) {
        lastError = `SaverAPI error (${apiRes.status}): ${rawText.replace(/\s+/g, " ").slice(0, 180)}`;
        break;
      }

      lastError = `SaverAPI error (${apiRes.status}): ${rawText.replace(/\s+/g, " ").slice(0, 180)}`;
    } catch (err) {
      lastError = `Network error: ${err.message}`;
    }
  }

  return res.status(502).json({
    success: false,
    error: lastError
  });
}
