# Railway deployment guide

This file describes the easiest workflow to deploy the Countries Cache API to Railway.

1. Push your repository to GitHub (if not already done).

2. Create a new Railway project and connect your GitHub repo.

3. Add a MySQL plugin in Railway (Railway will provision a managed MySQL instance).

4. Obtain connection information from Railway. Railway will provide either a `DATABASE_URL` (recommended) or the individual connection values.

5. In Railway project -> Settings -> Variables, add:
   - `DATABASE_URL` with the exact value Railway provides
   OR add all of:
   - `DB_HOST`
   - `DB_PORT`
   - `DB_USER`
   - `DB_PASSWORD`
   - `DB_NAME`

6. Ensure Railway's deploy uses Node 18+ (the project package.json specifies engines: node >=18).

7. Deploy. The app's startup runs `init()` which creates tables if they do not exist.

8. Verify:
   - Use the Railway-provided domain and call `POST /countries/refresh` to populate the DB.
   - Check `GET /status` for `total_countries` and `last_refreshed_at`.

Notes
- If Railway provides `DATABASE_URL`, the app will parse and use it automatically (no extra config needed).
- For local full-stack testing use the included `docker-compose.yml` and run `docker compose up --build`.
