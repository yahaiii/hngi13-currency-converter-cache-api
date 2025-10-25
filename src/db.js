const mysql = require('mysql2/promise');
const dotenv = require('dotenv');
dotenv.config();

// Support DATABASE_URL (mysql://user:pass@host:port/db) for platforms like Railway
function buildConfigFromEnv() {
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl) {
    try {
      const url = new URL(databaseUrl);
      const user = decodeURIComponent(url.username || '');
      const password = decodeURIComponent(url.password || '');
      const host = url.hostname;
      const port = url.port ? Number(url.port) : 3306;
      const db = url.pathname ? url.pathname.replace(/^\//, '') : '';
      return {
        host,
        port,
        user,
        password,
        database: db,
        waitForConnections: true,
        connectionLimit: 10,
      };
    } catch (err) {
      console.warn('Failed to parse DATABASE_URL, falling back to individual DB_* vars');
    }
  }

  return {
    host: process.env.DB_HOST || '127.0.0.1',
    port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'countries_cache',
    waitForConnections: true,
    connectionLimit: 10,
  };
}

const pool = mysql.createPool(buildConfigFromEnv());

async function init() {
  // Create countries table and metadata table if not exists
  const createCountries = `
    CREATE TABLE IF NOT EXISTS countries (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      capital VARCHAR(255),
      region VARCHAR(255),
      population BIGINT NOT NULL,
      currency_code VARCHAR(20),
      exchange_rate DOUBLE,
      estimated_gdp DOUBLE,
      flag_url VARCHAR(512),
      last_refreshed_at DATETIME,
      UNIQUE KEY unique_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  const createMeta = `
    CREATE TABLE IF NOT EXISTS metadata (
      meta_key VARCHAR(100) PRIMARY KEY,
      meta_value TEXT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `;

  const conn = await pool.getConnection();
  try {
    await conn.query(createCountries);
    await conn.query(createMeta);
  } finally {
    conn.release();
  }
}

module.exports = { pool, init };
