const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const db = require('./db');
const { classify } = require('./services/categorize');
const { computePriority, haversineMeters } = require('./services/priority');

const app = express();
const PORT = process.env.PORT || 4000;
const ADMIN_CODE = process.env.ADMIN_CODE || 'civicfix-admin'; // demo-only auth, see README

// --- middleware -------------------------------------------------------
app.use(cors());
app.use(express.json());

const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.static(path.join(__dirname, '..', 'public')));

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomUUID()}${path.extname(file.originalname)}`),
  }),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8MB
});

const STATUS_FLOW = ['Submitted', 'Acknowledged', 'In Progress', 'Resolved'];
const DUPLICATE_RADIUS_METERS = 50;

// --- helpers ------------------------------------------------------------
function requireAdmin(req, res, next) {
  const token = req.headers['x-admin-token'];
  if (token !== ADMIN_CODE) return res.status(401).json({ error: 'Not authorized' });
  next();
}

function findNearbyDuplicate(category, lat, lng) {
  return db
    .getReports()
    .filter(r => r.category === category && r.status !== 'Resolved')
    .find(r => haversineMeters(lat, lng, r.lat, r.lng) <= DUPLICATE_RADIUS_METERS);
}

function withComputedPriority(report) {
  const { score, label, breakdown } = computePriority(report);
  return { ...report, priorityScore: score, priority: label, priorityBreakdown: breakdown };
}

// --- routes: auth (demo only) -------------------------------------------
app.post('/api/admin/login', (req, res) => {
  const { code } = req.body;
  if (code === ADMIN_CODE) return res.json({ token: ADMIN_CODE });
  res.status(401).json({ error: 'Incorrect code' });
});

// --- routes: reports ------------------------------------------------------
app.post('/api/reports', upload.single('photo'), async (req, res) => {
  try {
    const { description = '', lat, lng, forceNew, overrideCategory } = req.body;
    if (!req.file) return res.status(400).json({ error: 'Photo is required' });
    if (!lat || !lng) return res.status(400).json({ error: 'Location is required' });

    const latitude = parseFloat(lat);
    const longitude = parseFloat(lng);
    const photoUrl = `/uploads/${req.file.filename}`;

    const classification = overrideCategory
      ? { category: overrideCategory, confidence: 1, method: 'manual' }
      : await classify({ imagePath: req.file.path, description });

    // Duplicate check - unless the citizen explicitly chose to file a new report anyway
    if (forceNew !== 'true') {
      const dup = findNearbyDuplicate(classification.category, latitude, longitude);
      if (dup) {
        return res.status(409).json({
          duplicate: true,
          existingReport: withComputedPriority(dup),
          detectedCategory: classification.category,
          message: 'A similar report already exists nearby. Upvote it instead, or resubmit with forceNew=true to file separately.',
        });
      }
    }

    const report = {
      id: crypto.randomUUID(),
      category: classification.category,
      categoryConfidence: classification.confidence,
      categoryMethod: classification.method,
      description,
      photoUrl,
      lat: latitude,
      lng: longitude,
      status: 'Submitted',
      upvotes: 0,
      createdAt: new Date().toISOString(),
      statusHistory: [{ status: 'Submitted', at: new Date().toISOString() }],
    };

    db.saveReport(report);
    res.status(201).json(withComputedPriority(report));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to submit report' });
  }
});

app.get('/api/reports', (req, res) => {
  const { category, status, priority, from, to, ids } = req.query;
  let reports = db.getReports().map(withComputedPriority);

  if (category) reports = reports.filter(r => r.category === category);
  if (status) reports = reports.filter(r => r.status === status);
  if (priority) reports = reports.filter(r => r.priority === priority);
  if (from) reports = reports.filter(r => new Date(r.createdAt) >= new Date(from));
  if (to) reports = reports.filter(r => new Date(r.createdAt) <= new Date(to));
  if (ids) {
    const idSet = new Set(String(ids).split(',').filter(Boolean));
    reports = reports.filter(r => idSet.has(r.id));
  }

  reports.sort((a, b) => b.priorityScore - a.priorityScore);
  res.json(reports);
});

app.get('/api/reports/:id', (req, res) => {
  const report = db.getReportById(req.params.id);
  if (!report) return res.status(404).json({ error: 'Not found' });
  res.json(withComputedPriority(report));
});

app.post('/api/reports/:id/upvote', (req, res) => {
  const report = db.getReportById(req.params.id);
  if (!report) return res.status(404).json({ error: 'Not found' });
  const updated = db.updateReport(report.id, { upvotes: (report.upvotes || 0) + 1 });
  res.json(withComputedPriority(updated));
});

app.patch('/api/reports/:id/status', requireAdmin, (req, res) => {
  const { status } = req.body;
  if (!STATUS_FLOW.includes(status)) return res.status(400).json({ error: 'Invalid status' });

  const report = db.getReportById(req.params.id);
  if (!report) return res.status(404).json({ error: 'Not found' });

  const statusHistory = [...(report.statusHistory || []), { status, at: new Date().toISOString() }];
  const updated = db.updateReport(report.id, { status, statusHistory });
  res.json(withComputedPriority(updated));
});

// --- routes: analytics ----------------------------------------------------
app.get('/api/analytics', (req, res) => {
  const reports = db.getReports().map(withComputedPriority);

  const byCategory = {};
  const byPriority = { Low: 0, Medium: 0, High: 0, Critical: 0 };
  let resolvedCount = 0;
  let totalResolutionMs = 0;

  for (const r of reports) {
    byCategory[r.category] = (byCategory[r.category] || 0) + 1;
    byPriority[r.priority] = (byPriority[r.priority] || 0) + 1;

    if (r.status === 'Resolved') {
      const submitted = r.statusHistory.find(h => h.status === 'Submitted');
      const resolved = [...r.statusHistory].reverse().find(h => h.status === 'Resolved');
      if (submitted && resolved) {
        totalResolutionMs += new Date(resolved.at) - new Date(submitted.at);
        resolvedCount += 1;
      }
    }
  }

  res.json({
    total: reports.length,
    byCategory,
    byPriority,
    avgResolutionHours: resolvedCount ? Number((totalResolutionMs / resolvedCount / 3600000).toFixed(1)) : null,
    resolvedCount,
  });
});

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`CivicFix server running on http://localhost:${PORT}`);
  console.log(`Admin code (demo auth): ${ADMIN_CODE}`);
});
