/**
 * After Facebook answers with an error, decide whether the post might still have been created.
 * Server errors and Meta's generic "unknown"/"temporarily unavailable" codes can happen after publishing,
 * so they must NOT be retried automatically (that could create a duplicate post).
 */
export function classifyFacebookError(status, data) {
  const code = data?.error?.code;
  const message = data?.error?.message || `Facebook request failed (HTTP ${status})`;
  const uncertain = status >= 500 || code === 1 || code === 2;
  return {
    ok: false,
    uncertain,
    note: uncertain ? `${message} Facebook may or may not have published this post. Check the Page before retrying.` : message,
  };
}
