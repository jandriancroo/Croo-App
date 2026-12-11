import { defineConfig } from 'vitest/config';

// SQL regression tests use PostgreSQL in memory, without browser setup or live data.
export default defineConfig({
  test: { environment: 'node', include: ['src/lib/locationAccessGuard.test.ts', 'src/lib/personNameNormalization.test.ts', 'src/lib/shiftMarketplacePublication.test.ts', 'src/lib/salesGoalPlanningLock.test.ts', 'src/lib/dashboardCubeAccess.test.ts', 'src/lib/employeeJobAlerts.test.ts', 'src/lib/temperaturePhotoGuard.test.ts', 'src/lib/locationGoogleReviews.test.ts', 'src/lib/activeSwitch.test.ts', 'src/lib/equipmentCheckAlert.test.ts', 'src/lib/announcementCommentPermissions.test.ts', 'src/lib/permDeleteEmployee.test.ts', 'src/lib/temporaryAvailabilityRls.test.ts', 'src/lib/profileGender.test.ts', 'src/lib/timePunchHistory.test.ts', 'src/lib/punchRetryIdempotency.test.ts', 'src/lib/mealRulePayFrom.test.ts', 'src/lib/storeClosuresMigration.test.ts', 'src/lib/employeeSalaryMigration.test.ts'] },
});