import { createGateway } from '../gateway/server.mjs';

// Exact deployment origins only; custom domains can be added through ALLOWED_ORIGINS.
const origins = [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
  .filter(Boolean).map(host => `https://${host}`);
origins.push(...(process.env.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean));

export default createGateway({ websocketPath: '/api/game', origins }).server;
