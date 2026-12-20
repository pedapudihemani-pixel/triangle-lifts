import { Router } from 'express';
import { getDb } from '../db/database.js';

const router = Router();

function serializeLift(row, baseUrl) {
  return {
    id: row.id,
    modelNumber: row.model_number,
    name: row.name,
    shortName: row.short_name,
    categoryTag: row.category_tag,
    categories: JSON.parse(row.categories_json),
    heroBadge: row.hero_badge,
    shortDescription: row.short_description,
    detailedDescription: row.detailed_description,
    imageUrl: row.image_path.startsWith('http')
      ? row.image_path
      : `${baseUrl}${row.image_path}`,
    widthMm: row.width_mm,
    depthMm: row.depth_mm,
    isCylindrical: Boolean(row.is_cylindrical),
    loadCapacityKg: row.load_capacity_kg,
    passengerCapacity: row.passenger_capacity,
    pitRequirementMm: row.pit_requirement_mm,
    pitLabel: row.pit_label,
    maxFloors: row.max_floors,
    maxTravelMeters: row.max_travel_meters,
    finishSummary: row.finish_summary,
    baseUnitPriceInr: row.base_unit_price_inr,
    shaftEstimateInr: row.shaft_estimate_inr,
    installationEstimateInr: row.installation_estimate_inr,
  };
}

router.get('/', async (req, res) => {
  try {
    const db = getDb();
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const category = String(req.query.category || 'all').trim();

    const rows = await db.all(
      'SELECT * FROM lift_models ORDER BY model_number ASC',
    );

    const items = rows
      .map((row) => serializeLift(row, baseUrl))
      .filter(
        (item) => category === 'all' || item.categories.includes(category),
      );

    return res.json({ count: items.length, lifts: items });
  } catch (err) {
    return res.status(500).json({ error: `Failed to fetch lifts: ${err.message}` });
  }
});

router.get('/:id', async (req, res) => {
  const db = getDb();
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const row = await db.get('SELECT * FROM lift_models WHERE id = ?', [
    req.params.id,
  ]);
  if (!row) {
    return res.status(404).json({ error: 'Lift model not found.' });
  }
  return res.json({ lift: serializeLift(row, baseUrl) });
});

export default router;
