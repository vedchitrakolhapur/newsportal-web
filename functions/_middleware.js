export async function onRequest(context) {
  const { request, next, env } = context;
  const url = new URL(request.url);
  const path = url.pathname;

  // admin.html किंवा static assets (json, js, css, images) साठी काहीही बदल करू नका
  if (
    path.startsWith("/admin") ||
    path.startsWith("/data/") ||
    path.startsWith("/api/") ||
    /\.(json|js|css|png|jpg|jpeg|webp|svg|ico|xml|txt)$/i.test(path)
  ) {
    return next();
  }

  const response = await next();
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) {
    return response;
  }

  // data/config.json थेट R2 मधून वाचणे
  let config = null;
  try {
    const r2Base = (env.R2_PUBLIC_URL || "https://newsportal-cdn.vedchitra.info").replace(/\/+$/, "");
    const cfgRes = await fetch(`${r2Base}/data/config.json?t=${Date.now()}`);
    if (cfgRes.ok) {
      config = await cfgRes.json();
    }
  } catch {
    return response;
  }

  if (!config) return response;

  const plainName = (config.siteName || "").replace(/<\/?[^>]+(>|$)/g, "").trim();
  const isHome = path === "/" || path === "/index.html";
  const isNewsArticle = path === "/news" || path === "/news.html";

  const rewriter = new HTMLRewriter()
    // १. <head> मध्ये Google Analytics / Search Console Meta Tags थेट इंजेक्ट करणे
    .on("head", {
      element(el) {
        if (Array.isArray(config.metaTags) && config.metaTags.length > 0) {
          const tagsHtml = config.metaTags
            .map((t) => String(t || "").trim())
            .filter(Boolean)
            .join("\n    ");
          if (tagsHtml) el.append(`\n    ${tagsHtml}\n`, { html: true });
        }
      },
    })
    // २. Title (सर्व पेजेसवर तुमचे साईटचे नाव येईल; news.html चे बातमीनुसारचे title तसेच राहील)
    .on("title#dyn-page-title", {
      element(el) {
        if (!plainName || isNewsArticle) return;
        if (isHome) el.setInnerContent(`ताज्या बातम्या | ${plainName}`);
        else if (path.startsWith("/local")) el.setInnerContent(`लोकल बुलेटिन | ${plainName}`);
        else if (path.startsWith("/shorts")) el.setInnerContent(`न्यूज शॉर्ट्स | ${plainName}`);
        else if (path.startsWith("/election")) el.setInnerContent(`निवडणूक निकाल थेट अपडेट | ${plainName}`);
        else if (path.startsWith("/page")) el.setInnerContent(`माहिती | ${plainName}`);
      },
    })
    // ३. SEO Description (बातमीच्या पेजवर स्वतःचे description राहील)
    .on("meta#dyn-seo-desc", {
      element(el) {
        if (!isNewsArticle && config.seoDescription) {
          el.setAttribute("content", config.seoDescription);
        }
      },
    })
    // ४. SEO Keywords
    .on("meta#dyn-seo-keys", {
      element(el) {
        if (config.seoKeywords) {
          el.setAttribute("content", config.seoKeywords);
        }
      },
    })
    // ५. Favicon
    .on("link#dyn-favicon1, link#dyn-favicon2", {
      element(el) {
        if (config.faviconUrl) {
          el.setAttribute("href", config.faviconUrl);
        }
      },
    })
    // ६. वेबसाईटचे नाव (Header)
    .on("#dyn-site-name", {
      element(el) {
        if (config.siteName) {
          el.setInnerContent(config.siteName, { html: true });
        }
      },
    })
    // ७. स्लोगन / टॅगलाईन
    .on("#dyn-site-slogan", {
      element(el) {
        if (config.slogan) {
          el.setInnerContent(config.slogan, { html: true });
        }
      },
    })
    // ८. Footer मधील साईटचे नाव
    .on("#dyn-footer-name", {
      element(el) {
        if (plainName) {
          el.setInnerContent(plainName);
        }
      },
    })
    // ९. साईट लोगो (Logo असल्यास दाखवा आणि Home Icon लपवा)
    .on("#dyn-logo-wrapper", {
      element(el) {
        if (config.logoUrl && config.logoUrl.trim() !== "") {
          el.setAttribute("style", "display:block; text-decoration:none;");
        }
      },
    })
    .on("#dyn-site-logo", {
      element(el) {
        if (config.logoUrl && config.logoUrl.trim() !== "") {
          el.setAttribute("src", config.logoUrl.trim());
        }
      },
    })
    .on("#home-icon-btn", {
      element(el) {
        if (config.logoUrl && config.logoUrl.trim() !== "") {
          el.setAttribute("style", "display:none;");
        }
      },
    });

  return rewriter.transform(response);
}
