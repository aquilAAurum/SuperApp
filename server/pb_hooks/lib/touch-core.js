// Today's "Log touch" (ADR-012 #3, Refresh R2). The shell may create exactly one kind of record it
// does not own: a Contacts interaction, through POST /api/sa/contacts/touch. Plain CommonJS with no
// PocketBase globals, so the rules run in the JSVM and in Node unit tests.

/** Same kinds the Contacts app offers (subapps/contacts/src/model.ts TOUCH_KINDS). */
var TOUCH_KINDS = ["Call", "Message", "Email", "Meeting", "Note"];
/** Per owner: generous for a person clearing a backlog by hand, small for a runaway loop (T-50). */
var TOUCH_LIMIT = 60;
var TOUCH_WINDOW_MS = 60 * 60 * 1000;

function pad(n) {
  return (n < 10 ? "0" : "") + n;
}

function ymd(d) {
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

/**
 * body: { opId, person, kind, note?, day? } → { ok: true, value } | { ok: false, message }.
 * `day` is the phone's local date; it may differ from the server's by one day at most (time zones,
 * a touch logged just before midnight). Anything else uses the server's date.
 */
function validateTouch(body, now) {
  var b = body || {};
  var opId = String(b.opId || "");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(opId)) return { ok: false, message: "opId must be 8-64 letters, digits, - or _." };
  var person = String(b.person || "");
  if (!/^[a-z0-9]{15}$/.test(person)) return { ok: false, message: "person must be a contact id." };
  var kind = String(b.kind || "");
  if (TOUCH_KINDS.indexOf(kind) < 0) return { ok: false, message: "kind must be one of " + TOUCH_KINDS.join(", ") + "." };
  var note = b.note === null || b.note === undefined ? "" : String(b.note);
  if (note.length > 2000) return { ok: false, message: "note is limited to 2000 characters." };
  var today = ymd(now);
  var day = today;
  if (b.day !== null && b.day !== undefined && b.day !== "") {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(b.day));
    if (!m) return { ok: false, message: "day must be YYYY-MM-DD." };
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    var base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (ymd(d) !== String(b.day) || Math.abs(d.getTime() - base.getTime()) > 36 * 3600 * 1000) return { ok: false, message: "day must be within a day of today." };
    day = String(b.day);
  }
  // CA-12: auto-logged meetings say so; any other source is ignored (never client-chosen free text).
  var source = String(b.source || "") === "supra-meeting" ? "supra-meeting" : "supra-today";
  return { ok: true, value: { opId: opId, person: person, kind: kind, note: note.trim(), day: day, source: source } };
}

/** The person's patch, as the Contacts app writes it: last_touch moves; a next_touch that has passed is cleared so the cadence takes over. */
function personPatch(person, day) {
  var patch = {};
  if (!person.last_touch || String(person.last_touch) < day) patch.last_touch = day;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(person.next_touch || "")) && String(person.next_touch) <= day) patch.next_touch = "";
  return patch;
}

/** Sliding-window limiter over a list of timestamps; returns the list to keep, or null when over the limit. */
function admit(stamps, now) {
  var keep = (stamps || []).filter(function (t) {
    return now - t < TOUCH_WINDOW_MS;
  });
  if (keep.length >= TOUCH_LIMIT) return null;
  keep.push(now);
  return keep;
}

module.exports = { TOUCH_KINDS: TOUCH_KINDS, TOUCH_LIMIT: TOUCH_LIMIT, validateTouch: validateTouch, personPatch: personPatch, admit: admit };
