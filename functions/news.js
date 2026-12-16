export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const dateStr = url.searchParams.get("date");
  const newsId = url.searchParams.get("id");

  // १. Edge Cache तपासा (वेगवान लोडिंगसाठी)
  const cache = caches.default;
  const cacheKey = new Request(url.toString(), request);
  const cachedResp = await cache.match(cacheKey);
  if (cachedResp) {
    return cachedResp;
  }

  // २. मूळ news.html फाईल Cloudflare Pages Assets मधून घ्या
  const assetResp = await env.ASSETS.fetch(new URL("/news.html", url.origin));
  if (!dateStr || !newsId || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return assetResp;
  }

  // ३. त्या तारखेची JSON फाईल व config.json थेट Assets मधून वाचा
  const r2Base = (env.R2_PUBLIC_URL || "https://newsportal-cdn.vedchitra.info").replace(/\/+$/, "");
  const [yyyy, mm, dd] = dateStr.split("-");
  const [archiveRes, configRes] = await Promise.all([
    fetch(`${r2Base}/data/archive/${yyyy}/${mm}/${dd}.json`),
    fetch(`${r2Base}/data/config.json`),
  ]);

  let siteName = "महाराष्ट्र LIVE";
  let fallbackLogo = "";
  if (configRes.ok) {
    try {
      const cfg = await configRes.json();
      if (cfg.siteName) siteName = cfg.siteName.replace(/<\/?[^>]+(>|$)/g, "");
      if (cfg.logoUrl) fallbackLogo = cfg.logoUrl;
    } catch {}
  }

  let article = null;
  if (archiveRes.ok) {
    try {
      const dailyList = await archiveRes.json();
      if (Array.isArray(dailyList)) {
        article = dailyList.find((item) => item.id === newsId);
      }
    } catch {}
  }

  if (!article) {
    return assetResp;
  }

  // ४. OG Title, Description आणि Image तयार करा
  const ogTitle = `${article.title} | ${siteName}`;
  const plainText = (article.content || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\[AD\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const ogDesc = plainText ? plainText.slice(0, 150) + "..." : "संपूर्ण बातमी सविस्तर वाचण्यासाठी येथे क्लिक करा...";
  const ogImage = article.ogImage || article.featuredImage || fallbackLogo || "";

  // ५. HTMLRewriter द्वारे सर्व्हरवरच Meta Tags अपडेट करा
  const rewritten = new HTMLRewriter()
    .on("title", {
      element(el) {
        el.setInnerContent(ogTitle);
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.setAttribute("content", ogDesc);
      },
    })
    .on('meta[property="og:title"]', {
      element(el) {
        el.setAttribute("content", article.title);
      },
    })
    .on('meta[property="og:description"]', {
      element(el) {
        el.setAttribute("content", ogDesc);
      },
    })
    .on('meta[property="og:image"]', {
      element(el) {
        if (ogImage) el.setAttribute("content", ogImage);
      },
    })
    .on('meta[property="og:url"]', {
      element(el) {
        el.setAttribute("content", url.toString());
      },
    })
    .transform(assetResp);

  const finalResp = new Response(rewritten.body, rewritten);
  finalResp.headers.set("Cache-Control", "public, max-age=300");

  // ६. पुढील व्ह्यूजसाठी Cache मध्ये सेव्ह करा (5 मिनिटांसाठी)
  context.waitUntil(cache.put(cacheKey, finalResp.clone()));
  return finalResp;
}
