const { expect } = require('chai');
const proxyquire = require('proxyquire');

describe('refreshHandler (integration with mocked DB and external APIs)', function () {
  it('should process countries and return success', async function () {
    this.timeout(40000);
    // Mock fetch responses
    const fakeCountries = [
      {
        name: 'Testland',
        capital: 'Testville',
        region: 'Africa',
        population: 1000000,
        flag: 'https://flag.test/tl.svg',
        currencies: [{ code: 'TST' }]
      }
    ];

    const fakeRates = { rates: { TST: 2.0 } };

    global.fetch = async (url) => {
      if (url.includes('restcountries.com')) {
        return {
          ok: true,
          json: async () => fakeCountries,
        };
      }
      if (url.includes('open.er-api.com')) {
        return {
          ok: true,
          json: async () => fakeRates,
        };
      }
      return { ok: false };
    };

    // Mock DB pool and connection
    const mockConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql, params) => {
        const s = sql.trim().toUpperCase();
        if (s.startsWith('SELECT ID FROM COUNTRIES')) return [ [] ];
        if (s.startsWith('INSERT INTO COUNTRIES')) return [ { insertId: 1 } ];
        if (s.includes('SELECT COUNT(*)')) return [ [{ cnt: 1 }] ];
        if (s.includes('SELECT NAME, ESTIMATED_GDP')) return [ [{ name: 'Testland', estimated_gdp: 500000 }] ];
        if (s.startsWith('REPLACE INTO METADATA')) return [{}];
        return [ [] ];
      }
    };

    const stubPool = { getConnection: async () => mockConn };

    // Load controller with stubbed db
    const controllers = proxyquire('../src/controllers/countries', {
      '../db': { pool: stubPool }
    });

    // Mock req/res
    const req = {};
    let jsonBody = null;
    const res = {
      json: (obj) => { jsonBody = obj; }
    };

    // Run
    await controllers.refreshHandler(req, res);

    expect(jsonBody).to.be.an('object');
    expect(jsonBody).to.have.property('message', 'Refresh successful');
    expect(jsonBody).to.have.property('total_countries');
    expect(jsonBody.total_countries).to.equal(1);
  });
});
