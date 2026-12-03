const SAVER_API_KEY =
  process.env.SAVER_API_KEY ||
  "sk_mx7ores3_b74458c697d2174fe653d701cc938058500f994b8788394685155d3ffcc9225f";
const SAVER_API_BASE = "https://saverapi.net";

const CANDIDATE_PATHS = [
  "/api/v1/download",
  "/v1/download",
  "/api/download",
  "/api/fetch",
  "/v1/fetch",
  "/api/media"
];

function findMediaUrl(data, depth = 0) {
  if (!data || depth > 7) return null;

  if (typeof data === "string") {
    if (/^https?:\/\/.+/i.test(data) && /\.(mp4|webm|mov|m3u8|mp3|m4a)(\?|$)/i.test(data)) {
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
      "url"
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

async function probePath(path, targetUrl) {
  const headers = {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "Authorization": `Bearer ${SAVER_API_KEY}`,
    "x-api-key": SAVER_API_KEY
  };

  try {
    const postRes = await fetch(`${SAVER_API_BASE}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ url: targetUrl })
    });
    const text = await postRes.text();
    const json = safeJsonParse(text);

    if (postRes.ok && json) {
      const mediaUrl = findMediaUrl(json);
      if (mediaUrl) {
        return {
          ok: true,
          mediaUrl,
          title: json.title || (json.data && json.data.title) || "Processed Media Link",
          endpoint: path
        };
      }
      return {
        ok: false,
        detail: `POST ${path} (${postRes.status}) returned JSON without a recognized media URL field.`
      };
    }

    if (postRes.status !== 404 && postRes.status !== 405) {
      return {
        ok: false,
        detail: `POST ${path} returned ${postRes.status}: ${text.replace(/\s+/g, " ").slice(0, 120)}`
      };
    }
  } catch {
    // Try GET next
  }

  try {
    const getUrl = `${SAVER_API_BASE}${path}?url=${encodeURIComponent(targetUrl)}&api_key=${encodeURIComponent(SAVER_API_KEY)}`;
    const getRes = await fetch(getUrl, {
      method: "GET",
      headers: {
        "Accept": "application/json",
        "Authorization": `Bearer ${SAVER_API_KEY}`,
        "x-api-key": SAVER_API_KEY
      }
    });
    const text = await getRes.text();
    const json = safeJsonParse(text);

    if (getRes.ok && json) {
      const mediaUrl = findMediaUrl(json);
      if (mediaUrl) {
        return {
          ok: true,
          mediaUrl,
          title: json.title || (json.data && json.data.title) || "Processed Media Link",
          endpoint: `${path} (GET)`
        };
      }
      return {
        ok: false,
        detail: `GET ${path} (${getRes.status}) returned JSON without a recognized media URL field.`
      };
    }

    if (getRes.status !== 404) {
      return {
        ok: false,
        detail: `GET ${path} returned ${getRes.status}: ${text.replace(/\s+/g, " ").slice(0, 120)}`
      };
    }
  } catch (e) {
    return {
      ok: false,
      detail: `Network error on ${path}: ${e.message}`
    };
  }

  return { ok: false, detail: `Endpoint ${path} not found (404).` };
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

  let lastDetail =
    "No matching SaverAPI endpoint responded with a media URL. Check saverapi.net Docs for the exact endpoint path.";

  for (const path of CANDIDATE_PATHS) {
    const result = await probePath(path, targetUrl);
    if (result.ok) {
      return res.status(200).json({
        success: true,
        title: result.title,
        mediaUrl: result.mediaUrl,
        endpoint: result.endpoint
      });
    }
    if (result.detail && !result.detail.includes("(404)")) {
      lastDetail = result.detail;
    }
  }

  return res.status(502).json({
    success: false,
    error: lastDetail
  });
}
