export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const response = await context.next();

  const mrMonths = ["जानेवारी","फेब्रुवारी","मार्च","एप्रिल","मे","जून","जुलै","ऑगस्ट","सप्टेंबर","ऑक्टोबर","नोव्हेंबर","डिसेंबर"];
  const mrDays = ["रविवार","सोमवार","मंगळवार","बुधवार","गुरुवार","शुक्रवार","शनिवार"];

  // आजची IST तारीख
  const nowIst = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const todayStr = fmt(nowIst);
  const yestDate = new Date(nowIst); yestDate.setDate(yestDate.getDate() - 1);
  const yestStr = fmt(yestDate);

  let dateStr = url.searchParams.get("date");
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) dateStr = todayStr;

  const [yyyy, mm, dd] = dateStr.split("-");
  const dObj = new Date(Number(yyyy), Number(mm) - 1, Number(dd));
  const dateLabel = `${parseInt(dd, 10)} ${mrMonths[dObj.getMonth()]} ${yyyy}`;
  const dayLabel = mrDays[dObj.getDay()];

  let ogTitle = `${parseInt(dd, 10)} ${mrMonths[dObj.getMonth()]} च्या सर्व बातम्या वाचा (${dayLabel})`;
  if (dateStr === todayStr) ogTitle = `आजच्या सर्व बातम्या वाचा (${dateLabel}, ${dayLabel})`;
  else if (dateStr === yestStr) ogTitle = `कालच्या सर्व बातम्या वाचा (${dateLabel}, ${dayLabel})`;

  const owner = env.GITHUB_OWNER || "vedchitrakolhapur";
  const mediaPrefix = env.MEDIA_REPO_PREFIX || "newsportal-media-";
  const ogImage = `https://cdn.jsdelivr.net/gh/${owner}/${mediaPrefix}${yyyy}@main/og/${dateStr}.jpg?v=${Math.floor(Date.now() / 60000)}`;
  const ogDesc = `${dateLabel} (${dayLabel}) रोजीच्या आपल्या भागातील संपूर्ण बातम्या एकाच क्लिकवर वाचा.`;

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