const { google } = require('googleapis');
const { Storage } = require('@google-cloud/storage');
const formidable = require('formidable');

/**
 * POST /api/test-app  (multipart/form-data, field name "apk")
 *
 * Real Appium scripts need to know an app's specific button/screen locators,
 * so they can't generically test a stranger's random APK. Google's Firebase
 * Test Lab "Robo test" solves this: it auto-crawls any app's UI on a real
 * Android device with zero scripting, and reports crashes/ANRs. That's what
 * this route kicks off.
 *
 * Requires these Vercel env vars (see README.md for full setup):
 *   GCP_PROJECT_ID
 *   GCS_BUCKET
 *   GCP_SERVICE_ACCOUNT_JSON   (the full service account key JSON, as a string)
 *
 * Because a Robo run takes several minutes — longer than a serverless
 * function can block for — this route only *starts* the run and returns a
 * matrixId immediately. The frontend polls /api/test-app-status with that
 * id until the run finishes.
 */
module.exports.config = { api: { bodyParser: false } };

async function getAuthClient() {
  const credentials = JSON.parse(process.env.GCP_SERVICE_ACCOUNT_JSON);
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  });
  return auth.getClient();
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });

  const projectId = process.env.GCP_PROJECT_ID;
  const bucketName = process.env.GCS_BUCKET;
  if (!projectId || !bucketName || !process.env.GCP_SERVICE_ACCOUNT_JSON) {
    return res.status(500).json({
      error: 'Server not configured for app testing. Missing GCP_PROJECT_ID, GCS_BUCKET, or GCP_SERVICE_ACCOUNT_JSON. See README.md.',
    });
  }

  try {
    const form = formidable({ maxFileSize: 200 * 1024 * 1024 });
    const [, files] = await form.parse(req);
    const apkFile = Array.isArray(files.apk) ? files.apk[0] : files.apk;
    if (!apkFile) return res.status(400).json({ error: 'No apk file uploaded (field name must be "apk")' });

    const authClient = await getAuthClient();

    // 1. Upload the APK to Cloud Storage
    const storage = new Storage({ authClient, projectId });
    const destName = `droptest-apks/${Date.now()}-${apkFile.originalFilename}`;
    await storage.bucket(bucketName).upload(apkFile.filepath, { destination: destName });
    const gcsPath = `gs://${bucketName}/${destName}`;

    // 2. Kick off a Robo test — no scripting required, works on any APK
    const testing = google.testing({ version: 'v1', auth: authClient });
    const matrix = await testing.projects.testMatrices.create({
      projectId,
      requestBody: {
        testSpecification: {
          androidRoboTest: { appApk: { gcsPath } },
        },
        environmentMatrix: {
          androidDeviceList: {
            androidDevices: [{ androidModelId: 'Pixel2', androidVersionId: '30', locale: 'en', orientation: 'portrait' }],
          },
        },
        resultStorage: {
          googleCloudStorage: { gcsPath: `gs://${bucketName}/droptest-results/${Date.now()}` },
        },
      },
    });

    res.status(200).json({
      matrixId: matrix.data.testMatrixId,
      state: matrix.data.state,
      message: 'Robo test started on a real device. This takes a few minutes — poll /api/test-app-status with this matrixId.',
    });
  } catch (e) {
    res.status(500).json({ error: 'Could not start app test', detail: e.message });
  }
};
