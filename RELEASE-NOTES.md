# NOVA local build — release notes

This ZIP was assembled locally from the newer one-day-scheduler source archive and additional offline code changes. No GitHub repository was modified.

## Added
- PostgreSQL-backed conversations and message history.
- Persistent NOVA chat threads.
- Configurable Gemini, OpenAI and Anthropic API providers.
- ChatGPT-style `mapping` JSON import support plus generic message-array import.
- Conversation search/list, export and deletion endpoints.
- Unified inbox UI foundation.
- WhatsApp Business Cloud API webhook ingestion and outbound text messaging path.
- Webhook signature verification using `META_APP_SECRET`.
- Production API-key authentication and CORS allow-listing.
- Small explicit chat tools for publishing pause/resume, queue/platform queries and post generation.
- More careful scheduler state handling and a `needs_review` state for uncertain in-flight publishes.
- Safer queue mutation using PostgreSQL row locking.

## Checks run
- All backend `.js` files passed `node --check`.
- Three Node unit tests passed.
- Dashboard production build was not run: npm package installation could not reach `registry.npmjs.org` because of a DNS/network error in this environment.
- No live Neon database, Render deployment, Meta webhook or real social account credentials were available for end-to-end tests.

## Not complete
See `README.md` for unsupported and credential-gated features. This is a consolidated development build, not a claim that every part of NOVA's long-term vision is production-ready.
