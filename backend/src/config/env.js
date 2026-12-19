import dotenv from 'dotenv';

dotenv.config();

export const env = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '0.0.0.0',
  jwtSecret:
    process.env.JWT_SECRET || 'triangle-lifts-dev-jwt-secret-key-2026',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '30d',
  adminEmail: (process.env.ADMIN_EMAIL || 'admin@trianglelifts.com')
    .trim()
    .toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@1234',
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiImageModel: (
    process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image'
  ).trim(),
  geminiFreeMode:
    String(process.env.GEMINI_FREE_MODE || 'true').toLowerCase() === 'true',
  aiProviderApiUrl: (process.env.AI_PROVIDER_API_URL || '').trim(),
  aiProviderApiKey: (process.env.AI_PROVIDER_API_KEY || '').trim(),
  get isGeminiConfigured() {
    return this.geminiApiKey.length > 0;
  },
  get isCustomAiConfigured() {
    return (
      this.aiProviderApiUrl.length > 0 && this.aiProviderApiKey.length > 0
    );
  },
  get isAiProviderConfigured() {
    return this.isGeminiConfigured || this.isCustomAiConfigured;
  },
};
