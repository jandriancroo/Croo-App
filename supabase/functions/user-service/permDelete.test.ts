import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { profilePhotoPath, runDeleteAuthUser, runPermDelete, statusForRpcError } from "./permDelete.ts";

const URL = "https://proj.supabase.co";
const T = "11111111-1111-1111-1111-111111111111";
function mockAdmin(opts: { rpcError?: any; banError?: any; rmError?: any; isSuper?: boolean; profile?: any; device?: any; profileErr?: any; deviceErr?: any } = {}) {
  const calls: any[] = [];
  const admin = {
    calls,
    rpc: async (name: string, args: any) => {
      calls.push(["rpc", name, args]);
      if (name === "perm_delete_employee") return opts.rpcError ? { data: null, error: opts.rpcError } : { data: { audit_id: "A", photo_url: `${URL}/storage/v1/object/public/profile-photos/temp/1.jpg` }, error: null };
      if (name === "is_super_admin") return { data: opts.isSuper ?? false, error: null };
      return { data: null, error: null };
    },
    auth: { admin: {
      updateUserById: async (id: string, attrs: any) => { calls.push(["ban", id, attrs]); return { error: opts.banError ?? null }; },
      deleteUser: async (id: string) => { calls.push(["deleteUser", id]); return { error: null }; },
    } },
    storage: { from: (b: string) => ({ remove: async (p: string[]) => { calls.push(["remove", b, p]); return { error: opts.rmError ?? null }; } }) },
    from: (t: string) => { const q: any = { select: () => q, eq: () => q, limit: () => q, maybeSingle: async () => (t === "profiles" ? { data: opts.profile ?? null, error: opts.profileErr ?? null } : { data: opts.device ?? null, error: opts.deviceErr ?? null }) }; return q; },
  };
  return admin;
}

Deno.test("rejects a non-UUID body without calling the database", async () => {
  const a = mockAdmin();
  assertEquals((await runPermDelete(a, "c", { userId: "x" }, URL)).status, 400);
  assertEquals(a.calls.length, 0);
});
Deno.test("caller id comes from the JWT, never the body", async () => {
  const a = mockAdmin();
  await runPermDelete(a, "jwt-caller", { userId: T, callerId: "forged", role: "super_admin" }, URL);
  assertEquals(a.calls[0], ["rpc", "perm_delete_employee", { _caller: "jwt-caller", _target: T }]);
});
Deno.test("guard errors map to 403 / 409 and nothing else runs", async () => {
  assertEquals(statusForRpcError("PD403"), 403);
  const a = mockAdmin({ rpcError: { code: "PD409", message: "Deactivate this person first" } });
  assertEquals(await runPermDelete(a, "c", { userId: T }, URL), { status: 409, body: { error: "Deactivate this person first" } });
  assertEquals(a.calls.some((c) => c[0] === "ban"), false);
  const b = mockAdmin({ rpcError: { code: "PD403", message: "x" } });
  assertEquals((await runPermDelete(b, "c", { userId: T }, URL)).body, { error: "Not allowed" });
});
Deno.test("success bans the login without deleting it and removes only the photo", async () => {
  const a = mockAdmin();
  const r = await runPermDelete(a, "c", { userId: T }, URL);
  assertEquals(r.status, 200);
  const ban = a.calls.find((c) => c[0] === "ban");
  assertEquals(ban[2], { ban_duration: "876000h", email: `former-${T}@deleted.invalid`, email_confirm: true, user_metadata: {} });
  assertEquals(a.calls.some((c) => c[0] === "deleteUser"), false);
  assertEquals(a.calls.find((c) => c[0] === "remove"), ["remove", "profile-photos", ["temp/1.jpg"]]);
});
Deno.test("ban failure restores the profile and returns an error", async () => {
  const a = mockAdmin({ banError: { message: "boom" } });
  assertEquals((await runPermDelete(a, "c", { userId: T }, URL)).status, 500);
  assertEquals(a.calls.some((c) => c[1] === "perm_delete_employee_restore"), true);
  assertEquals(a.calls.some((c) => c[0] === "remove"), false);
});
Deno.test("storage failure is a warning, not an undo", async () => {
  const r = await runPermDelete(mockAdmin({ rmError: { message: "x" } }), "c", { userId: T }, URL);
  assertEquals([r.status, r.body.warnings], [200, ["Profile photo could not be removed"]]);
});
Deno.test("photo path ignores foreign URLs and traversal", () => {
  assertEquals(profilePhotoPath("https://evil.com/a.jpg", URL), null);
  assertEquals(profilePhotoPath(`${URL}/storage/v1/object/public/profile-photos/../i9/x`, URL), null);
  assertEquals(profilePhotoPath(`${URL}/storage/v1/object/public/i9-documents/x`, URL), null);
});
Deno.test("delete-auth-user: super admin only, refuses people with a profile or tablets", async () => {
  assertEquals((await runDeleteAuthUser(mockAdmin({ isSuper: false }), "c", { userId: T })).status, 403);
  assertEquals((await runDeleteAuthUser(mockAdmin({ isSuper: true, profile: { id: T } }), "c", { userId: T })).body, { error: "Use Permanently delete" });
  assertEquals((await runDeleteAuthUser(mockAdmin({ isSuper: true, device: { id: "d" } }), "c", { userId: T })).status, 403);
  const ok = mockAdmin({ isSuper: true });
  assertEquals((await runDeleteAuthUser(ok, "c", { userId: T })).status, 200);
});

Deno.test("delete-auth-user fails closed when the profile lookup errors", async () => {
  const a = mockAdmin({ isSuper: true, profileErr: { message: "boom" } });
  assertEquals(await runDeleteAuthUser(a, "c", { userId: T }), { status: 500, body: { error: "Delete failed" } });
  assertEquals(a.calls.some((c) => c[0] === "deleteUser"), false);
});
Deno.test("delete-auth-user fails closed when the device lookup errors", async () => {
  const a = mockAdmin({ isSuper: true, deviceErr: { message: "boom" } });
  assertEquals(await runDeleteAuthUser(a, "c", { userId: T }), { status: 500, body: { error: "Delete failed" } });
  assertEquals(a.calls.some((c) => c[0] === "deleteUser"), false);
});
