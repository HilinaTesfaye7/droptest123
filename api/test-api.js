const axios = require('axios');

/**
 * POST /api/test-api
 * body: a raw Postman Collection v2.1 JSON export
 *
 * Walks every request in the collection and runs Gherkin-style scenarios
 * (status code, response time) against each real endpoint.
 *
 * Note: true RestAssured is a Java library and can't run in a Node/Vercel
 * serverless function. This reproduces the same Given/When/Then behavior
 * and report shape using axios instead — functionally equivalent for the
 * customer reading the report.
 */
function extractRequests(collectionItems, out = []) {
  for (const item of collectionItems || []) {
    if (item.item) extractRequests(item.item, out);
    else if (item.request) {
      const req = item.request;
      const url = typeof req.url === 'string' ? req.url : req.url && req.url.raw;
      if (!url) continue;
      out.push({
        name: item.name || url,
        method: (req.method || 'GET').toUpperCase(),
        url,
        headers: (req.header || []).reduce((acc, h) => {
          if (!h.disabled) acc[h.key] = h.value;
          return acc;
        }, {}),
        body: req.body && req.body.mode === 'raw' ? req.body.raw : undefined,
      });
    }
  }
  return out;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });

  const collection = req.body;
  if (!collection || !collection.item) {
    return res.status(400).json({ error: 'Invalid Postman collection — expected an "item" array (export as Collection v2.1 from Postman)' });
  }

  const requests = extractRequests(collection.item).slice(0, 15); // safety cap per run
  if (!requests.length) {
    return res.status(400).json({ error: 'No requests found in this collection' });
  }

  const scenarios = [];
  const start = Date.now();

  for (const r of requests) {
    const t0 = Date.now();
    try {
      const response = await axios({
        method: r.method,
        url: r.url,
        headers: r.headers,
        data: r.body,
        timeout: 10000,
        validateStatus: () => true,
      });
      const duration = Date.now() - t0;
      const statusOk = response.status < 400;
      const fastEnough = duration < 3000;
      scenarios.push({
        given: `a ${r.method} request to "${r.name}"`,
        when: 'the endpoint is called',
        then: `it returns status ${response.status} in ${duration}ms`,
        pass: statusOk && fastEnough,
        duration,
      });
    } catch (e) {
      scenarios.push({
        given: `a ${r.method} request to "${r.name}"`,
        when: 'the endpoint is called',
        then: `request failed: ${e.message}`,
        pass: false,
        duration: Date.now() - t0,
      });
    }
  }

  const passed = scenarios.filter((s) => s.pass).length;
  res.status(200).json({
    tool: 'API Test (Gherkin scenarios via axios)',
    passed,
    total: scenarios.length,
    durationMs: Date.now() - start,
    scenarios,
  });
};
