import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("CRAFTORIA dashboard describes the configured automatic public release flow", () => {
  const app = fs.readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /visibility:"public"/);
  assert.match(app, /long_video_minutes:4/);
  assert.match(app, /yayın saatleri otomatik planlanır; kullanıcı onayı beklenmez/);
  assert.match(app, /Yeni CRAFTORIA akışında kalite kontrolünden sonra yayın otomatik planlanır/);
  assert.match(app, /<b>Otomatik yayınlama<\/b>/);
  assert.doesNotMatch(app, /Önce kalite kontrolü, sonra senin onayın/);
});
