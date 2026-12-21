// db.js
// Minimal file-backed JSON store. Swap this out for MongoDB Atlas / Postgres
// in production - the read/write shape below is deliberately simple so that
// swap is a small change (see README "Going to production").

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'reports.json');

function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify({ reports: [] }, null, 2));
}

function readAll() {
  ensureStore();
  const raw = fs.readFileSync(DATA_FILE, 'utf-8');
  try {
    return JSON.parse(raw);
  } catch (e) {
    return { reports: [] };
  }
}

function writeAll(data) {
  ensureStore();
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function getReports() {
  return readAll().reports;
}

function saveReport(report) {
  const data = readAll();
  data.reports.push(report);
  writeAll(data);
  return report;
}

function updateReport(id, updates) {
  const data = readAll();
  const idx = data.reports.findIndex(r => r.id === id);
  if (idx === -1) return null;
  data.reports[idx] = { ...data.reports[idx], ...updates };
  writeAll(data);
  return data.reports[idx];
}

function getReportById(id) {
  return readAll().reports.find(r => r.id === id) || null;
}

module.exports = { getReports, saveReport, updateReport, getReportById };
