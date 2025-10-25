const express = require('express');
const bodyParser = require('body-parser');
const dotenv = require('dotenv');
dotenv.config();

const { init } = require('./db');
const controllers = require('./controllers/countries');

const app = express();
app.use(bodyParser.json());

// Routes
app.post('/countries/refresh', controllers.refreshHandler);
app.get('/countries', controllers.listCountriesHandler);
app.get('/countries/image', controllers.imageHandler);
app.get('/countries/:name', controllers.getCountryHandler);
app.delete('/countries/:name', controllers.deleteCountryHandler);
app.get('/status', controllers.statusHandler);

// Health
app.get('/', (req, res) => res.json({ status: 'ok' }));

const PORT = process.env.PORT || 3000;

async function start() {
  await init();
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}

start().catch((err) => {
  console.error('Failed to start', err);
  process.exit(1);
});
