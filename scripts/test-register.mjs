import { register } from 'node:module';

register('./test-alias-loader.mjs', import.meta.url);

// Tests never read the real deploy queue: a deploy waiting to run holds the application worker
// (src/lib/deploy-hold.ts) and would make claim tests fail on this machine only.
process.env.DEPLOY_QUEUE_DIR ??= '/nonexistent/agentic-journal-test-deploy-queue';

// Nor does any test reach his phone: without these, a test that records an employer email would find OpenClaw's real
// Telegram bot in ~/.openclaw. The address answers nothing. (The results suite's Journal sets its own recorder.)
process.env.TELEGRAM_API_URL ??= 'http://127.0.0.1:9';
process.env.TASK_WORKER_TELEGRAM_BOT_TOKEN ??= 'test';
process.env.TASK_WORKER_TELEGRAM_TARGET ??= 'test';
