const chromium = require('@sparticuz/chromium');
const { chromium: playwright } = require('playwright-core');

/**
 * POST /api/test-website
 * body: { url: "https://example.com" }
 *
 * Runs a Gherkin-style scenario suite against the given URL using a real
 * headless Chromium instance (via @sparticuz/chromium, sized for serverless).
 */
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });

  const { url } = req.body || {};
  if (!url || !/^https?:\/\//i.test(url)) {
    return res.status(400).json({ error: 'Provide a valid url starting with http:// or https://' });
  }

  const scenarios = [];
  const start = Date.now();
  let browser;

  try {
    browser = await playwright.launch({
      args: chromium.args,
      executablePath: await chromium.executablePath(),
      headless: true,
    });
    const context = await browser.newContext();
    const page = await context.newPage();

    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    // Scenario 1: homepage loads successfully and quickly
    let t0 = Date.now();
    let response;
    try {
      response = await page.goto(url, { waitUntil: 'load', timeout: 20000 });
      const loadTime = Date.now() - t0;
      scenarios.push({
        given: 'a visitor navigates to the site',
        when: 'the homepage is requested',
        then: `it responds within 5s (took ${loadTime}ms, status ${response ? response.status() : 'unknown'})`,
        pass: loadTime < 5000 && !!response && response.ok(),
        duration: loadTime,
      });
    } catch (e) {
      scenarios.push({
        given: 'a visitor navigates to the site',
        when: 'the homepage is requested',
        then: `it loads successfully — failed: ${e.message}`,
        pass: false,
        duration: Date.now() - t0,
      });
    }

    // Scenario 2: page has a non-empty title
    t0 = Date.now();
    try {
      const title = await page.title();
      scenarios.push({
        given: 'the homepage has loaded',
        when: 'the page title is read',
        then: `it is non-empty (found "${title || '(blank)'}")`,
        pass: !!title && title.trim().length > 0,
        duration: Date.now() - t0,
      });
    } catch (e) {
      scenarios.push({ given: 'the homepage has loaded', when: 'the page title is read', then: `failed: ${e.message}`, pass: false, duration: Date.now() - t0 });
    }

    // Scenario 3: internal links resolve without error
    t0 = Date.now();
    try {
      const links = await page.$$eval('a[href]', (as) => as.map((a) => a.href).filter((h) => h.startsWith('http')));
      const origin = new URL(url).origin;
      const sameOrigin = [...new Set(links)].filter((l) => l.startsWith(origin)).slice(0, 8);
      const broken = [];
      for (const link of sameOrigin) {
        try {
          const r = await context.request.get(link, { timeout: 8000 });
          if (r.status() >= 400) broken.push(link);
        } catch {
          broken.push(link);
        }
      }
      scenarios.push({
        given: `${sameOrigin.length} internal link(s) were found on the homepage`,
        when: 'each is requested',
        then: broken.length ? `${broken.length} returned an error: ${broken.slice(0, 3).join(', ')}` : 'all resolved successfully',
        pass: broken.length === 0,
        duration: Date.now() - t0,
      });
    } catch (e) {
      scenarios.push({ given: 'internal links exist on the page', when: 'they are checked', then: `failed: ${e.message}`, pass: false, duration: Date.now() - t0 });
    }

    // Scenario 4: no console errors on load
    scenarios.push({
      given: 'the homepage has finished loading',
      when: 'the browser console is inspected',
      then: consoleErrors.length ? `${consoleErrors.length} error(s) found: ${consoleErrors.slice(0, 3).join(' | ')}` : 'no errors were logged',
      pass: consoleErrors.length === 0,
      duration: 0,
    });

    // Scenario 5: page renders on a mobile viewport
    t0 = Date.now();
    try {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.reload({ waitUntil: 'load', timeout: 20000 });
      const bodyHeight = await page.evaluate(() => document.body.scrollHeight);
      scenarios.push({
        given: 'a 375×812 mobile viewport',
        when: 'the page is reloaded',
        then: `content rendered (body height ${bodyHeight}px)`,
        pass: bodyHeight > 0,
        duration: Date.now() - t0,
      });
    } catch (e) {
      scenarios.push({ given: 'a 375×812 mobile viewport', when: 'the page is reloaded', then: `failed: ${e.message}`, pass: false, duration: Date.now() - t0 });
    }

    await browser.close();
  } catch (e) {
    if (browser) await browser.close().catch(() => {});
    return res.status(500).json({ error: 'Test run failed to start', detail: e.message });
  }

  const passed = scenarios.filter((s) => s.pass).length;
  res.status(200).json({
    target: url,
    tool: 'Playwright',
    passed,
    total: scenarios.length,
    durationMs: Date.now() - start,
    scenarios,
  });
};
