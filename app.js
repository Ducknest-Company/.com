/* =====================================================================
   Ducknest shared data layer  -  SUPABASE version
   (replaces the JSONBin app.js; dashboard.html, product.html and admin.html
    keep working unchanged because the function names are the same)

   Data shape is unchanged:
     { customers, payments, withdrawals, referrals, giftCodes, deleted, accounts, settings }
   Customer logins are unchanged: accounts[].pass is the same SHA-256 hash as before.
   ===================================================================== */
window.Ducknest_CONFIG = Object.assign({
  provider: 'supabase',                    // 'supabase' | 'local' (testing only)
  supabaseUrl: 'https://ztnquufdrsdtqsarqvfg.supabase.co',   // Supabase > Project Settings > API > Project URL
  supabaseKey: 'sb_publishable_9EJKtwYZ1Y_e044QCucWNw_eVR61W5l',           // the anon / publishable key ONLY (never the service_role key)

  siteUrl: 'https://ducknest-company.github.io/.com/',
  pollAdmin: 60,
  pollCustomer: 30,
  idleCustomerSeconds: 180,
  idleAdminSeconds: 48,
  heartbeatSeconds: 0
}, window.Ducknest_CONFIG || {});

(function () {
  var C = window.Ducknest_CONFIG;
  var LIST_KEYS = ['customers', 'payments', 'withdrawals', 'referrals', 'giftCodes', 'deleted', 'accounts'];

  function toArr(x) { return Array.isArray(x) ? x : (x && typeof x === 'object' ? Object.keys(x).map(function (k) { return x[k]; }) : []); }
  function normalise(d) {
    d = (d && typeof d === 'object') ? d : {};
    LIST_KEYS.forEach(function (k) { d[k] = toArr(d[k]); });
    d.settings = (d.settings && typeof d.settings === 'object') ? d.settings : {};
    return d;
  }

  /* ---------- Supabase REST helpers ---------- */
  function sbHeaders(extra) {
    var h = { 'apikey': C.supabaseKey };
    if (/^eyJ/.test(C.supabaseKey)) h['Authorization'] = 'Bearer ' + C.supabaseKey;   /* legacy JWT keys only */
    for (var k in (extra || {})) h[k] = extra[k];
    return h;
  }
  function sbBase() { return String(C.supabaseUrl || '').replace(/\/+$/, '') + '/rest/v1'; }
  function checkConfig() {
    if (!C.supabaseUrl || /YOUR-PROJECT/.test(C.supabaseUrl) || !C.supabaseKey || /YOUR-ANON/.test(C.supabaseKey))
      throw new Error('supabaseUrl / supabaseKey are not set in app.js');
  }

  /* read the one data row: returns { data, version } */
  async function rawFetchTag() {
    if (C.provider === 'supabase') {
      checkConfig();
      var r = await fetch(sbBase() + '/app_data?id=eq.1&select=data,version', { headers: sbHeaders(), cache: 'no-store' });
      if (!r.ok) throw new Error('Supabase ' + r.status);
      var rows = await r.json();
      if (!rows.length) throw new Error('Supabase: data row missing (run the SQL setup + migration)');
      return { data: rows[0].data, etag: rows[0].version };
    }
    try { return { data: JSON.parse(localStorage.getItem('Ducknest_data') || '{}'), etag: null }; } catch (e) { return { data: {}, etag: null }; }
  }
  async function rawFetch() { return (await rawFetchTag()).data; }

  /* write, but ONLY if nobody else wrote since we read (compare version) */
  async function rawSave(d, version) {
    if (C.provider === 'supabase') {
      checkConfig();
      if (version === null || version === undefined) {          /* _saveBin without a read first: read the version now */
        version = (await rawFetchTag()).etag;
      }
      var r = await fetch(sbBase() + '/app_data?id=eq.1&version=eq.' + encodeURIComponent(version), {
        method: 'PATCH',
        headers: sbHeaders({ 'Content-Type': 'application/json', 'Prefer': 'return=representation' }),
        body: JSON.stringify({ data: d, version: Number(version) + 1, updated_at: new Date().toISOString() })
      });
      if (!r.ok) throw new Error('Supabase ' + r.status);
      var rows = await r.json();
      if (!rows.length) { var ce = new Error('conflict'); ce.conflict = true; throw ce; }   /* someone else wrote first */
      return true;
    }
    localStorage.setItem('Ducknest_data', JSON.stringify(d));
    return true;
  }

  window._fetchBin = async function () { return normalise(await rawFetch()); };

  /* Receipt photos live in their own table. Main data keeps only the id in `receiptBin` (same field name as before). */
  window._storeReceipt = async function (dataUrl) {
    if (C.provider !== 'supabase') return { receipt: dataUrl };
    checkConfig();
    var id = 'rc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    var r = await fetch(sbBase() + '/receipts', {
      method: 'POST',
      headers: sbHeaders({ 'Content-Type': 'application/json', 'Prefer': 'return=minimal' }),
      body: JSON.stringify({ id: id, img: dataUrl })
    });
    if (!r.ok) throw new Error('Supabase receipt ' + r.status);
    return { receiptBin: id };
  };
  window._getReceipt = async function (id) {
    checkConfig();
    var r = await fetch(sbBase() + '/receipts?id=eq.' + encodeURIComponent(id) + '&select=img', { headers: sbHeaders(), cache: 'no-store' });
    if (!r.ok) throw new Error('Supabase receipt ' + r.status);
    var rows = await r.json();
    return rows.length ? (rows[0].img || '') : '';
  };

  window._saveBin = async function (d) { return rawSave(d); };

  /* safest way to change data: read latest, change, write back; retries if someone else wrote in between */
  var _chain = Promise.resolve();
  window._updateBin = function (fn) {
    var run = function () { return _updateBinNow(fn); };
    var p = _chain.then(run, run);
    _chain = p.catch(function () {});
    return p;
  };
  var _updateBinNow = async function (fn) {
    for (var i = 0; i < 8; i++) {
      var snap = await rawFetchTag();
      var d = normalise(snap.data);
      var out = fn(d);
      if (out && typeof out === 'object') d = out;
      try { await rawSave(d, snap.etag); return d; }
      catch (e) { if (e && e.conflict) continue; throw e; }
    }
    throw new Error('Server busy, please try again');
  };

  window.Ducknest_toArr = toArr;
})();
