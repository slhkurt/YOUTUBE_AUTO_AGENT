export function assertVideoDuration(actual, target, label) {
  if (!Number.isFinite(actual)) {
    throw new Error(label + " süresi ölçülemedi. YouTube’a yüklenmedi.");
  }

  if (label === "Uzun video") {
    if (actual < 600 || actual > 1200) {
      throw new Error(
        "Uzun video 10-20 dakika aralığının dışında: " +
        actual.toFixed(1) +
        " sn. YouTube’a yüklenmedi."
      );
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
