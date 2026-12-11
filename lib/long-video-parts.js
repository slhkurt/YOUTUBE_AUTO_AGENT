export function splitScenesIntoParts(scenes, { splitThresholdWords = 1800, maximumWords = 3600, minimumScenesPerPart = 5 } = {}) {
  const valid = (Array.isArray(scenes) ? scenes : []).filter(scene => String(scene?.narration || "").trim());
  const countWords = scene => String(scene?.narration || "").trim().split(/\s+/).filter(Boolean).length;
  const total = valid.reduce((sum, scene) => sum + countWords(scene), 0);
  if (!valid.length) throw new Error("Uzun video için anlatım sahnesi bulunamadı.");
  if (total <= splitThresholdWords) return [valid];
  if (total > maximumWords) throw new Error("Uzun içerik iki parçaya bölündüğünde bile 12 dakikayı aşabilir; güvenli yükleme yapılmadı.");
  let left = 0;
  let splitAt = 1;
  let bestDifference = Infinity;
  for (let index = 1; index < valid.length; index += 1) {
    left += countWords(valid[index - 1]);
    const difference = Math.abs(total / 2 - left);
    if (difference < bestDifference) {
      bestDifference = difference;
      splitAt = index;
    }
  }
  const parts = [valid.slice(0, splitAt), valid.slice(splitAt)];
  if (parts.some(part => part.length < minimumScenesPerPart)) {
    throw new Error("İki bölümlü video için sahne dağılımı yetersiz; yükleme yapılmadı.");
  }
  return parts;
}
