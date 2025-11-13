// Simple smoke test for POST /api/generate-image
// Usage: node test_image_api.js [BASE_URL]
// Example: node test_image_api.js http://localhost:5001

const fetchFn = globalThis.fetch || require('node-fetch');
const BASE = process.argv[2] || 'http://localhost:5001';

async function run() {
  try {
    console.log('POST', `${BASE}/api/generate-image`);
    const res = await fetchFn(`${BASE}/api/generate-image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: 'A friendly robot reading a book under a tree',
        teamName: 'TestTeam'
      })
    });

    console.log('generate-image status', res.status);
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch {}
    console.log('response body:', json || text);

    if (!res.ok) process.exit(2);

    const imageUrl = json && (json.imageUrl || json.url);
    if (imageUrl) {
      console.log('Fetching image:', imageUrl);
      const r2 = await fetchFn(imageUrl);
      console.log('image GET status', r2.status, 'content-type', r2.headers.get('content-type'));
      if (!r2.ok) process.exit(3);
      console.log('Image reachable.');
    } else {
      console.log('No imageUrl returned by API.');
    }

    console.log('OK');
    process.exit(0);
  } catch (err) {
    console.error('ERROR', err);
    process.exit(1);
  }
}

run();