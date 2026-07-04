const { google } = require('googleapis');

/**
 * GET /api/test-app-status?matrixId=xxxx
 * Poll this until state is FINISHED, ERROR, or INVALID.
 */
async function getAuthClient() {
  const credentials = JSON.parse(process.env.GCP_SERVICE_ACCOUNT_JSON);
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  });
  return auth.getClient();
}

module.exports = async (req, res) => {
  const { matrixId } = req.query;
  const projectId = process.env.GCP_PROJECT_ID;
  if (!matrixId) return res.status(400).json({ error: 'Missing matrixId' });

  try {
    const authClient = await getAuthClient();
    const testing = google.testing({ version: 'v1', auth: authClient });
    const result = await testing.projects.testMatrices.get({ projectId, testMatrixId: matrixId });

    const state = result.data.state;
    const execution = result.data.testExecutions && result.data.testExecutions[0];
    const outcome = execution && execution.testResult;

    if (!['FINISHED', 'ERROR', 'INVALID'].includes(state)) {
      return res.status(200).json({ state }); // still running — frontend keeps polling
    }

    const scenarios = [
      {
        given: 'the APK is uploaded to a real Android device (Pixel 2, Android 11)',
        when: 'it is installed',
        then: state !== 'ERROR' ? 'installed successfully' : 'installation failed',
        pass: state !== 'ERROR',
      },
      {
        given: 'the app is installed',
        when: 'it is launched',
        then: outcome === 'PASSED' ? 'launched without crashing' : 'crashed on launch or during the automated crawl',
        pass: outcome === 'PASSED',
      },
      {
        given: 'the app is running',
        when: 'Robo automatically crawls its screens for up to 5 minutes',
        then: `crawl finished with result: ${state}`,
        pass: state === 'FINISHED',
      },
    ];

    const passed = scenarios.filter((s) => s.pass).length;
    res.status(200).json({
      state,
      tool: 'Firebase Test Lab — Robo (automated APK crawl)',
      passed,
      total: scenarios.length,
      scenarios,
    });
  } catch (e) {
    res.status(500).json({ error: 'Status check failed', detail: e.message });
  }
};
