import path from 'node:path';
import cors from 'cors';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { initDatabase } from './db/database.js';
import { openApiSpec } from './docs/openapi.js';
import adminRoutes from './routes/adminRoutes.js';
import authRoutes from './routes/authRoutes.js';
import enquiryRoutes from './routes/enquiryRoutes.js';
import liftRoutes from './routes/liftRoutes.js';
import visualizationRoutes from './routes/visualizationRoutes.js';

export function createApp({ dbPath } = {}) {
  initDatabase(dbPath);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Static assets for lift models and uploaded photos
  app.use(
    '/assets/models',
    express.static(path.resolve(process.cwd(), 'public', 'models')),
  );
  app.use(
    '/uploads',
    express.static(path.resolve(process.cwd(), 'uploads')),
  );

  // Admin Panel UI (disable HTML caching so UI updates show immediately)
  const adminPublicDir = path.resolve(process.cwd(), '..', 'admin', 'public');
  app.use(
    '/admin',
    express.static(adminPublicDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-store');
        }
      },
    }),
  );
  app.get('/admin/*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(adminPublicDir, 'index.html'));
  });

  // Swagger UI (clean: no topbar, no Servers dropdown, no schema clutter)
  app.use(
    '/api-docs',
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, {
      customSiteTitle: 'TRIANGLE LIFTS — API Docs',
      customCss:
        '.swagger-ui .topbar, .swagger-ui .servers-title, .swagger-ui .servers, .swagger-ui .scheme-container .schemes > label { display: none !important; }',
      swaggerOptions: {
        docExpansion: 'list',
        defaultModelsExpandDepth: -1,
        persistAuthorization: true,
      },
    }),
  );

  app.get('/api/v1/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'triangle-lifts-backend',
      aiConfigured: env.isAiProviderConfigured,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/lifts', liftRoutes);
  app.use('/api/v1/visualizations', visualizationRoutes);
  app.use('/api/v1/enquiries', enquiryRoutes);
  app.use('/api/v1/admin', adminRoutes);

  // Global error handler
  app.use((err, _req, res, _next) => {
    const status = err.name === 'MulterError' ? 400 : err.status || 500;
    res.status(status).json({
      error: err.message || 'Internal server error',
    });
  });

  return app;
}
