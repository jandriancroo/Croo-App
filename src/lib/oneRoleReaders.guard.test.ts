// One person = one role (Dec 14, 2026). Guard: the places that used to read "whichever user_roles row came back
// first" now go through the shared highest-role helper, and role edits go through the one safe write.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = (p: string) => readFileSync(p, 'utf8');
const FIRST_ROW = /roles?\??\.find\(\s*\(?\s*r(?::\s*[^)]*)?\)?\s*=>\s*r\.user_id\s*===/;

describe('first-row role readers are gone', () => {
  const readers: [string, RegExp][] = [
    ['src/hooks/useTasksData.tsx', /highestRole\(/],
    ['src/hooks/useScheduleData.tsx', /highestRoleByUser\(rolesResult\.data\)[\s\S]*highestRoleByUser\(roles\)/],
    ['src/hooks/useUserManagementData.tsx', /highestRoleByUser\(rolesResult\.data\)/],
    ['src/components/shared/AssigneePicker.tsx', /highestRoleByUser\(/],
    ['src/components/messages/NewChatDialog.tsx', /highestRoleByUser\(roles\)[\s\S]*highestRoleByUser\(roles\)/],
    ['supabase/functions/send-push-notification/index.ts', /highestRoleByUser\(userRoles\)/],
    ['supabase/functions/schedule-service/index.ts', /highestRoleByUser\(roleRows\)/],
  ];
  for (const [file, uses] of readers) {
    it(file, () => {
      const s = src(file);
      expect(s).toMatch(uses);
      expect(s).not.toMatch(FIRST_ROW);
      expect(s).not.toMatch(/userRoles\?\.\[0\]\?\.role/);
    });
  }
  it('OrganizationMembersSection no longer uses .single() on user_roles', () => {
    const s = src('src/components/settings/OrganizationMembersSection.tsx');
    expect(s).toMatch(/highestRole\(/);
    expect(s).not.toMatch(/from\('user_roles'\)\s*\.select\('role'\)\s*\.eq\('user_id', selectedUserId\)\s*\.single\(\)/);
  });
});

describe('role writes go through setUserRole (no delete-all + insert, no bare upsert)', () => {
  const writers = [
    'src/hooks/useUserManagementData.tsx', 'src/components/users/EmployeeProfileDialog.tsx', 'src/hooks/useScheduleData.tsx',
    'src/components/settings/OrganizationMembersSection.tsx', 'supabase/functions/user-service/index.ts', 'supabase/functions/utility-service/index.ts',
  ];
  for (const file of writers) {
    it(file, () => {
      const s = src(file);
      expect(s).toMatch(/setUserRole\(/);
      expect(s).not.toMatch(/from\(['"]user_roles['"]\)\s*\.(insert|upsert)\(/);
      expect(s).not.toMatch(/from\(['"]user_roles['"]\)\.delete\(\)\.eq\(['"]user_id['"]/);
    });
  }
});
