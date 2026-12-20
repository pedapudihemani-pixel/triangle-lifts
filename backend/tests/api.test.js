import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';

test('TRIANGLE LIFTS Backend end-to-end mobile API flow', async () => {
  const app = await createApp({ dbPath: ':memory:' });
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  try {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');

    // 2. Lift catalogue returns all 7 models
    const liftsRes = await fetch(`${baseUrl}/lifts`);
    assert.equal(liftsRes.status, 200);
    const liftsBody = await liftsRes.json();
    assert.equal(liftsBody.count, 7);
    assert.equal(liftsBody.lifts[0].id, 'model_01');

    // 3. Register new homeowner
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Priya Sharma',
        email: 'priya@example.com',
        mobile: '+91 98450 12345',
        city: 'Bengaluru',
        password: 'password123',
      }),
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.ok(regBody.token);
    assert.equal(regBody.user.fullName, 'Priya Sharma');

    // 4. Login with registered credentials
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'priya@example.com',
        password: 'password123',
      }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = await loginRes.json();
    assert.ok(token);

    // 5. Update preferences
    const prefRes = await fetch(`${baseUrl}/auth/preferences`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        siteSurveyAlerts: false,
        useMetricDimensions: false,
      }),
    });
    assert.equal(prefRes.status, 200);
    const prefBody = await prefRes.json();
    assert.equal(prefBody.user.preferences.useMetricDimensions, false);

    // 6. Save & list renders
    const saveRenderRes = await fetch(`${baseUrl}/visualizations/renders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        liftModelId: 'model_02',
        liftModelCode: 'MODEL 02',
        liftModelName: 'Hydraulic Lift for Home',
        roomLabel: 'Foyer',
        previewImagePath: 'assets/images/model_02.jpg',
        isAiGenerated: false,
      }),
    });
    assert.equal(saveRenderRes.status, 201);

    const listRendersRes = await fetch(`${baseUrl}/visualizations/renders`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(listRendersRes.status, 200);
    const listRendersBody = await listRendersRes.json();
    assert.equal(listRendersBody.renders.length, 1);

    // 7. Submit enquiry & fetch enquiries
    const enqRes = await fetch(`${baseUrl}/enquiries`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        lift_model_id: 'model_02',
        customer_name: 'Priya Sharma',
        mobile: '+91 98450 12345',
        address: 'Indiranagar, Bengaluru',
        floors: 'G+2 Residence',
      }),
    });
    assert.equal(enqRes.status, 201);
    const enqBody = await enqRes.json();
    assert.equal(enqBody.enquiry.milestones.length, 5);
    assert.equal(enqBody.enquiry.quotationItems.length, 3);

    const listEnqRes = await fetch(`${baseUrl}/enquiries`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(listEnqRes.status, 200);
    const listEnqBody = await listEnqRes.json();
    assert.equal(listEnqBody.enquiries.length, 1);

    // 8. Admin Panel API flow (login, dashboard, enquiry stage update, lift CRUD)
    const adminLoginRes = await fetch(`${baseUrl}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@trianglelifts.com',
        password: 'Admin@1234',
      }),
    });
    assert.equal(adminLoginRes.status, 200);
    const { token: adminToken } = await adminLoginRes.json();
    assert.ok(adminToken);

    const dashRes = await fetch(`${baseUrl}/admin/dashboard`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(dashRes.status, 200);
    const dashBody = await dashRes.json();
    assert.ok(dashBody.metrics.totalCustomers >= 2);
    assert.equal(dashBody.metrics.totalEnquiries, 1);

    const stageRes = await fetch(
      `${baseUrl}/admin/enquiries/${enqBody.enquiry.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ activeStep: 4 }),
      },
    );
    assert.equal(stageRes.status, 200);
    const stageBody = await stageRes.json();
    assert.equal(stageBody.enquiry.statusLabel, 'In Fabrication');
  } finally {
    server.close();
  }
});
