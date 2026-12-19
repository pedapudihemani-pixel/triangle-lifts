export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'TRIANGLE LIFTS API',
    version: '1.0.0',
    description: 'Live REST API for TRIANGLE LIFTS Mobile App & Admin Panel.',
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  tags: [
    { name: 'Auth', description: 'Customer sign in, registration, password reset & preferences' },
    { name: 'Lifts', description: 'Live TRIANGLE LIFTS catalogue' },
    { name: 'AI Studio', description: 'House photo upload, AI lift visualization & saved renders' },
    { name: 'Enquiries', description: 'Site survey requests & installation tracking' },
    { name: 'Admin', description: 'Admin Panel management APIs' },
  ],
  paths: {
    '/api/v1/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register customer account',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['full_name', 'email', 'mobile', 'password'],
                properties: {
                  full_name: { type: 'string' },
                  email: { type: 'string' },
                  mobile: { type: 'string' },
                  city: { type: 'string' },
                  password: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { 201: { description: 'Created' }, 409: { description: 'Email exists' } },
      },
    },
    '/api/v1/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Customer login (email or mobile)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['identifier', 'password'],
                properties: {
                  identifier: { type: 'string' },
                  password: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { 200: { description: 'Authenticated' }, 401: { description: 'Invalid credentials' } },
      },
    },
    '/api/v1/auth/forgot-password': {
      post: {
        tags: ['Auth'],
        summary: 'Request 6-digit password reset code',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['identifier'],
                properties: { identifier: { type: 'string' } },
              },
            },
          },
        },
        responses: { 200: { description: 'Code generated' }, 404: { description: 'Account not found' } },
      },
    },
    '/api/v1/auth/reset-password': {
      post: {
        tags: ['Auth'],
        summary: 'Verify code and set new password',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['identifier', 'code', 'newPassword'],
                properties: {
                  identifier: { type: 'string' },
                  code: { type: 'string' },
                  newPassword: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { 200: { description: 'Password updated' }, 400: { description: 'Invalid or expired code' } },
      },
    },
    '/api/v1/auth/preferences': {
      patch: {
        tags: ['Auth'],
        summary: 'Update alert & metric unit preferences',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  siteSurveyAlerts: { type: 'boolean' },
                  useMetricDimensions: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: { 200: { description: 'Updated' } },
      },
    },
    '/api/v1/lifts': {
      get: {
        tags: ['Lifts'],
        summary: 'List all lift models (optional category filter)',
        parameters: [
          {
            name: 'category',
            in: 'query',
            schema: {
              type: 'string',
              enum: ['all', 'glass', 'hydraulic', 'vacuum', 'underStair'],
            },
          },
        ],
        responses: { 200: { description: 'OK' } },
      },
    },
    '/api/v1/visualizations/generate': {
      post: {
        tags: ['AI Studio'],
        summary: 'Upload house photos & generate AI lift placement',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['house_photos', 'lift_model_id'],
                properties: {
                  house_photos: {
                    type: 'array',
                    items: { type: 'string', format: 'binary' },
                  },
                  lift_model_id: { type: 'string' },
                  room_label: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Generated render URL & fit score' },
          422: { description: 'No suitable lift space detected' },
        },
      },
    },
    '/api/v1/visualizations/generate-from-video': {
      post: {
        tags: ['AI Studio'],
        summary: 'Upload 20s 360° house video & generate best-spot lift installation',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['house_video', 'lift_model_id'],
                properties: {
                  house_video: { type: 'string', format: 'binary' },
                  lift_model_id: { type: 'string' },
                  room_label: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Best 360° frame & generated lift installation preview' },
          422: { description: 'No suitable lift space detected' },
        },
      },
    },
    '/api/v1/visualizations/renders': {
      get: {
        tags: ['AI Studio'],
        summary: 'List user saved renders',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'OK' } },
      },
      post: {
        tags: ['AI Studio'],
        summary: 'Save render to profile',
        security: [{ bearerAuth: [] }],
        responses: { 201: { description: 'Saved' } },
      },
    },
    '/api/v1/visualizations/renders/{id}': {
      delete: {
        tags: ['AI Studio'],
        summary: 'Delete saved render',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: { 204: { description: 'Deleted' } },
      },
    },
    '/api/v1/enquiries': {
      get: {
        tags: ['Enquiries'],
        summary: 'List user enquiries & 5-step tracking',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'OK' } },
      },
      post: {
        tags: ['Enquiries'],
        summary: 'Submit site survey enquiry (JSON or multipart photos)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['lift_model_id', 'customer_name', 'mobile', 'address'],
                properties: {
                  lift_model_id: { type: 'string' },
                  customer_name: { type: 'string' },
                  mobile: { type: 'string' },
                  address: { type: 'string' },
                  floors: { type: 'string' },
                  notes: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { 201: { description: 'Created' } },
      },
    },
    '/api/v1/admin/login': {
      post: {
        tags: ['Admin'],
        summary: 'Admin login',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string' },
                  password: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { 200: { description: 'Authenticated' } },
      },
    },
    '/api/v1/admin/dashboard': {
      get: {
        tags: ['Admin'],
        summary: 'Get live dashboard metrics',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'OK' } },
      },
    },
    '/api/v1/admin/lifts': {
      get: {
        tags: ['Admin'],
        summary: 'List lift models',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'OK' } },
      },
      post: {
        tags: ['Admin'],
        summary: 'Add new lift model',
        security: [{ bearerAuth: [] }],
        responses: { 201: { description: 'Created' } },
      },
    },
    '/api/v1/admin/lifts/{id}': {
      delete: {
        tags: ['Admin'],
        summary: 'Delete lift model',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: { 204: { description: 'Deleted' } },
      },
    },
    '/api/v1/admin/enquiries': {
      get: {
        tags: ['Admin'],
        summary: 'List all customer enquiries',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'OK' } },
      },
    },
    '/api/v1/admin/enquiries/{id}': {
      patch: {
        tags: ['Admin'],
        summary: 'Update installation milestone stage (1..6)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  activeStep: { type: 'integer', minimum: 1, maximum: 6 },
                },
              },
            },
          },
        },
        responses: { 200: { description: 'Updated' } },
      },
    },
    '/api/v1/admin/users': {
      get: {
        tags: ['Admin'],
        summary: 'List registered customers',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'OK' } },
      },
    },
    '/api/v1/admin/renders': {
      get: {
        tags: ['Admin'],
        summary: 'List saved AI renders',
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: 'OK' } },
      },
    },
  },
};
