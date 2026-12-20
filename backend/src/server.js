import dns from 'node:dns';
import { env } from './config/env.js';
import { getDb } from './db/database.js';
import { createApp } from './app.js';

dns.setDefaultResultOrder('ipv4first');

const app = await createApp();

app.listen(env.port, env.host, () => {
  console.log(
    `TRIANGLE LIFTS Backend API running at http://localhost:${env.port}/api/v1`,
  );
  console.log(
    `TRIANGLE LIFTS Swagger Docs running at http://localhost:${env.port}/api-docs`,
  );
  console.log(
    `Database Connected: ${getDb().dialect.toUpperCase()} (${getDb().dialect === 'mysql' ? `${env.dbHost}:${env.dbPort}/${env.dbDatabase}` : 'local SQLite'})`,
  );
  console.log(`Admin Login: ${env.adminEmail} / ${env.adminPassword}`);
  console.log(
    `AI Visualization Provider configured: ${env.isAiProviderConfigured ? 'YES' : 'NO (add GEMINI_API_KEY in .env)'}`,
  );
});
