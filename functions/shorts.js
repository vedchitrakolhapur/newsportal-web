export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const response = await context.next();

  const mrMonths = ["जानेवारी","फेब्रुवारी","मार्च","एप्रिल","मे","जून","जुलै","ऑगस्ट","सप्टेंबर","ऑक्टोबर","नोव्हेंबर","डिसेंबर"];
  const mrDays = ["रविवार","सोमवार","मंगळवार","बुधवार","गुरुवार","शुक्रवार","शनिवार"];

  // आजची IST तारीख
  const nowIst = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const yyyy = nowIst.getFullYear();
  const mm = String(nowIst.getMonth() + 1).padStart(2, "0");
  const dd = String(nowIst.getDate()).padStart(2, "0");
  const todayStr = `${yyyy}-${mm}-${dd}`;

  const dateLabel = `${parseInt(dd, 10)} ${mrMonths[nowIst.getMonth()]} ${yyyy}`;
  const dayLabel = mrDays[nowIst.getDay()];

  const ogTitle = `आजच्या ठळक न्यूज शॉर्ट्स वाचा (${dateLabel}, ${dayLabel})`;
  const ogDesc = `${dateLabel} (${dayLabel}) रोजीच्या ताज्या बातम्यांचा झटपट सारांश — स्वाईप करा आणि वाचा.`;

  const owner = env.GITHUB_OWNER || "vedchitrakolhapur";
  const mediaPrefix = env.MEDIA_REPO_PREFIX || "newsportal-media-";
  const ogImage = `https://cdn.jsdelivr.net/gh/${owner}/${mediaPrefix}${yyyy}@main/og/${yyyy}-shorts.jpg?v=${todayStr}`;

  let html = await response.text();
  html = html
    .replace(/<meta property="og:title"[^>]*>/i, `<meta property="og:title" content="${ogTitle}">`)
    .replace(/<meta property="og:description"[^>]*>/i, `<meta property="og:description" content="${ogDesc}">`)
    .replace(/<meta property="og:image"[^>]*>/i, `<meta property="og:image" content="${ogImage}">`)
    .replace(/<meta property="og:url"[^>]*>/i, `<meta property="og:url" content="${url.href}">`);

  return new Response(html, {
    status: response.status,
    headers: response.headers,
  });
}