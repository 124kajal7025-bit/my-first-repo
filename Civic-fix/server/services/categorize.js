// services/categorize.js
//
// Classifies a report into one of: Pothole, Garbage, Water Leak,
// Streetlight Failure, Other.
//
// Two strategies are wired up:
//   1. classifyByKeywords()  - always available, zero dependencies, runs
//      instantly. This is the default/fallback path.
//   2. classifyByImage()     - optional, calls a vision-capable LLM to look
//      at the uploaded photo. Only runs if ANTHROPIC_API_KEY is set in the
//      environment. If it's not set, or the call fails, we silently fall
//      back to the keyword classifier so the app always works offline.
//
// classify() is what routes.js calls - it tries the image model first
// (when configured), then falls back to keywords, and always returns
// { category, confidence, method }.

const CATEGORIES = ['Pothole', 'Garbage', 'Water Leak', 'Streetlight Failure', 'Other'];

const KEYWORDS = {
  'Pothole': ['pothole', 'road damage', 'crack', 'sinkhole', 'broken road', 'hole in road', 'asphalt'],
  'Garbage': ['garbage', 'trash', 'litter', 'waste', 'dump', 'overflowing bin', 'rubbish'],
  'Water Leak': ['water leak', 'leak', 'pipe burst', 'flooding', 'sewage', 'drain', 'water logging', 'pipeline'],
  'Streetlight Failure': ['streetlight', 'street light', 'lamp post', 'light not working', 'dark street', 'bulb fused', 'no light'],
};

function classifyByKeywords(description = '') {
  const text = description.toLowerCase();
  let best = { category: 'Other', hits: 0 };

  for (const category of Object.keys(KEYWORDS)) {
    const hits = KEYWORDS[category].filter(kw => text.includes(kw)).length;
    if (hits > best.hits) best = { category, hits };
  }

  if (best.hits === 0) {
    return { category: 'Other', confidence: 0.3, method: 'keyword' };
  }
  // More matched phrases -> higher confidence, capped so we never claim certainty
  // from text alone.
  const confidence = Math.min(0.55 + best.hits * 0.15, 0.85);
  return { category: best.category, confidence, method: 'keyword' };
}

// Optional vision path. Wire your ANTHROPIC_API_KEY into the environment to
// enable this - it will read the uploaded photo and ask the model to
// classify it, which is far more reliable than text alone since citizens
// often leave the description blank.
async function classifyByImage(imagePath, description) {
  if (!process.env.ANTHROPIC_API_KEY) return null;

  try {
    const fs = require('fs');
    const imageBuffer = fs.readFileSync(imagePath);
    const base64Image = imageBuffer.toString('base64');
    const mediaType = imagePath.endsWith('.png') ? 'image/png' : 'image/jpeg';

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 200,
        system: `You classify civic issue reports from a photo and optional description. Respond with ONLY strict JSON, no prose, no markdown fences: {"category": one of ["Pothole","Garbage","Water Leak","Streetlight Failure","Other"], "confidence": number between 0 and 1}`,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64Image } },
              { type: 'text', text: `Description provided by citizen: "${description || '(none)'}"` },
            ],
          },
        ],
      }),
    });

    const data = await response.json();
    const textBlock = (data.content || []).find(b => b.type === 'text');
    if (!textBlock) return null;

    const parsed = JSON.parse(textBlock.text.trim());
    if (!CATEGORIES.includes(parsed.category)) return null;

    return { category: parsed.category, confidence: parsed.confidence, method: 'vision' };
  } catch (err) {
    console.warn('[categorize] vision classification failed, falling back to keywords:', err.message);
    return null;
  }
}

async function classify({ imagePath, description }) {
  const viaImage = await classifyByImage(imagePath, description);
  if (viaImage && viaImage.confidence >= 0.6) return viaImage;

  const viaKeywords = classifyByKeywords(description);
  // If the image model had an opinion but wasn't confident, prefer whichever is higher.
  if (viaImage && viaImage.confidence > viaKeywords.confidence) return viaImage;
  return viaKeywords;
}

module.exports = { classify, classifyByKeywords, CATEGORIES };
