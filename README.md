# Countries Cache API

RESTful API that fetches country data from restcountries.com and exchange rates, caches results in MySQL, and exposes CRUD and reporting endpoints.

Features
- POST /countries/refresh — fetch countries and exchange rates, cache into MySQL, generate summary image
- GET /countries — list countries with filters and sorting (region, currency, sort=gdp_desc)
- GET /countries/:name — get country by name (case-insensitive)
- DELETE /countries/:name — delete country by name
- GET /status — total countries and last refresh timestamp
- GET /countries/image — serve generated summary image

Setup
1. Install dependencies:

```powershell
cd path\to\project
npm install
```

2. Create a MySQL database and user. Example SQL:

```sql
CREATE DATABASE countries_cache;
-- create user and grant privileges as needed
```

3. Copy `.env.example` to `.env` and set your DB credentials.

4. Start the server:

```powershell
npm start
```

Notes
- The server will create needed tables on first run if they do not exist.
- The refresh endpoint must be called to populate cache.

Environment variables
- PORT
- DB_HOST
- DB_PORT
- DB_USER
- DB_PASSWORD
- DB_NAME
