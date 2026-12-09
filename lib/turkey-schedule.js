const timeZone = "Europe/Istanbul";

const localParts = instant => Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
}).formatToParts(instant).filter(part => part.type !== "literal").map(part => [part.type, part.value]));

function localDateTimeToInstant(date, hour, minute) {
  const [year, month, day] = date.split("-").map(Number);
  const desired = Date.UTC(year, month - 1, day, hour, minute, 0);
  let instant = new Date(desired);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = localParts(instant);
    const observed = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour), Number(parts.minute), Number(parts.second));
    instant = new Date(instant.getTime() + desired - observed);
  }
  return instant;
}

function nextDate(date) {
  const value = new Date(date + "T00:00:00.000Z");
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

function nextFutureSlot(date, hour, minute, notBefore) {
  let candidateDate = date;
  let instant = localDateTimeToInstant(candidateDate, hour, minute);
  while (instant.getTime() <= notBefore.getTime()) {
    candidateDate = nextDate(candidateDate);
    instant = localDateTimeToInstant(candidateDate, hour, minute);
  }
  return instant;
}

export function buildTurkeySchedule(date, now = new Date()) {
  let longAt = localDateTimeToInstant(date, 19, 0);
  if (longAt.getTime() <= now.getTime()) {
    const sameDayLateSlot = localDateTimeToInstant(date, 23, 0);
    longAt = sameDayLateSlot.getTime() > now.getTime()
      ? sameDayLateSlot
      : nextFutureSlot(date, 19, 0, now);
  }
  let previous = now;
  const shorts = [12, 15, 18, 21].map(hour => {
    const instant = nextFutureSlot(date, hour, 0, previous);
    previous = instant;
    return instant.toISOString();
  });
  return {
    timeZone,
    long: longAt.toISOString(),
    shorts
  };
}
