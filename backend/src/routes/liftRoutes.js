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
    imageUrl: `${baseUrl}${row.image_path}`,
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

router.get('/', (req, res) => {
  const db = getDb();
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const category = String(req.query.category || 'all').trim();

  const rows = db
    .prepare('SELECT * FROM lift_models ORDER BY model_number ASC')
    .all();

  const items = rows
    .map((row) => serializeLift(row, baseUrl))
    .filter(
      (item) => category === 'all' || item.categories.includes(category),
    );

  return res.json({ count: items.length, lifts: items });
});

router.get('/:id', (req, res) => {
  const db = getDb();
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const row = db
    .prepare('SELECT * FROM lift_models WHERE id = ?')
    .get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: 'Lift model not found.' });
  }

  return res.json({ lift: serializeLift(row, baseUrl) });
});

export default router;
