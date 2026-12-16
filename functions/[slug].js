export async function onRequestGet(context) {
  const { request, env, params } = context;
  const slug = String(params.slug || "").toLowerCase().trim();
  const url = new URL(request.url);

  // स्टॅटिक फाईल्स किंवा पोर्टलचे मुख्य राऊट्स सोडून द्या
  const reserved = ["admin", "index", "page", "news", "local", "shorts", "election", "data", "assets"];
  if (!slug || slug.includes(".") || reserved.includes(slug)) {
    return context.next();
  }

  const r2Base = (env.R2_PUBLIC_URL || "https://newsportal-cdn.vedchitra.info").replace(/\/+$/, "");
  const [pagesRes, configRes, templateRes] = await Promise.all([
    fetch(`${r2Base}/data/pages.json`),
    fetch(`${r2Base}/data/config.json`),
    env.ASSETS.fetch(new URL("/page.html", url.origin)),
  ]);

  const pagesData = pagesRes.ok ? await pagesRes.json() : {};
  const systemPages = {
    about: "आमच्याबद्दल (About Us)",
    contact: "संपर्क साधा (Contact Us)",
    privacy: "Privacy Policy",
    toc: "Terms & Conditions",
  };

  // जर हा slug अस्तित्वात नसेल तर 404 दाखवा
  if (!pagesData[slug] && !systemPages[slug]) {
    return new Response("404 - Page Not Found", { status: 404 });
  }

  const rawPage = pagesData[slug];
  const isObj = rawPage && typeof rawPage === "object";
  const pageTitle = (isObj && rawPage.title) ? rawPage.title : (systemPages[slug] || slug);
  const pageContent = isObj ? (rawPage.content || "") : (typeof rawPage === "string" ? rawPage : "");

  const config = configRes.ok ? await configRes.json() : {};
  const siteName = (config.siteName || "महाराष्ट्र LIVE").replace(/<\/?[^>]+(>|$)/g, "").trim();

  const plainDesc = pageContent
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 155);

  const fullTitle = `${pageTitle} | ${siteName}`;

  return new HTMLRewriter()
    .on("title", { element(el) { el.setInnerContent(fullTitle); } })
    .on('meta[name="description"]', { element(el) { if (plainDesc) el.setAttribute("content", plainDesc); } })
    .transform(templateRes);
}