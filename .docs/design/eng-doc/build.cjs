// Builds the Ghosties engineering design PDF: src/*.html in order, a cover, a contents page with page numbers.
// Two passes: render once, read each heading's page from the PDF text, then render again with the numbers filled in.
// Run: node build.cjs   (needs Google Chrome and poppler's pdftotext)
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");

const DIR = __dirname;
const OUT = path.join(DIR, "ghosties-engineering-design.pdf");
const HTML = path.join(DIR, "design.html");

const MARK = `<svg viewBox="0 0 48 48" aria-hidden="true"><g transform="translate(4.2 4.6) scale(.86)"><path d="M26.6 14.2c7.4-.4 13.6 5 14 12.2.4 7.6-5.2 13.6-12.6 14.4-7.8.8-15-4.2-15.6-11.8-.6-7.8 6-14.4 14.2-14.8z" fill="#F2A06A" opacity=".4"/><path d="M28.4 17.4c6 .4 10.6 5 10.2 10.8-.4 6.2-5.4 10.4-11.4 10.2-6.2-.2-10.6-5-10-10.8.6-6 5.2-10.6 11.2-10.2z" fill="#F2A06A" opacity=".26"/></g><path d="M13.8 39.4C13 31 12.5 23.6 14.4 17.7 16.2 12.3 20 9.2 24.4 9.2c5.6 0 9.2 4.3 9.4 10.7.2 6.2.6 13.2 1.8 19.3-1.8 2.4-4 2.4-5.4.2-1.6 2.4-4 2.4-5.4 0-1.6 2.4-4 2.4-5.4 0-1.4 2-3.4 2.2-4.8.4" fill="none" stroke="#3A2E27" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="21" cy="20.2" rx="1.45" ry="1.75" fill="#3A2E27"/><ellipse cx="27.6" cy="20.2" rx="1.45" ry="1.75" fill="#3A2E27"/></svg>`;

// Cover landscape: washed peaks with an ink line, lanterns on the ridge. Drawn once, by hand.
const COVER_ART = `<svg viewBox="0 0 816 1056" preserveAspectRatio="xMidYMax slice"><g transform="translate(0 70)">
  <defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFEFB"/><stop offset=".55" stop-color="#FFFEFB"/><stop offset="1" stop-color="#FCE6D6"/></linearGradient></defs>
  <rect width="816" height="1056" fill="url(#sk)"/>
  <circle cx="640" cy="640" r="54" fill="#F2B53F" opacity=".28"/><circle cx="640" cy="640" r="34" fill="#F2B53F" opacity=".3"/>
  <path d="M0 800 L120 690 L190 742 L300 610 L392 700 L470 640 L560 726 L660 618 L740 676 L816 640 L816 1056 L0 1056Z" fill="#E3EEF7"/>
  <path d="M0 800 L120 690 L190 742 L300 610 L392 700 L470 640 L560 726 L660 618 L740 676 L816 640" fill="none" stroke="#7FAED6" stroke-width="1.6" stroke-linejoin="round" opacity=".7"/>
  <path d="M0 880 C90 830 160 820 250 846 C330 868 400 800 500 808 C600 816 660 860 816 830 L816 1056 L0 1056Z" fill="#E7F0DE"/>
  <path d="M0 880 C90 830 160 820 250 846 C330 868 400 800 500 808 C600 816 660 860 816 830" fill="none" stroke="#3A2E27" stroke-width="1.5" stroke-linecap="round"/>
  <path d="M0 960 C120 930 220 944 330 952 C460 962 560 920 816 936 L816 1056 L0 1056Z" fill="#F6F1E8"/>
  <path d="M0 960 C120 930 220 944 330 952 C460 962 560 920 816 936" fill="none" stroke="#3A2E27" stroke-width="1.3" stroke-linecap="round" opacity=".8"/>
  <g stroke="#3A2E27" stroke-width="1.3" fill="#F2B53F"><line x1="250" y1="846" x2="250" y2="826"/><circle cx="250" cy="820" r="6"/><line x1="500" y1="808" x2="500" y2="788"/><circle cx="500" cy="782" r="6"/><line x1="700" y1="842" x2="700" y2="822"/><circle cx="700" cy="816" r="6"/></g>
  <g transform="translate(560 748) scale(1.45)"><path d="M13.8 39.4C13 31 12.5 23.6 14.4 17.7 16.2 12.3 20 9.2 24.4 9.2c5.6 0 9.2 4.3 9.4 10.7.2 6.2.6 13.2 1.8 19.3-1.8 2.4-4 2.4-5.4.2-1.6 2.4-4 2.4-5.4 0-1.6 2.4-4 2.4-5.4 0-1.4 2-3.4 2.2-4.8.4" fill="#fff" stroke="#3A2E27" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="21" cy="20.2" rx="1.45" ry="1.75" fill="#3A2E27"/><ellipse cx="27.6" cy="20.2" rx="1.45" ry="1.75" fill="#3A2E27"/></g>
  <g fill="#fff" opacity=".9"><circle cx="120" cy="560" r="2"/><circle cx="210" cy="620" r="1.6"/><circle cx="430" cy="580" r="1.8"/><circle cx="560" cy="540" r="1.5"/><circle cx="760" cy="590" r="2"/></g>
</g></svg>`;

const COVER = `<section class="cover">
  <div class="art">${COVER_ART}</div>
  <div class="inner">
    <div class="brand">${MARK}<span>Ghosties</span></div>
    <div class="kicker">Engineering design · Version 0.9</div>
    <h1>The Ghosties engine and platform, <em>for engineers</em></h1>
    <p class="lede">Mechanisms, invariants, protocols, data layouts and budgets for the pilot build. Written for engineers reviewing the design; the product case is in the companion technical design, version 1.0.</p>
  </div>
  <div class="meta">
    <div><b>Status</b>In review</div>
    <div><b>Author</b>Naib Baghirov</div>
    <div><b>Date</b>22 December 2026</div>
    <div><b>Reviewers</b>Principal engineers: engine, systems, security, ML</div>
  </div>
</section>`;

function sources() {
    return fs.readdirSync(path.join(DIR, "src")).filter((f) => f.endsWith(".html")).sort()
        .map((f) => fs.readFileSync(path.join(DIR, "src", f), "utf8")).join("\n");
}

function headings(body) {
    const out = [];
    const re = /<section class="chapter"[^>]*data-num="([^"]+)"[^>]*data-title="([^"]+)"|<h3><span class="n">([^<]+)<\/span>([^<]+)<\/h3>/g;
    let m;
    while ((m = re.exec(body))) {
        if (m[1]) out.push({ level: 2, num: m[1], title: m[2] });
        else out.push({ level: 3, num: m[3].trim(), title: m[4].trim() });
    }
    return out;
}

function tocHTML(list, pages) {
    const items = list.map((h, i) => `<li class="l${h.level}"><span class="t"><span class="no">${h.num}</span>${h.title}</span><span class="dots"></span><span class="pg">${pages ? pages[i] || "" : "00"}</span></li>`).join("");
    return `<section class="toc"><h2>Contents</h2><ol>${items}</ol></section>`;
}

function page(body, toc) {
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Ghosties engineering design</title><link rel="stylesheet" href="style.css"></head><body>${COVER}${toc}${body}</body></html>`;
}

async function render(browser, html) {
    fs.writeFileSync(HTML, html);
    const p = await browser.newPage();
    await p.goto("file://" + HTML, { waitUntil: "networkidle" });
    await p.evaluate(() => document.fonts.ready);
    await p.pdf({ path: OUT, preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false });
    await p.close();
}

function norm(s) { return s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase(); }

function findPages(list) {
    const n = +/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [OUT]).toString())[1];
    const texts = [];
    for (let i = 1; i <= n; i++) texts.push(norm(execFileSync("pdftotext", ["-f", String(i), "-l", String(i), OUT, "-"]).toString()));
    const tocPages = 1 + Math.max(1, texts.findIndex((t, i) => i > 0 && !t.includes("contents")) - 1);
    let from = tocPages + 1;
    return { n, pages: list.map((h) => {
        const key = norm(h.level === 2 ? h.title : h.num + " " + h.title);
        for (let i = from; i < n; i++) if (texts[i].includes(key) || (h.level === 3 && texts[i].includes(norm(h.title)))) { from = i; return i + 1; }
        return "";
    }) };
}

(async () => {
    const body = sources();
    const list = headings(body);
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    await render(browser, page(body, tocHTML(list, null)));
    const { n, pages } = findPages(list);
    await render(browser, page(body, tocHTML(list, pages)));
    await browser.close();
    const missing = list.filter((h, i) => !pages[i]).map((h) => h.num + " " + h.title);
    console.log(`${n} pages, ${list.length} headings` + (missing.length ? `, not found: ${missing.join("; ")}` : ""));
})();
