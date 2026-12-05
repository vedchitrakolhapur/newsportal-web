export default {
  async fetch(request, env) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      /* ==============================================================
         1. PUBLIC ROUTES (वाचकांसाठी - पासवर्डशिवाय)
      ============================================================== */

      // पोलचा लाईव्ह निकाल मिळवणे (D1 मधून)
      if (path === "/api/poll" && request.method === "GET") {
        const poll = await getLivePollFromD1(env);
        return jsonResponse({ ok: true, poll }, 200, corsHeaders);
      }

      // पोलवर मतदान करणे (D1 मध्ये +1 करणे)
      if (path === "/api/vote" && request.method === "POST") {
        const { pollId, optionIdx } = await request.json();
        if (!pollId || optionIdx === undefined) {
          return jsonResponse({ error: "Invalid vote data" }, 400, corsHeaders);
        }
        await env.DB.prepare(
          `INSERT INTO poll_votes (poll_id, option_idx, votes) VALUES (?, ?, 1)
           ON CONFLICT(poll_id, option_idx) DO UPDATE SET votes = votes + 1`
        )
          .bind(pollId, Number(optionIdx))
          .run();

        const poll = await getLivePollFromD1(env);
        return jsonResponse({ ok: true, poll }, 200, corsHeaders);
      }
	  
	  // अनेक बातम्यांचे Reaction Counts एकाच वेळी मिळवणे (Batch GET)
      if (path === "/api/reactions" && request.method === "GET") {
        const idsParam = url.searchParams.get("ids") || "";
        const reactions = await getReactionsBatch(env, idsParam);
        return jsonResponse({ ok: true, reactions }, 200, corsHeaders);
      }

      // अनेक क्लिक्स एकाच वेळी D1 मध्ये सेव्ह करणे (Batch POST + sendBeacon सपोर्ट)
      if (path === "/api/react-batch" && request.method === "POST") {
        const rawBody = await request.text();
        const parsed = JSON.parse(rawBody || "{}");
        const items = Array.isArray(parsed.items) ? parsed.items : [];
        if (items.length > 0) {
          await saveReactionsBatch(env, items);
        }
        return jsonResponse({ ok: true, saved: items.length }, 200, corsHeaders);
      }

      /* ==============================================================
         2. ADMIN AUTHENTICATION (यापुढील सर्व Routes सुरक्षित आहेत)
      ============================================================== */
      const authHeader = request.headers.get("Authorization") || "";
      const token = authHeader.replace("Bearer ", "").trim();
      if (!env.ADMIN_KEY || token !== env.ADMIN_KEY) {
        return jsonResponse({ error: "Unauthorized: चुकीचा पासवर्ड!" }, 401, corsHeaders);
      }

      if (path === "/api/verify" && request.method === "GET") {
        return jsonResponse({ ok: true, message: "Login यशस्वी!" }, 200, corsHeaders);
      }

      if (path === "/api/get-json" && request.method === "GET") {
        const filePath = url.searchParams.get("path") || "";
        if (!filePath.startsWith("data/") || !filePath.endsWith(".json")) {
          return jsonResponse({ error: "Invalid path" }, 400, corsHeaders);
        }
        const data = await githubGetJson(env, env.MAIN_REPO, filePath);
        return jsonResponse({ ok: true, data }, 200, corsHeaders);
      }

      if (request.method !== "POST") {
        return jsonResponse({ error: "Method Not Allowed" }, 405, corsHeaders);
      }

      const body = await request.json();

      // अ) WebP इमेज अपलोड करणे (Yearly Media Repo: YYYY/MM/DD/img_xxx.webp)
      if (path === "/api/upload-image") {
        const { imageBase64, date } = body;
        const { yyyy, mm, dd } = parseDateParts(date);
        const targetRepo = `${env.MEDIA_REPO_PREFIX || "newsportal-media-"}${yyyy}`;
        const fileName = `img_${Date.now()}.webp`;
        const filePath = `${yyyy}/${mm}/${dd}/${fileName}`;

        await githubPutBinary(env, targetRepo, filePath, imageBase64, `Upload ${filePath}`);
        const imageUrl = `https://cdn.jsdelivr.net/gh/${env.GITHUB_OWNER}/${targetRepo}@main/${filePath}`;
        return jsonResponse({ ok: true, url: imageUrl, repo: targetRepo }, 200, corsHeaders);
      }
	  
	  // अ-२) Daily OG Collage इमेज सेव्ह करणे (og/YYYY-MM-DD.jpg)
      if (path === "/api/upload-og") {
        const { imageBase64, date } = body;
        const { dateStr, yyyy } = parseDateParts(date);
        const targetRepo = `${env.MEDIA_REPO_PREFIX || "newsportal-media-"}${yyyy}`;
        const filePath = `og/${dateStr}.jpg`;

        await githubPutBinary(env, targetRepo, filePath, imageBase64, `Update OG collage ${dateStr}`);
        const imageUrl = `https://cdn.jsdelivr.net/gh/${env.GITHUB_OWNER}/${targetRepo}@main/${filePath}`;
        return jsonResponse({ ok: true, url: imageUrl }, 200, corsHeaders);
      }

      // ब) बातमी Save / Edit करणे (archive/YYYY/MM/DD.json + latest.json + index.json)
      if (path === "/api/save-news") {
        const result = await saveNews(env, body);
        return jsonResponse({ ok: true, ...result }, 200, corsHeaders);
      }

      // क) बातमी Delete करणे
      if (path === "/api/delete-news") {
        await deleteNews(env, body);
        return jsonResponse({ ok: true, message: "बातमी डिलीट झाली!" }, 200, corsHeaders);
      }

      // ड) जाहिराती (Ads) सेव्ह करणे
      if (path === "/api/save-ads") {
        const result = await saveAds(env, body);
        return jsonResponse({ ok: true, ...result }, 200, corsHeaders);
      }

      // इ) पोल (Poll) सेव्ह करणे (D1 + data/poll.json)
      if (path === "/api/save-poll") {
        const poll = await savePoll(env, body);
        return jsonResponse({ ok: true, poll }, 200, corsHeaders);
      }

      // फ) निवडणूक निकाल (Election Live) सेव्ह करणे
      if (path === "/api/save-election") {
        const payload = { ...body, updated_at: Math.floor(Date.now() / 1000) };
        await githubPutJson(env, env.MAIN_REPO, "data/election.json", payload, "Update election live data");
        return jsonResponse({ ok: true, message: "निवडणूक डेटा पब्लिश झाला!" }, 200, corsHeaders);
      }

      // ग) साईट सेटिंग्ज (Config) सेव्ह करणे
      if (path === "/api/save-config") {
        const payload = { ...body, updated_at: Math.floor(Date.now() / 1000) };
        await githubPutJson(env, env.MAIN_REPO, "data/config.json", payload, "Update site config");
        return jsonResponse({ ok: true, message: "सेटिंग्ज सेव्ह झाल्या!" }, 200, corsHeaders);
      }

      // ह) स्टॅटिक पेजेस (About, Privacy, ToC) सेव्ह करणे
      if (path === "/api/save-pages") {
        await githubPutJson(env, env.MAIN_REPO, "data/pages.json", body, "Update static pages");
        return jsonResponse({ ok: true, message: "पेज पब्लिश झाले!" }, 200, corsHeaders);
      }
    
    // झ) AI द्वारे बातमीचा शॉर्ट सारांश बनवणे (Shorts साठी)
      if (path === "/api/summarize") {
        const summary = await generateNewsSummary(body.title, body.content, env);
        return jsonResponse({ ok: true, summary }, 200, corsHeaders);
      }
	  
	// ट) Raw मजकुरातून AI द्वारे Title, Description आणि Shorts Summary बनवणे
      if (path === "/api/format-raw-news") {
        const result = await formatRawNewsWithAI(body.rawText, env);
        return jsonResponse({ ok: true, ...result }, 200, corsHeaders);
      }  

      return jsonResponse({ error: "API Route सापडला नाही" }, 404, corsHeaders);
    } catch (err) {
      return jsonResponse({ error: err.message || "Server Error" }, 500, corsHeaders);
    }
  },
};

/* ============================================================================
   NEWS LOGIC (Archive + Latest + Index)
============================================================================ */

async function saveNews(env, payload) {
  const isEdit = Boolean(payload.id);
  const id = isEdit ? payload.id : `news-${Date.now()}`;
  const { dateStr, yyyy, mm, dd } = parseDateParts(payload.date);
  const updatedAt = Math.floor(Date.now() / 1000);
  const plainText = (payload.content || "").replace(/<[^>]+>/g, " ").replace(/\[AD\]/gi, "").replace(/\s+/g, " ").trim();
  const shortSummary = (payload.summary || "").trim() || (plainText.length > 180 ? plainText.slice(0, 180) + "..." : plainText);

  // १. Daily Archive आधी वाचा (जेणेकरून Edit करताना मूळ वेळ टिकून राहील)
  const archivePath = `data/archive/${yyyy}/${mm}/${dd}.json`;
  let dailyList = (await githubGetJson(env, env.MAIN_REPO, archivePath)) || [];
  const existingItem = isEdit ? dailyList.find((item) => item.id === id) : null;
  const timeStr = payload.time || (existingItem && existingItem.time) || getIstTimeString();

  // OG Image Fallback
  let ogImage = payload.featuredImage || "";
  if (!ogImage && payload.content) {
    const match = payload.content.match(/<img[^>]+src="([^">]+)"/);
    if (match && match[1]) ogImage = match[1];
  }

  const newsObj = {
    id,
    date: dateStr, // YYYY-MM-DD
    time: timeStr,
    title: payload.title,
    mainCategory: payload.mainCategory || "लोकल न्यूज",
    category: payload.category || "स्थानिक",
    buttons: Array.isArray(payload.buttons) ? payload.buttons : [],
    featuredImage: payload.featuredImage || "",
    ogImage,
    content: payload.content || "",
    updated_at: updatedAt,
    summary: shortSummary,
  };

  // १. Daily Archive अपडेट व सॉर्ट करा
  dailyList = dailyList.filter((item) => item.id !== id);
  dailyList.push(newsObj);
  sortNewsByDateTimeDesc(dailyList);
  await githubPutJson(env, env.MAIN_REPO, archivePath, dailyList, `Save news ${id}`);

  // २. Latest.json अपडेट व सॉर्ट करा (ताज्या १०० बातम्या)
  const summaryObj = {
    id,
    date: dateStr,
    time: timeStr,
    title: newsObj.title,
    mainCategory: newsObj.mainCategory,
    category: newsObj.category,
    buttons: newsObj.buttons,
    featuredImage: newsObj.featuredImage,
    ogImage: newsObj.ogImage,
    updated_at: updatedAt,
    summary: shortSummary,
  };

  let latestList = (await githubGetJson(env, env.MAIN_REPO, "data/latest.json")) || [];
  latestList = latestList.filter((item) => item.id !== id);
  latestList.push(summaryObj);
  sortNewsByDateTimeDesc(latestList);
  if (latestList.length > 100) latestList = latestList.slice(0, 100);
  await githubPutJson(env, env.MAIN_REPO, "data/latest.json", latestList, `Update latest.json for ${id}`);

  // ३. Index.json अपडेट व सॉर्ट करा (Admin Table व Pagination साठी)
  let indexList = (await githubGetJson(env, env.MAIN_REPO, "data/index.json")) || [];
  indexList = indexList.filter((item) => item.id !== id);
  const indexObj = {
    id, date: dateStr, time: timeStr,
    title: newsObj.title, mainCategory: newsObj.mainCategory, category: newsObj.category,
    featuredImage: newsObj.featuredImage, updated_at: updatedAt
  };
  indexList.push(indexObj);
  sortNewsByDateTimeDesc(indexList);
  await githubPutJson(env, env.MAIN_REPO, "data/index.json", indexList, `Update index.json for ${id}`);

  return { id, date: dateStr, archivePath };
}

async function deleteNews(env, { id, date }) {
  const { yyyy, mm, dd } = parseDateParts(date);
  const archivePath = `data/archive/${yyyy}/${mm}/${dd}.json`;

  // १. Archive मधून काढा
  let dailyList = await githubGetJson(env, env.MAIN_REPO, archivePath);
  if (Array.isArray(dailyList)) {
    dailyList = dailyList.filter((item) => item.id !== id);
    await githubPutJson(env, env.MAIN_REPO, archivePath, dailyList, `Delete ${id} from archive`);
  }

  // २. Latest मधून काढा
  let latestList = await githubGetJson(env, env.MAIN_REPO, "data/latest.json");
  if (Array.isArray(latestList)) {
    latestList = latestList.filter((item) => item.id !== id);
    await githubPutJson(env, env.MAIN_REPO, "data/latest.json", latestList, `Delete ${id} from latest`);
  }

  // ३. Index मधून काढा
  let indexList = await githubGetJson(env, env.MAIN_REPO, "data/index.json");
  if (Array.isArray(indexList)) {
    indexList = indexList.filter((item) => item.id !== id);
    await githubPutJson(env, env.MAIN_REPO, "data/index.json", indexList, `Delete ${id} from index`);
  }
}

/* ============================================================================
   ADS & POLLS (D1) LOGIC
============================================================================ */

async function saveAds(env, { adsConfig, uploads }) {
  if (Array.isArray(uploads)) {
    for (const file of uploads) {
      if (file.filename && file.base64) {
        await githubPutBinary(env, env.MAIN_REPO, `ads/${file.filename}`, file.base64, `Upload ad ${file.filename}`);
      }
    }
  }
  const finalAds = { ...adsConfig, updated_at: Math.floor(Date.now() / 1000) };
  await githubPutJson(env, env.MAIN_REPO, "data/ads.json", finalAds, "Update ads.json");
  return { updated_at: finalAds.updated_at };
}

async function savePoll(env, payload) {
  const updatedAt = Math.floor(Date.now() / 1000);
  const optionsJson = JSON.stringify(payload.options || []);
  const isActive = payload.isActive ? 1 : 0;
  const showHome = payload.showHome ? 1 : 0;
  const showArticle = payload.showArticle ? 1 : 0;
  const paraNum = Number(payload.paraNum) || 4;

  // आधीचा शेवटचा पोल तपासा (प्रश्न बदलला असेल तर नवीन Poll ID तयार होईल)
  const existing = await env.DB.prepare("SELECT * FROM polls ORDER BY id DESC LIMIT 1").first();
  let pollId;

  if (existing && existing.question === payload.question) {
    pollId = existing.id;
    await env.DB.prepare(
      `UPDATE polls SET options_json=?, is_active=?, show_home=?, show_article=?, para_num=?, updated_at=? WHERE id=?`
    )
      .bind(optionsJson, isActive, showHome, showArticle, paraNum, updatedAt, pollId)
      .run();
  } else {
    const res = await env.DB.prepare(
      `INSERT INTO polls (question, options_json, is_active, show_home, show_article, para_num, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(payload.question, optionsJson, isActive, showHome, showArticle, paraNum, updatedAt)
      .run();
    pollId = res.meta.last_row_id;
  }

  // स्टॅटिक data/poll.json सुद्धा अपडेट करा (पेज लोडला 0 Worker Requests साठी)
  const pollStatic = {
    id: pollId,
    question: payload.question,
    options: payload.options || [],
    isActive: Boolean(isActive),
    showHome: Boolean(showHome),
    showArticle: Boolean(showArticle),
    paraNum,
    updated_at: updatedAt,
  };
  await githubPutJson(env, env.MAIN_REPO, "data/poll.json", pollStatic, "Update poll.json");
  return pollStatic;
}

async function getLivePollFromD1(env) {
  const poll = await env.DB.prepare("SELECT * FROM polls ORDER BY id DESC LIMIT 1").first();
  if (!poll) return null;

  const { results } = await env.DB.prepare(
    "SELECT option_idx, votes FROM poll_votes WHERE poll_id = ?"
  )
    .bind(poll.id)
    .all();

  const votes = {};
  (results || []).forEach((r) => {
    votes[r.option_idx] = r.votes;
  });

  return {
    id: poll.id,
    question: poll.question,
    options: JSON.parse(poll.options_json || "[]"),
    isActive: Boolean(poll.is_active),
    showHome: Boolean(poll.show_home),
    showArticle: Boolean(poll.show_article),
    paraNum: poll.para_num,
    votes,
  };
}

/* ============================================================================
   HELPERS (Date + GitHub UTF-8 Safe API)
============================================================================ */

function parseDateParts(dateInput) {
  let dateStr = dateInput;
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    dateStr = `${y}-${m}-${d}`;
  }
  const [yyyy, mm, dd] = dateStr.split("-");
  return { dateStr, yyyy, mm, dd };
}

function getIstTimeString() {
  return new Date().toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function parseTimeTo24Min(timeStr) {
  if (!timeStr) return 0;
  const m = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (!m) return 0;
  let hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const mer = (m[3] || "").toLowerCase();
  if (mer === "pm" && hh < 12) hh += 12;
  if (mer === "am" && hh === 12) hh = 0;
  return hh * 60 + mm;
}

function sortNewsByDateTimeDesc(list) {
  return list.sort((a, b) => {
    const dateCmp = String(b.date || "").localeCompare(String(a.date || ""));
    if (dateCmp !== 0) return dateCmp;

    const timeDiff = parseTimeTo24Min(b.time) - parseTimeTo24Min(a.time);
    if (timeDiff !== 0) return timeDiff;

    const idA = parseInt(String(a.id || "").replace(/\D/g, ""), 10) || 0;
    const idB = parseInt(String(b.id || "").replace(/\D/g, ""), 10) || 0;
    return idB - idA;
  });
}

async function githubFetch(env, repo, filePath, options = {}) {
  const apiUrl = `https://api.github.com/repos/${env.GITHUB_OWNER}/${repo}/contents/${filePath}`;
  return fetch(apiUrl, {
    ...options,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "Cloudflare-NewsPortal-Worker",
      ...(options.headers || {}),
    },
  });
}

async function getFileSha(env, repo, filePath) {
  const res = await githubFetch(env, repo, filePath, { method: "GET" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub GET error (${filePath}): ${res.status}`);
  const data = await res.json();
  return data.sha;
}

async function githubGetJson(env, repo, filePath) {
  const res = await githubFetch(env, repo, filePath, { method: "GET" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub Read Error (${filePath}): ${res.status}`);
  const data = await res.json();
  const decoded = base64ToUtf8(data.content.replace(/\n/g, ""));
  return JSON.parse(decoded);
}

async function githubPutJson(env, repo, filePath, jsonObj, message) {
  const sha = await getFileSha(env, repo, filePath);
  const content = utf8ToBase64(JSON.stringify(jsonObj, null, 2));
  const body = { message, content };
  if (sha) body.sha = sha;

  const res = await githubFetch(env, repo, filePath, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`GitHub PUT JSON Error (${filePath}): ${await res.text()}`);
}

async function githubPutBinary(env, repo, filePath, base64Data, message) {
  const sha = await getFileSha(env, repo, filePath);
  const cleanBase64 = base64Data.replace(/^data:image\/\w+;base64,/, "");
  const body = { message, content: cleanBase64 };
  if (sha) body.sha = sha;

  const res = await githubFetch(env, repo, filePath, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`GitHub PUT Binary Error (${filePath}): ${await res.text()}`);
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToUtf8(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function jsonResponse(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

/* ============================================================================
   REACTIONS BATCH LOGIC (Cloudflare D1)
============================================================================ */

async function getReactionsBatch(env, idsStr) {
  const ids = idsStr
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 100);

  if (!ids.length) return {};

  const placeholders = ids.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT news_id, reaction_type, count FROM news_reactions WHERE news_id IN (${placeholders})`
  )
    .bind(...ids)
    .all();

  const map = {};
  (results || []).forEach((r) => {
    if (!map[r.news_id]) map[r.news_id] = {};
    map[r.news_id][r.reaction_type] = r.count;
  });
  return map;
}

async function saveReactionsBatch(env, items) {
  const validTypes = new Set([
    "birthday", "condolence", "congrats", "sad",
    "like", "dislike", "angry", "heart", "alert"
  ]);

  const stmts = [];
  for (const item of items.slice(0, 50)) {
    if (!item || !item.newsId || !validTypes.has(item.type)) continue;
    const delta = item.delta === -1 ? -1 : 1;
    const initVal = delta > 0 ? 1 : 0;
    stmts.push(
      env.DB.prepare(
        `INSERT INTO news_reactions (news_id, reaction_type, count) VALUES (?, ?, ?)
         ON CONFLICT(news_id, reaction_type) DO UPDATE SET count = MAX(0, count + ?)`
      ).bind(String(item.newsId), String(item.type), initVal, delta)
    );
  }

  if (stmts.length > 0) {
    await env.DB.batch(stmts);
  }
}

async function generateNewsSummary(title, htmlContent, env) {
  const plainText = (htmlContent || "")
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 3000);
  const prompt = `खालील मराठी बातमीचा अगदी सोपा, आकर्षक आणि अचूक सारांश फक्त 3 ते 4 ओळींमध्ये (जास्तीत जास्त 45 ते 55 शब्दांत) लिहा. अंक मात्र देवनागरी नको ते 1,2... असे लिहा. कोणतेही हेडिंग किंवा बुलेट पॉइंट्स देऊ नका, फक्त एकच पॅराग्राफ द्या.\n\nशीर्षक: ${title}\nबातमी: ${plainText}`;

  // 1) प्राथमिक: Gemini — model यादी क्रमाने (env.GEMINI_MODEL सर्वात आधी)
  if (env.GEMINI_API_KEY) {
    const models = [env.GEMINI_MODEL, "gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3-flash"]
      .filter((m, i, arr) => m && arr.indexOf(m) === i);
    for (const model of models) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { maxOutputTokens: 300, temperature: 0.4 },
            }),
          }
        );
        if (res.ok) {
          const data = await res.json();
          const text = (data?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
          if (text) return text;
          continue;
        }
        const errBody = await res.text();
        console.error("Gemini failed:", model, res.status, errBody.slice(0, 200));
        if (res.status === 429 || res.status >= 500) {
          await new Promise((r) => setTimeout(r, 500));
        }
      } catch (err) {
        console.error("Gemini error:", model, err.message);
      }
    }
  }

  // 2) फॉलबॅक: Workers AI (फ्री neurons मधून)
  if (env.AI) {
    const out = await env.AI.run("@cf/google/gemma-4-26b-a4b-it", {
      messages: [
        { role: "system", content: "तुम्ही मराठी बातमीचे संपादक आहात. फक्त शुद्ध मराठीत (अंक मात्र English लिहा), 45 ते 55 शब्दांचा एकच परिच्छेद द्या. हेडिंग नको." },
        { role: "user", content: prompt },
      ],
      max_tokens: 900,
      temperature: 0.4,
      chat_template_kwargs: { enable_thinking: false },
    });
    const text = (out?.choices?.[0]?.message?.content || out?.response || "").trim();
    if (text) return text;
  }

  throw new Error("सारांश तयार करता आला नाही (Gemini आणि Workers AI दोन्ही अयशस्वी)");
}

async function formatRawNewsWithAI(rawText, env) {
  const cleanRaw = (rawText || "").trim().slice(0, 4000);
  if (!cleanRaw) throw new Error("कृपया Raw मजकूर टाका.");

  const prompt = `तुम्ही अनुभवी मराठी वृत्तसंपादक आहात. खालील कच्च्या (Raw) मजकुराचे व्यावसायिक मराठी बातमीत रूपांतर करा.
अंक मात्र देवनागरी नकोत, ते इंग्रजी (1, 2, 3...) असेच लिहा.
फक्त खालीलप्रमाणे शुद्ध JSON फॉरमॅटमध्येच उत्तर द्या (इतर कोणताही मजकूर किंवा मार्कडाउन नको):
{
  "title": "आकर्षक आणि नेमके मराठी शीर्षक",
  "content": "<p>पहिला परिच्छेद...</p><p>दुसरा परिच्छेद...</p><p>तिसरा परिच्छेद...</p>",
  "summary": "न्यूज शॉर्ट्ससाठी 3 ते 4 ओळींचा (45 ते 55 शब्दांचा) अचूक मराठी सारांश"
}

Raw मजकूर:
${cleanRaw}`;

  function parseAiJson(rawStr) {
    const cleaned = rawStr.replace(/```json|```/gi, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end === -1) return null;
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    if (parsed && parsed.title && parsed.content) return parsed;
    return null;
  }

  // 1) प्राथमिक: Gemini
  if (env.GEMINI_API_KEY) {
    const models = [env.GEMINI_MODEL, "gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3-flash"]
      .filter((m, i, arr) => m && arr.indexOf(m) === i);
    for (const model of models) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: {
                responseMimeType: "application/json",
                maxOutputTokens: 1500,
                temperature: 0.4,
              },
            }),
          }
        );
        if (res.ok) {
          const data = await res.json();
          const text = (data?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
          const parsed = parseAiJson(text);
          if (parsed) return parsed;
          continue;
        }
        if (res.status === 429 || res.status >= 500) {
          await new Promise((r) => setTimeout(r, 500));
        }
      } catch (err) {
        console.error("Gemini format error:", model, err.message);
      }
    }
  }

  // 2) फॉलबॅक: Workers AI
  if (env.AI) {
    const out = await env.AI.run("@cf/google/gemma-4-26b-a4b-it", {
      messages: [
        { role: "system", content: "तुम्ही मराठी बातमीचे संपादक आहात. फक्त वैध JSON ऑब्जेक्ट (title, content, summary) परत करा. अंक इंग्रजीत (1,2,3) लिहा." },
        { role: "user", content: prompt },
      ],
      max_tokens: 1500,
      temperature: 0.4,
      chat_template_kwargs: { enable_thinking: false },
    });
    const text = (out?.choices?.[0]?.message?.content || out?.response || "").trim();
    const parsed = parseAiJson(text);
    if (parsed) return parsed;
  }

  throw new Error("AI द्वारे बातमी तयार करता आली नाही (Gemini आणि Workers AI दोन्ही अयशस्वी).");
}
