import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const PUBLISHABLE_KEYS = (() => {
  try { return JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}"); }
  catch { return {}; }
})();
// The Edge Functions gateway expects the legacy JWT anon key in the apikey header.
const EXPECTED_PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? PUBLISHABLE_KEYS.anon ?? PUBLISHABLE_KEYS.default ?? "";

if (!SUPABASE_URL || !SERVICE_KEY) {
  throw new Error("Missing Supabase server environment configuration");
}

const db = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

const encoder = new TextEncoder();
const ITERATIONS = 310000;
const SESSION_HOURS = 12;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Cache-Control": "no-store",
  "Vary": "Origin",
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function fail(status: number, error: string, extra: Record<string, unknown> = {}) {
  return response({ ok: false, error, ...extra }, status);
}

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string) {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) throw new Error("Invalid hex");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function randomHex(bytes = 16) {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return bytesToHex(values);
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

async function passwordHash(password: string, saltHex: string, iterations: number) {
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt: hexToBytes(saltHex),
    iterations,
    hash: "SHA-256",
  }, key, 256);
  return bytesToHex(new Uint8Array(bits));
}

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function normalizedNickname(input: unknown) {
  return String(input ?? "").normalize("NFKC").trim().toLowerCase();
}

function moscowToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

async function audit(actorRole: "chief" | "employee" | "system", staffId: string | null, eventType: string, details: Record<string, unknown> = {}) {
  const { error } = await db.from("northstar_audit_events").insert({
    actor_role: actorRole,
    actor_staff_id: staffId,
    event_type: eventType,
    details,
  });
  if (error) console.error("audit_write_failed", error.code);
}

async function getSession(req: Request) {
  const bearer = req.headers.get("Authorization") ?? "";
  const token = bearer.startsWith("Bearer ") ? bearer.slice(7).trim() : "";
  if (token.length < 40 || token.length > 200) return null;
  const tokenHash = await sha256(token);
  const { data, error } = await db.from("northstar_sessions")
    .select("token_hash,actor_role,staff_id,expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (error || !data || Date.parse(data.expires_at) <= Date.now()) return null;

  if (data.actor_role === "employee") {
    const { data: staff } = await db.from("northstar_staff")
      .select("id,nickname,department,is_active")
      .eq("id", data.staff_id)
      .maybeSingle();
    if (!staff || !staff.is_active) return null;
    return { tokenHash, role: "employee" as const, staffId: staff.id as string, nickname: staff.nickname as string, department: staff.department as string };
  }
  return { tokenHash, role: "chief" as const, staffId: null, nickname: "Главный врач", department: "" };
}

async function setLoginFailure(identity: string) {
  const identityHash = await sha256(identity);
  const { data: previous } = await db.from("northstar_login_attempts")
    .select("attempts,window_started_at")
    .eq("identity_hash", identityHash)
    .maybeSingle();
  const now = Date.now();
  const stillInWindow = previous && (now - Date.parse(previous.window_started_at) < WINDOW_MS);
  const attempts = stillInWindow ? Number(previous.attempts) + 1 : 1;
  const windowStartedAt = stillInWindow ? previous.window_started_at : new Date(now).toISOString();
  const lockedUntil = attempts >= MAX_ATTEMPTS ? new Date(now + WINDOW_MS).toISOString() : null;
  await db.from("northstar_login_attempts").upsert({
    identity_hash: identityHash,
    attempts,
    window_started_at: windowStartedAt,
    locked_until: lockedUntil,
  }, { onConflict: "identity_hash" });
}

async function checkLoginLimit(identity: string) {
  const identityHash = await sha256(identity);
  const { data } = await db.from("northstar_login_attempts")
    .select("attempts,window_started_at,locked_until")
    .eq("identity_hash", identityHash)
    .maybeSingle();
  if (data?.locked_until && Date.parse(data.locked_until) > Date.now()) return false;
  if (data && Date.now() - Date.parse(data.window_started_at) < WINDOW_MS && Number(data.attempts) >= MAX_ATTEMPTS) {
    await db.from("northstar_login_attempts").delete().eq("identity_hash", identityHash);
  }
  return true;
}

async function clearLoginFailures(identity: string) {
  const identityHash = await sha256(identity);
  await db.from("northstar_login_attempts").delete().eq("identity_hash", identityHash);
}

async function createSession(role: "chief" | "employee", staffId: string | null) {
  const token = randomHex(32);
  const tokenHash = await sha256(token);
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000).toISOString();
  const { error } = await db.from("northstar_sessions").insert({
    token_hash: tokenHash,
    actor_role: role,
    staff_id: staffId,
    expires_at: expiresAt,
  });
  if (error) throw new Error("SESSION_CREATE_FAILED");
  return { token, expiresAt };
}

async function login(body: Record<string, unknown>) {
  const role = body.role === "chief" ? "chief" : body.role === "employee" ? "employee" : null;
  const key = String(body.key ?? "").trim().toUpperCase();
  if (!role || key.length < 12 || key.length > 160) return fail(400, "INVALID_LOGIN");

  let identity = "chief";
  let staff: Record<string, unknown> | null = null;
  if (role === "employee") {
    const nick = normalizedNickname(body.nickname);
    if (nick.length < 2 || nick.length > 40) return fail(400, "INVALID_LOGIN");
    identity = "employee:" + nick;
  }

  if (!(await checkLoginLimit(identity))) return fail(429, "TOO_MANY_ATTEMPTS");

  let salt = "";
  let storedHash = "";
  let iterations = ITERATIONS;

  if (role === "chief") {
    const { data, error } = await db.from("northstar_admin_credentials")
      .select("key_salt,key_hash,iterations")
      .eq("id", 1)
      .maybeSingle();
    if (error || !data) return fail(503, "AUTH_NOT_CONFIGURED");
    salt = data.key_salt;
    storedHash = data.key_hash;
    iterations = Number(data.iterations);
  } else {
    const nick = normalizedNickname(body.nickname);
    const { data, error } = await db.from("northstar_staff")
      .select("id,nickname,department,key_salt,key_hash,key_iterations,is_active")
      .eq("nickname_normalized", nick)
      .maybeSingle();
    if (!error && data && data.is_active) staff = data;
    if (staff) {
      salt = String(staff.key_salt);
      storedHash = String(staff.key_hash);
      iterations = Number(staff.key_iterations);
    }
  }

  const candidateHash = salt ? await passwordHash(key, salt, iterations) : await passwordHash(key, "00000000000000000000000000000000", ITERATIONS);
  const valid = !!storedHash && constantTimeEqual(candidateHash, storedHash);
  if (!valid || (role === "employee" && !staff)) {
    await setLoginFailure(identity);
    return fail(401, "INVALID_LOGIN");
  }

  await clearLoginFailures(identity);
  const staffId = role === "employee" ? String(staff!.id) : null;
  if (staffId) {
    await db.from("northstar_staff").update({ last_login_at: new Date().toISOString() }).eq("id", staffId);
  }
  const session = await createSession(role, staffId);
  await audit(role, staffId, "login");
  return response({
    ok: true,
    token: session.token,
    expires_at: session.expiresAt,
    user: role === "chief"
      ? { role: "chief", nickname: "Главный врач" }
      : { role: "employee", nickname: staff!.nickname, department: staff!.department },
  });
}

async function requireChief(session: Awaited<ReturnType<typeof getSession>>) {
  return session?.role === "chief";
}

async function createStaff(body: Record<string, unknown>, session: NonNullable<Awaited<ReturnType<typeof getSession>>>) {
  const nickname = String(body.nickname ?? "").normalize("NFKC").trim();
  const nickNorm = normalizedNickname(nickname);
  const department = String(body.department ?? "").trim().slice(0, 80);
  if (nickname.length < 2 || nickname.length > 40 || !nickNorm) return fail(400, "INVALID_NICKNAME");

  const key = "NSTAR-" + randomHex(20).toUpperCase();
  const salt = randomHex(16);
  const hash = await passwordHash(key, salt, ITERATIONS);
  const { data, error } = await db.from("northstar_staff").insert({
    nickname,
    nickname_normalized: nickNorm,
    department,
    key_salt: salt,
    key_hash: hash,
    key_iterations: ITERATIONS,
    is_active: true,
  }).select("id,nickname,department,created_at").single();

  if (error) {
    if (error.code === "23505") {
      const { data: existing, error: lookupError } = await db.from("northstar_staff")
        .select("id,is_active")
        .eq("nickname_normalized", nickNorm)
        .maybeSingle();
      if (lookupError) return fail(500, "STAFF_LOOKUP_FAILED");
      if (existing && !existing.is_active) {
        const { data: restored, error: restoreError } = await db.from("northstar_staff")
          .update({
            nickname,
            department,
            key_salt: salt,
            key_hash: hash,
            key_iterations: ITERATIONS,
            is_active: true,
          })
          .eq("id", existing.id)
          .select("id,nickname,department,created_at")
          .single();
        if (restoreError) return fail(500, "STAFF_KEY_REISSUE_FAILED");
        await db.from("northstar_sessions").delete().eq("staff_id", existing.id);
        await audit("chief", null, "staff_code_reissued", { staff_id: existing.id, nickname });
        return response({ ok: true, reissued: true, staff: restored, employee_key: key });
      }
      return fail(409, "NICKNAME_ALREADY_EXISTS");
    }
    console.error("staff_create_failed", error.code);
    return fail(500, "STAFF_CREATE_FAILED");
  }
  await audit("chief", null, "staff_created", { staff_id: data.id, nickname: data.nickname });
  return response({ ok: true, staff: data, employee_key: key });
}

async function rotateEmployeeKey(body: Record<string, unknown>) {
  const staffId = String(body.staff_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(staffId)) return fail(400, "INVALID_STAFF");
  const key = "NSTAR-" + randomHex(20).toUpperCase();
  const salt = randomHex(16);
  const hash = await passwordHash(key, salt, ITERATIONS);
  const { data, error } = await db.from("northstar_staff")
    .update({ key_salt: salt, key_hash: hash, key_iterations: ITERATIONS, is_active: true })
    .eq("id", staffId)
    .select("id,nickname,department")
    .maybeSingle();
  if (error || !data) return fail(404, "STAFF_NOT_FOUND");
  await db.from("northstar_sessions").delete().eq("staff_id", staffId);
  await audit("chief", null, "staff_key_rotated", { staff_id: staffId });
  return response({ ok: true, staff: data, employee_key: key });
}

async function rotateChiefKey() {
  const key = "NSTAR-" + randomHex(20).toUpperCase();
  const salt = randomHex(16);
  const hash = await passwordHash(key, salt, ITERATIONS);
  const { error } = await db.from("northstar_admin_credentials").update({
    key_salt: salt, key_hash: hash, iterations: ITERATIONS, updated_at: new Date().toISOString(),
  }).eq("id", 1);
  if (error) return fail(500, "KEY_ROTATION_FAILED");
  await audit("chief", null, "chief_key_rotated");
  return response({ ok: true, chief_key: key });
}

async function getCalendar(session: NonNullable<Awaited<ReturnType<typeof getSession>>>) {
  const { data: days, error } = await db.from("northstar_calendar_days")
    .select("day_number,calendar_date,title,prize_text,updated_at")
    .order("day_number");
  if (error || !days) return fail(500, "CALENDAR_LOAD_FAILED");

  if (session.role === "chief") {
    return response({ ok: true, today: moscowToday(), days });
  }

  const { data: claims, error: claimsError } = await db.from("northstar_claims")
    .select("day_number,prize_code,prize_title_snapshot,prize_text_snapshot,claimed_at")
    .eq("staff_id", session.staffId);
  if (claimsError) return fail(500, "CLAIMS_LOAD_FAILED");
  const byDay = new Map((claims ?? []).map((c) => [Number(c.day_number), c]));
  const today = moscowToday();
  const safeDays = days.map((d) => {
    const claim = byDay.get(Number(d.day_number));
    const canOpen = String(d.calendar_date) <= today;
    return {
      day_number: d.day_number,
      calendar_date: d.calendar_date,
      title: claim ? claim.prize_title_snapshot : (canOpen ? "День доступен" : "Скоро откроется"),
      available: canOpen,
      claimed: !!claim,
      prize: claim ? {
        code: claim.prize_code,
        title: claim.prize_title_snapshot,
        text: claim.prize_text_snapshot,
        claimed_at: claim.claimed_at,
      } : null,
    };
  });
  return response({ ok: true, today, days: safeDays });
}

async function claimDay(body: Record<string, unknown>, session: NonNullable<Awaited<ReturnType<typeof getSession>>>) {
  if (session.role !== "employee" || !session.staffId) return fail(403, "EMPLOYEE_ONLY");
  const dayNumber = Number(body.day_number);
  if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 10) return fail(400, "INVALID_DAY");

  const { data: day, error: dayError } = await db.from("northstar_calendar_days")
    .select("day_number,calendar_date")
    .eq("day_number", dayNumber)
    .maybeSingle();
  if (dayError || !day) return fail(404, "DAY_NOT_FOUND");
  if (String(day.calendar_date) > moscowToday()) return fail(403, "DAY_NOT_OPEN_YET");

  const prizeCode = "NS-" + randomHex(4).toUpperCase() + "-" + randomHex(8).toUpperCase();
  const { data: claim, error } = await db.rpc("northstar_claim_random_prize", {
    p_staff_id: session.staffId,
    p_day_number: dayNumber,
    p_prize_code: prizeCode,
  });

  if (error) {
    console.error("atomic_prize_claim_failed", error.code);
    return fail(500, "CLAIM_FAILED");
  }
  const status = String(claim?.status ?? "");
  if (status === "ALREADY_CLAIMED") return fail(409, "ALREADY_CLAIMED");
  if (status === "NO_PRIZES_LEFT") return fail(409, "NO_PRIZES_LEFT");
  if (status === "DAY_NOT_OPEN_YET") return fail(403, "DAY_NOT_OPEN_YET");
  if (status === "STAFF_INACTIVE") return fail(403, "STAFF_INACTIVE");
  if (status !== "CLAIMED") return fail(400, status || "INVALID_CLAIM");

  await audit("employee", session.staffId, "prize_claimed", {
    day_number: dayNumber,
    prize_code: claim.code,
    prize_bank_id: claim.prize_id,
  });
  return response({
    ok: true,
    already_claimed: false,
    prize: {
      day_number: claim.day_number,
      code: claim.code,
      title: claim.title,
      text: claim.text,
      claimed_at: claim.claimed_at,
    },
  });
}

async function listPrizeBank() {
  const { data: prizes, error } = await db.from("northstar_prize_bank")
    .select("id,day_number,title,prize_text,created_at,claimed_by,claimed_at,claimed_code")
    .order("day_number")
    .order("created_at");
  if (error) return fail(500, "PRIZE_BANK_LOAD_FAILED");

  const staffIds = [...new Set((prizes ?? []).map((p) => p.claimed_by).filter(Boolean))] as string[];
  const staffMap = new Map<string, Record<string, unknown>>();
  if (staffIds.length) {
    const { data: staff, error: staffError } = await db.from("northstar_staff")
      .select("id,nickname")
      .in("id", staffIds);
    if (staffError) return fail(500, "PRIZE_BANK_LOAD_FAILED");
    for (const person of staff ?? []) staffMap.set(person.id, person);
  }

  return response({
    ok: true,
    prizes: (prizes ?? []).map((p) => ({
      ...p,
      claimed_nickname: p.claimed_by ? staffMap.get(p.claimed_by)?.nickname ?? "Сотрудник" : null,
      available: !p.claimed_at,
    })),
  });
}

async function addBankPrize(body: Record<string, unknown>) {
  const dayNumber = Number(body.day_number);
  const title = String(body.title ?? "").trim().slice(0, 100);
  const prizeText = String(body.prize_text ?? "").trim().slice(0, 1200);
  if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 10 || !title || !prizeText) {
    return fail(400, "INVALID_PRIZE");
  }

  const { data, error } = await db.from("northstar_prize_bank").insert({
    day_number: dayNumber,
    title,
    prize_text: prizeText,
  }).select("id,day_number,title,prize_text,created_at,claimed_at").single();

  if (error) {
    console.error("prize_bank_insert_failed", error.code);
    return fail(500, "PRIZE_BANK_ADD_FAILED");
  }
  await audit("chief", null, "prize_bank_added", { prize_id: data.id, day_number: dayNumber, title });
  return response({ ok: true, prize: data });
}

async function deleteBankPrize(body: Record<string, unknown>) {
  const prizeId = String(body.prize_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(prizeId)) return fail(400, "INVALID_PRIZE");

  const { data, error } = await db.from("northstar_prize_bank")
    .delete()
    .eq("id", prizeId)
    .is("claimed_at", null)
    .select("id,day_number,title")
    .maybeSingle();

  if (error) return fail(500, "PRIZE_BANK_DELETE_FAILED");
  if (!data) return fail(409, "PRIZE_ALREADY_CLAIMED_OR_NOT_FOUND");
  await audit("chief", null, "prize_bank_deleted", { prize_id: data.id, day_number: data.day_number });
  return response({ ok: true, deleted: data });
}

async function adminArchive() {
  const { data: claims, error } = await db.from("northstar_claims")
    .select("id,staff_id,day_number,prize_code,prize_title_snapshot,prize_text_snapshot,claimed_at")
    .order("claimed_at", { ascending: false })
    .limit(2000);
  if (error) return fail(500, "ARCHIVE_LOAD_FAILED");
  const ids = [...new Set((claims ?? []).map((c) => c.staff_id))];
  const staffMap = new Map<string, Record<string, unknown>>();
  if (ids.length) {
    const { data: staff, error: staffError } = await db.from("northstar_staff")
      .select("id,nickname,department")
      .in("id", ids);
    if (staffError) return fail(500, "ARCHIVE_LOAD_FAILED");
    for (const person of staff ?? []) staffMap.set(person.id, person);
  }
  return response({
    ok: true,
    claims: (claims ?? []).map((c) => ({
      ...c,
      nickname: staffMap.get(c.staff_id)?.nickname ?? "Удалённый сотрудник",
      department: staffMap.get(c.staff_id)?.department ?? "",
    })),
  });
}

async function adminStaffList() {
  const { data, error } = await db.from("northstar_staff")
    .select("id,nickname,department,is_active,created_at,last_login_at")
    .order("created_at", { ascending: false });
  if (error) return fail(500, "STAFF_LOAD_FAILED");
  return response({ ok: true, staff: data ?? [] });
}

async function deleteStaffCode(body: Record<string, unknown>) {
  const staffId = String(body.staff_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(staffId)) return fail(400, "INVALID_STAFF");

  // Replacing the salt/hash destroys the old credential while retaining the
  // staff profile and prize history for the chief's archive.
  const replacementSalt = randomHex(16);
  const unreachableKey = "REVOKED-" + randomHex(32);
  const replacementHash = await passwordHash(unreachableKey, replacementSalt, ITERATIONS);
  const { data, error } = await db.from("northstar_staff")
    .update({
      is_active: false,
      key_salt: replacementSalt,
      key_hash: replacementHash,
      key_iterations: ITERATIONS,
    })
    .eq("id", staffId)
    .select("id,nickname,department,is_active")
    .maybeSingle();
  if (error || !data) return fail(404, "STAFF_NOT_FOUND");

  await db.from("northstar_sessions").delete().eq("staff_id", staffId);
  await audit("chief", null, "staff_code_deleted", { staff_id: staffId, nickname: data.nickname });
  return response({ ok: true, code_deleted: true, staff: data });
}

async function updatePrize(body: Record<string, unknown>) {
  const dayNumber = Number(body.day_number);
  const title = String(body.title ?? "").trim().slice(0, 100);
  const prizeText = String(body.prize_text ?? "").trim().slice(0, 1200);
  if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 10 || !title || !prizeText) {
    return fail(400, "INVALID_PRIZE");
  }
  const { data, error } = await db.from("northstar_calendar_days")
    .update({ title, prize_text: prizeText, updated_at: new Date().toISOString() })
    .eq("day_number", dayNumber)
    .select("day_number,calendar_date,title,prize_text,updated_at")
    .maybeSingle();
  if (error || !data) return fail(404, "DAY_NOT_FOUND");
  await audit("chief", null, "prize_updated", { day_number: dayNumber });
  return response({ ok: true, day: data });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method === "GET") return response({
    ok: true, service: "northstar-advent-api", status: "ready",
    calendar_start: "2026-12-28", calendar_end: "2027-01-10",
  });
  if (req.method !== "POST") return fail(405, "METHOD_NOT_ALLOWED");

  const suppliedApiKey = req.headers.get("apikey") ?? "";
  if (!EXPECTED_PUBLIC_KEY || suppliedApiKey !== EXPECTED_PUBLIC_KEY) return fail(401, "INVALID_API_KEY");

  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 12000) return fail(413, "REQUEST_TOO_LARGE");
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "INVALID_BODY");
  } catch {
    return fail(400, "INVALID_JSON");
  }

  const action = String(body.action ?? "");

  try {
    if (action === "login") return await login(body);

    const session = await getSession(req);
    if (!session) return fail(401, "UNAUTHORIZED");

    if (action === "logout") {
      await db.from("northstar_sessions").delete().eq("token_hash", session.tokenHash);
      return response({ ok: true });
    }
    if (action === "me") {
      return response({ ok: true, user: { role: session.role, nickname: session.nickname, department: session.department } });
    }
    if (action === "calendar") return await getCalendar(session);
    if (action === "claim-day") return await claimDay(body, session);

    if (!(await requireChief(session))) return fail(403, "CHIEF_ONLY");
    if (action === "create-staff") return await createStaff(body, session);
    if (action === "staff-list") return await adminStaffList();
    if (action === "archive") return await adminArchive();
    if (action === "prize-bank") return await listPrizeBank();
    if (action === "add-prize") return await addBankPrize(body);
    if (action === "delete-prize") return await deleteBankPrize(body);
    if (action === "update-prize") return await updatePrize(body);
    if (action === "delete-staff-code" || action === "disable-staff") return await deleteStaffCode(body);
    if (action === "reset-employee-key") return await rotateEmployeeKey(body);
    if (action === "rotate-chief-key") return await rotateChiefKey();

    return fail(400, "UNKNOWN_ACTION");
  } catch (error) {
    console.error("northstar_api_error", error instanceof Error ? error.message : "unknown");
    return fail(500, "INTERNAL_ERROR");
  }
});
