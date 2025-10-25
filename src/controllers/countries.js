// Use global fetch (Node 18+). Ensure your Node version >= 18
const { pool } = require('../db');
const Jimp = require('jimp');
const fs = require('fs');
const path = require('path');

const COUNTRIES_API = 'https://restcountries.com/v2/all?fields=name,capital,region,population,flag,currencies';
const RATES_API = 'https://open.er-api.com/v6/latest/USD';

function randInt(a, b) {
  return Math.floor(Math.random() * (b - a + 1)) + a;
}

async function fetchExternalData() {
  // Fetch countries and rates in parallel
  const [countriesRes, ratesRes] = await Promise.all([
    fetch(COUNTRIES_API),
    fetch(RATES_API),
  ]);

  if (!countriesRes.ok) {
    throw { code: 503, api: 'Countries API' };
  }
  if (!ratesRes.ok) {
    throw { code: 503, api: 'Exchange Rates API' };
  }

  const countries = await countriesRes.json();
  const ratesBody = await ratesRes.json();
  if (!ratesBody || !ratesBody.rates) {
    throw { code: 503, api: 'Exchange Rates API' };
  }

  return { countries, rates: ratesBody.rates };
}

async function upsertCountries(data) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    for (const c of data) {
      // upsert by name case-insensitive
      const [rows] = await conn.query('SELECT id FROM countries WHERE LOWER(name) = LOWER(?) LIMIT 1', [c.name]);
      if (rows.length) {
        await conn.query(`UPDATE countries SET capital=?, region=?, population=?, currency_code=?, exchange_rate=?, estimated_gdp=?, flag_url=?, last_refreshed_at=? WHERE id=?`, [
          c.capital,
          c.region,
          c.population,
          c.currency_code,
          c.exchange_rate,
          c.estimated_gdp,
          c.flag_url,
          c.last_refreshed_at,
          rows[0].id,
        ]);
      } else {
        await conn.query(`INSERT INTO countries (name, capital, region, population, currency_code, exchange_rate, estimated_gdp, flag_url, last_refreshed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
          c.name,
          c.capital,
          c.region,
          c.population,
          c.currency_code,
          c.exchange_rate,
          c.estimated_gdp,
          c.flag_url,
          c.last_refreshed_at,
        ]);
      }
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function updateMetadata(key, value) {
  const conn = await pool.getConnection();
  try {
    await conn.query(`REPLACE INTO metadata (meta_key, meta_value) VALUES (?, ?)`, [key, value]);
  } finally {
    conn.release();
  }
}

async function getMetadata(key) {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`SELECT meta_value FROM metadata WHERE meta_key = ? LIMIT 1`, [key]);
    if (rows.length) return rows[0].meta_value;
    return null;
  } finally {
    conn.release();
  }
}

async function generateSummaryImage(total, top5, timestamp) {
  const width = 1000;
  const height = 600;
  const image = new Jimp(width, height, 0xffffffff);

  const font = await Jimp.loadFont(Jimp.FONT_SANS_32_BLACK);
  image.print(font, 20, 20, `Total countries: ${total}`);
  image.print(font, 20, 60, `Last refresh: ${timestamp}`);

  image.print(font, 20, 120, `Top 5 by estimated GDP:`);
  let y = 160;
  for (let i = 0; i < top5.length; i++) {
    const item = top5[i];
    const line = `${i + 1}. ${item.name} — ${item.estimated_gdp ? Number(item.estimated_gdp).toLocaleString() : 'N/A'}`;
    image.print(font, 40, y, line);
    y += 40;
  }

  const cacheDir = path.join(process.cwd(), 'cache');
  if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir);
  const outPath = path.join(cacheDir, 'summary.png');
  await image.writeAsync(outPath);
  return outPath;
}

// Controller handlers
async function refreshHandler(req, res) {
  try {
    const { countries, rates } = await fetchExternalData();

    const processed = [];
    const lastRef = new Date().toISOString().slice(0, 19).replace('T', ' ');

    for (const c of countries) {
      const name = c.name || null;
      const capital = c.capital || null;
      const region = c.region || null;
      const population = c.population != null ? Number(c.population) : null;
      const flag_url = c.flag || null;

      let currency_code = null;
      let exchange_rate = null;
      let estimated_gdp = null;

      if (Array.isArray(c.currencies) && c.currencies.length > 0 && c.currencies[0] && c.currencies[0].code) {
        currency_code = c.currencies[0].code;
        if (rates && typeof rates[currency_code] !== 'undefined') {
          exchange_rate = Number(rates[currency_code]);
          const multiplier = randInt(1000, 2000);
          // guard divide by zero
          if (exchange_rate && population != null) {
            estimated_gdp = (population * multiplier) / exchange_rate;
          } else {
            estimated_gdp = null;
          }
        } else {
          exchange_rate = null;
          estimated_gdp = null;
        }
      } else {
        // currencies empty
        currency_code = null;
        exchange_rate = null;
        estimated_gdp = 0;
      }

      processed.push({
        name,
        capital,
        region,
        population,
        currency_code,
        exchange_rate,
        estimated_gdp,
        flag_url,
        last_refreshed_at: lastRef,
      });
    }

    // persist
    await upsertCountries(processed);
    // update metadata
    await updateMetadata('last_refreshed_at', new Date().toISOString());

    // Get totals and top5
    const conn = await pool.getConnection();
    let total = 0;
    let top5 = [];
    try {
      const [countRows] = await conn.query('SELECT COUNT(*) AS cnt FROM countries');
      total = countRows[0].cnt;
      const [topRows] = await conn.query('SELECT name, estimated_gdp FROM countries WHERE estimated_gdp IS NOT NULL ORDER BY estimated_gdp DESC LIMIT 5');
      top5 = topRows;
    } finally {
      conn.release();
    }

    // generate image
    await generateSummaryImage(total, top5, new Date().toISOString());

    res.json({ message: 'Refresh successful', total_countries: total, last_refreshed_at: new Date().toISOString() });
  } catch (err) {
    if (err && err.code === 503 && err.api) {
      return res.status(503).json({ error: 'External data source unavailable', details: `Could not fetch data from ${err.api}` });
    }
    console.error('Refresh error', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

async function listCountriesHandler(req, res) {
  const { region, currency, sort } = req.query;
  const params = [];
  let sql = 'SELECT id, name, capital, region, population, currency_code, exchange_rate, estimated_gdp, flag_url, last_refreshed_at FROM countries WHERE 1=1';
  if (region) {
    sql += ' AND region = ?';
    params.push(region);
  }
  if (currency) {
    sql += ' AND currency_code = ?';
    params.push(currency);
  }
  if (sort === 'gdp_desc') sql += ' ORDER BY estimated_gdp DESC';
  else if (sort === 'gdp_asc') sql += ' ORDER BY estimated_gdp ASC';

  try {
    const conn = await pool.getConnection();
    try {
      const [rows] = await conn.query(sql, params);
      res.json(rows);
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

async function getCountryHandler(req, res) {
  const name = req.params.name;
  if (!name) return res.status(400).json({ error: 'Validation failed', details: { name: 'is required' } });
  try {
    const conn = await pool.getConnection();
    try {
      const [rows] = await conn.query('SELECT id, name, capital, region, population, currency_code, exchange_rate, estimated_gdp, flag_url, last_refreshed_at FROM countries WHERE LOWER(name)=LOWER(?) LIMIT 1', [name]);
      if (!rows.length) return res.status(404).json({ error: 'Country not found' });
      res.json(rows[0]);
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

async function deleteCountryHandler(req, res) {
  const name = req.params.name;
  if (!name) return res.status(400).json({ error: 'Validation failed', details: { name: 'is required' } });
  try {
    const conn = await pool.getConnection();
    try {
      const [rows] = await conn.query('DELETE FROM countries WHERE LOWER(name)=LOWER(?)', [name]);
      if (rows.affectedRows === 0) return res.status(404).json({ error: 'Country not found' });
      res.json({ message: 'Deleted' });
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

async function statusHandler(req, res) {
  try {
    const conn = await pool.getConnection();
    try {
      const [countRows] = await conn.query('SELECT COUNT(*) AS cnt FROM countries');
      const last = await getMetadata('last_refreshed_at');
      res.json({ total_countries: countRows[0].cnt, last_refreshed_at: last });
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

function imageHandler(req, res) {
  const imgPath = path.join(process.cwd(), 'cache', 'summary.png');
  if (!fs.existsSync(imgPath)) {
    return res.status(404).json({ error: 'Summary image not found' });
  }
  res.sendFile(imgPath);
}

module.exports = {
  refreshHandler,
  listCountriesHandler,
  getCountryHandler,
  deleteCountryHandler,
  statusHandler,
  imageHandler,
};
