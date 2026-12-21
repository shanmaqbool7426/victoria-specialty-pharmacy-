#!/usr/bin/env node
// Zero-dependency static site builder.
//   node build.mjs           -> builds ./dist
//   node build.mjs --serve   -> builds, serves on http://localhost:5173, rebuilds + live-reloads on change
//
// Templates: src/pages/*.html are wrapped in src/partials/layout.html.
//   {{> partial}}             include src/partials/partial.html
//   {{site.phone}}            value from site.config.json (HTML-escaped)
//   {{#if site.social.x}}..{{/if}}   render only when the value is non-empty
// A page may start with <!--meta {"title": "...", "description": "...", "nav": "..."} -->

import { readFile, writeFile, mkdir, rm, readdir, cp, stat } from 'node:fs/promises';
import { watch, createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const DEV = process.argv.includes('--serve');
const PORT = Number(process.env.PORT) || 5173;

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const DAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const get = (obj, p) => p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const fmtTime = (t) => {
  let [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return m ? `${h}:${String(m).padStart(2, '0')} ${ap}` : `${h} ${ap}`;
};

function hoursHtml(hours) {
  return DAY_KEYS.map((k) => {
    const h = hours[k];
    return `<li data-day="${DAY_INDEX[k]}"><span>${DAY_NAMES[k]}</span><span>${h ? `${fmtTime(h[0])} – ${fmtTime(h[1])}` : 'Closed'}</span></li>`;
  }).join('');
}

function jsonLd(site) {
  const a = site.address;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Pharmacy',
    name: site.name,
    description: site.description,
    url: site.url,
    logo: `${site.url}/assets/img/logo.svg`,
    image: `${site.url}/assets/img/og.svg`,
    '@id': `${site.url}/#pharmacy`,
    telephone: site.phoneHref,
    faxNumber: site.fax,
    email: site.email,
    address: { '@type': 'PostalAddress', streetAddress: a.street, addressLocality: a.city, addressRegion: a.region, postalCode: a.postal, addressCountry: a.country },
    geo: site.geo ? { '@type': 'GeoCoordinates', latitude: site.geo.lat, longitude: site.geo.lng } : undefined,
    hasMap: site.mapsUrl,
    openingHoursSpecification: DAY_KEYS.filter((k) => site.hours[k]).map((k) => ({
      '@type': 'OpeningHoursSpecification', dayOfWeek: DAY_NAMES[k], opens: site.hours[k][0], closes: site.hours[k][1],
    })),
    areaServed: site.delivery.towns.map((t) => ({ '@type': 'City', name: `${t}, ${a.region}` })),
    amenityFeature: [
      { '@type': 'LocationFeatureSpecification', name: 'Wheelchair-accessible entrance', value: true },
      { '@type': 'LocationFeatureSpecification', name: 'On-site parking', value: true },
      { '@type': 'LocationFeatureSpecification', name: 'Free local delivery', value: true },
    ],
    paymentAccepted: 'Cash, Credit Card, Debit Card, Mobile Payments, Insurance',
    sameAs: Object.values(site.social).filter(Boolean),
  };
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function breadcrumbLd(site, crumb, pagePath) {
  if (!crumb) return '';
  const data = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${site.url}/` },
      { '@type': 'ListItem', position: 2, name: crumb, item: `${site.url}${pagePath}` },
    ],
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

// Builds FAQPage JSON-LD from the rendered <details class="faq-item"> blocks, so schema always matches the page.
function faqLd(html) {
  const text = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  const items = [...html.matchAll(/<details class="faq-item"[^>]*><summary>([\s\S]*?)<\/summary><div class="faq-item__body">([\s\S]*?)<\/div><\/details>/g)];
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map(([, q, a]) => ({ '@type': 'Question', name: text(q), acceptedAnswer: { '@type': 'Answer', text: text(a) } })),
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

function render(tpl, ctx, partials, raw) {
  for (let i = 0; i < 10 && /\{\{>/.test(tpl); i++) {
    tpl = tpl.replace(/\{\{>\s*([\w-]+)\s*\}\}/g, (_, n) => {
      if (!(n in partials)) throw new Error(`Unknown partial: {{> ${n}}}`);
      return partials[n];
    });
  }
  tpl = tpl.replace(/\{\{#if\s+([\w.]+)\s*\}\}([\s\S]*?)\{\{\/if\}\}/g, (_, p, body) => {
    const v = get(ctx, p);
    return (Array.isArray(v) ? v.length : v) ? body : '';
  });
  return tpl.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, p) => {
    if (p in raw) return raw[p];
    const v = get(ctx, p);
    if (v === undefined) throw new Error(`Unknown token {{${p}}}`);
    return esc(v);
  });
}

async function build() {
  const t0 = Date.now();
  const site = JSON.parse(await readFile(path.join(ROOT, 'site.config.json'), 'utf8'));
  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });
  await cp(path.join(SRC, 'assets'), path.join(DIST, 'assets'), { recursive: true });

  const partials = {};
  for (const f of await readdir(path.join(SRC, 'partials'))) {
    if (f.endsWith('.html')) partials[f.slice(0, -5)] = await readFile(path.join(SRC, 'partials', f), 'utf8');
  }

  const publicSite = { ...site };
  const raw = {
    jsonld: jsonLd(site),
    siteJson: JSON.stringify(publicSite).replace(/</g, '\\u003c'),
    hoursList: hoursHtml(site.hours),
    year: String(new Date().getFullYear()),
    devReload: DEV ? `<script>new EventSource('/__reload').onmessage=()=>location.reload()</script>` : '',
  };

  const urls = [];
  const META_RE = /^\s*<!--meta\s+([\s\S]*?)-->\s*/;
  const pages = (await readdir(path.join(SRC, 'pages'))).filter((f) => f.endsWith('.html'));
  for (const file of pages) {
    const src = await readFile(path.join(SRC, 'pages', file), 'utf8');
    const m = src.match(META_RE);
    const meta = m ? JSON.parse(m[1]) : {};
    const body = m ? src.slice(m[0].length) : src;
    const slug = file.slice(0, -5);
    const pagePath = slug === 'index' ? '/' : slug === '404' ? '/404.html' : `/${slug}/`;
    const page = {
      title: meta.title ? `${meta.title} | ${site.name}` : `${site.name} — ${site.tagline}`,
      description: meta.description || site.description,
      path: pagePath,
      nav: meta.nav || slug,
      robots: slug === '404' ? 'noindex' : 'index,follow',
    };
    const layout = partials.layout.replace('{{content}}', () => body);
    const pageRaw = { ...raw, breadcrumbLd: slug === 'index' || slug === '404' ? '' : breadcrumbLd(site, meta.crumb || meta.title, pagePath) };
    let html;
    try {
      html = render(layout, { site, page }, partials, pageRaw);
    } catch (e) {
      throw new Error(`${file}: ${e.message}`);
    }
    html = html.replaceAll(`data-nav="${page.nav}"`, `data-nav="${page.nav}" aria-current="page"`);
    if (meta.faqSchema) html = html.replace('</head>', () => `  ${faqLd(html)}\n</head>`);
    const out = slug === 'index' ? 'index.html' : slug === '404' ? '404.html' : `${slug}/index.html`;
    await mkdir(path.dirname(path.join(DIST, out)), { recursive: true });
    await writeFile(path.join(DIST, out), html);
    if (slug !== '404' && meta.sitemap !== false) urls.push(pagePath);
  }

  const today = new Date().toISOString().slice(0, 10);
  await writeFile(path.join(DIST, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .sort()
      .map((u) => `  <url><loc>${site.url}${u}</loc><lastmod>${today}</lastmod></url>`)
      .join('\n')}\n</urlset>\n`);
  await writeFile(path.join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${site.url}/sitemap.xml\n`);
  const hoursText = DAY_KEYS.map((k) => `- ${DAY_NAMES[k]}: ${site.hours[k] ? `${fmtTime(site.hours[k][0])} – ${fmtTime(site.hours[k][1])}` : 'Closed'}`).join('\n');
  await writeFile(path.join(DIST, 'llms.txt'),
    `# ${site.name}\n\n> ${site.description}\n\n## Location\n${site.address.street}, ${site.address.city}, ${site.address.region} ${site.address.postal}\nPhone: ${site.phone} · Fax: ${site.fax}\n\n## Hours\n${hoursText}\n\n## Pages\n${urls
      .sort()
      .map((u) => `- ${site.url}${u}`)
      .join('\n')}\n`);
  console.log(`Built ${pages.length} pages in ${Date.now() - t0}ms -> dist/`);
}

function serve() {
  const MIME = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
    '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
  };
  const clients = new Set();
  createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/__reload') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write('\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    let file = path.join(DIST, path.normalize(decodeURIComponent(url.pathname)));
    if (!file.startsWith(DIST)) { res.writeHead(403).end(); return; }
    try {
      if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
      await stat(file);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      createReadStream(file).on('error', () => res.end()).pipe(res);
    } catch {
      res.writeHead(404, { 'Content-Type': MIME['.html'] });
      // dist/ is briefly empty during a rebuild; never let a missing file crash the server
      createReadStream(path.join(DIST, '404.html')).on('error', () => res.end('Not found')).pipe(res);
    }
  }).listen(PORT, () => console.log(`\n  Local:  http://localhost:${PORT}\n`));

  let timer;
  const rebuild = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        await build();
        for (const c of clients) c.write('data: reload\n\n');
      } catch (e) {
        console.error('Build failed:', e.message);
      }
    }, 120);
  };
  watch(SRC, { recursive: true }, rebuild);
  watch(path.join(ROOT, 'site.config.json'), rebuild);
}

try {
  await build();
  if (DEV) serve();
} catch (e) {
  console.error('Build failed:', e.message);
  process.exit(1);
}
