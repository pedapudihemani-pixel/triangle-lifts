# TRIANGLE LIFTS Backend API

REST API backend for the **TRIANGLE LIFTS** Flutter mobile application (no admin panel).

## Stack
- Node.js (v24+ ESM) + Express
- Built-in SQLite (`node:sqlite` `DatabaseSync`) stored in `data/triangle_lifts.db`
- JWT Authentication (`jsonwebtoken` + `bcryptjs`)
- Multipart photo uploads (`multer`) saved in `uploads/`

## Run Locally
```powershell
npm.cmd install
npm.cmd start
```
Server runs on `http://localhost:4000/api/v1`.

## Run Automated API Tests
```powershell
npm.cmd test
```

## API Endpoints (`/api/v1`)
- `GET /health` — health check & AI provider status
- `POST /auth/register` — create homeowner account (`full_name`, `email`, `mobile`, `city`, `password`)
- `POST /auth/login` — sign in with email or mobile + password
- `GET /auth/me` — authenticated user profile
- `PATCH /auth/preferences` — update `siteSurveyAlerts` & `useMetricDimensions`
- `GET /lifts` — list all 7 TRIANGLE LIFTS models (optional `?category=glass|hydraulic|vacuum|underStair`)
- `GET /lifts/:id` — single lift model specifications
- `POST /visualizations/generate` — multipart upload (`house_photos[]`, `lift_model_id`, `room_label`) + AI provider proxy (returns `503 AI_NOT_CONFIGURED` with uploaded photo URLs until `AI_PROVIDER_API_URL` & `AI_PROVIDER_API_KEY` are set in `.env`)
- `GET /visualizations/renders` — list saved renders
- `POST /visualizations/renders` — save render/concept
- `DELETE /visualizations/renders/:id` — delete saved render
- `GET /enquiries` — list user's site survey enquiries & 5-step milestones
- `POST /enquiries` — submit site survey enquiry (JSON or multipart with `house_photos[]`)
- `GET /enquiries/:id` — single enquiry details
