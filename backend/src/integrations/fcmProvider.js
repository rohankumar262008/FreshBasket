const fs = require('fs');
const path = require('path');

let initializedApp = null;
let messagingClient = null;

function getMessagingClient(env) {
  if (messagingClient) return messagingClient;
  const serviceAccountPath = env?.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (!serviceAccountPath) {
    return null;
  }

  const resolved = path.resolve(serviceAccountPath);
  if (!fs.existsSync(resolved)) {
    return null;
  }

  // eslint-disable-next-line global-require
  const admin = require('firebase-admin');
  if (!initializedApp) {
    // eslint-disable-next-line global-require, import/no-dynamic-require
    const serviceAccount = require(resolved);
    initializedApp =
      admin.apps.length > 0
        ? admin.app()
        : admin.initializeApp({
            credential: admin.credential.cert(serviceAccount)
          });
  }
  messagingClient = admin.messaging(initializedApp);
  return messagingClient;
}

function stringifyData(data = {}) {
  const out = {};
  for (const [k, v] of Object.entries(data || {})) {
    out[String(k)] = v === undefined || v === null ? '' : String(v);
  }
  return out;
}

async function sendMulticast({ tokens, title, body, data = {}, env }) {
  if (!tokens || tokens.length === 0) {
    return { mode: 'noop', successCount: 0, failureCount: 0, invalidTokens: [], retryable: false };
  }

  const client = getMessagingClient(env);
  if (!client) {
    if (env?.NODE_ENV === 'development') {
      // Safe local dev log without secrets or PII
      // eslint-disable-next-line no-console
      console.info(`[FCM:local] ${title} -> ${tokens.length} device token(s)`);
    }
    return {
      mode: 'console',
      successCount: tokens.length,
      failureCount: 0,
      invalidTokens: [],
      retryable: false
    };
  }

  const response = await client.sendEachForMulticast({
    tokens,
    notification: { title, body },
    data: stringifyData(data)
  });

  const invalidTokens = [];
  let transientErrors = 0;

  response.responses.forEach((resp, idx) => {
    if (!resp.success && resp.error) {
      const code = resp.error.code || '';
      if (
        code === 'messaging/registration-token-not-registered' ||
        code === 'messaging/invalid-registration-token'
      ) {
        invalidTokens.push(tokens[idx]);
      } else {
        transientErrors += 1;
      }
    }
  });

  return {
    mode: 'fcm',
    successCount: response.successCount,
    failureCount: response.failureCount,
    invalidTokens,
    retryable: transientErrors > 0 && response.successCount === 0
  };
}

module.exports = {
  sendMulticast
};
