// services/priority.js
//
// Computes a priority score for a report from four transparent, tunable
// factors. Nothing here is a black box - every weight below is a named
// constant you can adjust for your city's own policy.

// 1. Base severity per category (tune to your municipality's priorities)
const CATEGORY_SEVERITY = {
  'Water Leak': 4,
  'Pothole': 3,
  'Streetlight Failure': 2,
  'Garbage': 1,
  'Other': 1,
};

// 2. Points added per duplicate/upvote report of the same issue, capped
const UPVOTE_WEIGHT = 0.5;
const UPVOTE_CAP = 4; // stops one viral issue from swamping the score forever

// 3. Flat bonus if the report falls inside a "sensitive zone"
//    (schools, hospitals, main roads). Add real coordinates for your city.
const SENSITIVE_ZONES = [
  // { name: 'Example School', lat: 19.0760, lng: 72.8777, radiusMeters: 150 },
];
const SENSITIVE_ZONE_BONUS = 2;

// 4. Escalation for how long the report has sat unresolved
const AGE_WEIGHT_PER_DAY = 0.1;
const AGE_CAP = 2;

// Score -> label thresholds
const THRESHOLDS = [
  { max: 2.5, label: 'Low' },
  { max: 4.5, label: 'Medium' },
  { max: 6.5, label: 'High' },
  { max: Infinity, label: 'Critical' },
];

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isInSensitiveZone(lat, lng) {
  return SENSITIVE_ZONES.some(zone => haversineMeters(lat, lng, zone.lat, zone.lng) <= zone.radiusMeters);
}

function scoreToLabel(score) {
  return THRESHOLDS.find(t => score <= t.max).label;
}

/**
 * @param {object} report - { category, lat, lng, upvotes, createdAt }
 * @returns {{ score: number, label: string, breakdown: object }}
 */
function computePriority(report) {
  const baseSeverity = CATEGORY_SEVERITY[report.category] ?? CATEGORY_SEVERITY['Other'];

  const upvotePoints = Math.min((report.upvotes || 0) * UPVOTE_WEIGHT, UPVOTE_CAP);

  const zoneBonus = isInSensitiveZone(report.lat, report.lng) ? SENSITIVE_ZONE_BONUS : 0;

  const ageDays = (Date.now() - new Date(report.createdAt).getTime()) / (1000 * 60 * 60 * 24);
  const agePoints = Math.min(ageDays * AGE_WEIGHT_PER_DAY, AGE_CAP);

  const score = Number((baseSeverity + upvotePoints + zoneBonus + agePoints).toFixed(2));

  return {
    score,
    label: scoreToLabel(score),
    breakdown: {
      baseSeverity,
      upvotePoints: Number(upvotePoints.toFixed(2)),
      zoneBonus,
      agePoints: Number(agePoints.toFixed(2)),
    },
  };
}

module.exports = { computePriority, haversineMeters, CATEGORY_SEVERITY };
