export function buildAtempoFilter(speedFactor) {
  if (!Number.isFinite(speedFactor) || speedFactor <= 0) {
    throw new Error("Süre kalibrasyonu için hız katsayısı geçersiz");
  }
  const filters = [];
  let remaining = speedFactor;
  while (remaining > 2) { filters.push("atempo=2.0"); remaining /= 2; }
  while (remaining < 0.5) { filters.push("atempo=0.5"); remaining /= 0.5; }
  if (Math.abs(remaining - 1) > 0.0001) filters.push("atempo=" + remaining.toFixed(5));
  return filters.join(",");
}

export function assertVideoDuration(actual, target, label) {
  if (!Number.isFinite(actual)) {
    throw new Error(label + " süresi ölçülemedi. YouTube’a yüklenmedi.");
  }

  if (label === "Uzun video" || label.startsWith("Uzun video Bölüm ")) {
    if (actual < 300 || actual > 540) {
      throw new Error("Uzun video 5-9 dakika aralığının dışında: " + actual.toFixed(1) + " sn. YouTube’a yüklenmedi.");
    }
    return;
  }
  if (label.startsWith("Shorts")) {
    if (actual < 45 || actual > 180) {
      throw new Error(label + " süresi 45-180 saniye aralığının dışında: " + actual.toFixed(1) + " sn. YouTube’a yüklenmedi.");
    }
    return;
  }
  if (actual < target * 0.8 || actual > target * 1.25) {
    throw new Error(
      label +
      " süresi hedef dışı: " +
      actual.toFixed(1) +
      " sn / hedef " +
      target +
      " sn. YouTube’a yüklenmedi."
    );
  }
}
