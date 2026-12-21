import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { getDb, initDatabase } from './db/database.js';
import { openApiSpec } from './docs/openapi.js';
import adminRoutes from './routes/adminRoutes.js';
import authRoutes from './routes/authRoutes.js';
import enquiryRoutes from './routes/enquiryRoutes.js';
import liftRoutes from './routes/liftRoutes.js';
import visualizationRoutes from './routes/visualizationRoutes.js';

export async function createApp({ dbPath } = {}) {
  await initDatabase(dbPath);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const backendRoot = path.resolve(__dirname, '..');

  // Static assets for lift models, 3D AR GLB models, and uploaded photos
  app.use(
    '/assets/models',
    express.static(path.join(backendRoot, 'public', 'models')),
  );
  app.use(
    '/assets/models-3d',
    express.static(path.join(backendRoot, 'public', 'models-3d'), {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.glb')) {
          res.setHeader('Content-Type', 'model/gltf-binary');
          res.setHeader('Access-Control-Allow-Origin', '*');
        }
      },
    }),
  );
  app.use(
    '/uploads',
    express.static(path.join(backendRoot, 'uploads')),
  );

  // Admin Panel UI (served at /admin and /admin/)
  const adminPublicDir = path.resolve(backendRoot, '..', 'admin', 'public');
  const adminIndexPath = path.join(adminPublicDir, 'index.html');
  const sendAdminHtml = (_req, res) => {
    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, proxy-revalidate',
    );
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile(adminIndexPath);
  };

  app.get(['/admin', '/admin/', '/admin/index.html'], sendAdminHtml);
  app.use(
    '/admin',
    express.static(adminPublicDir, {
      index: false,
      etag: false,
      lastModified: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader(
            'Cache-Control',
            'no-store, no-cache, must-revalidate, proxy-revalidate',
          );
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
      },
    }),
  );
  app.get('/admin/*', sendAdminHtml);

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
      database: getDb().dialect,
      aiConfigured: env.isAiProviderConfigured,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/lifts', liftRoutes);
  app.use('/api/v1/visualizations', visualizationRoutes);
  app.use('/api/v1/enquiries', enquiryRoutes);
  app.use('/api/v1/admin', adminRoutes);

  app.use((err, _req, res, _next) => {
    const status = err.name === 'MulterError' ? 400 : err.status || 500;
    res.status(status).json({
      error: err.message || 'Internal server error',
    });
  });

  return app;
}
