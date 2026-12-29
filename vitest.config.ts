import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    exclude: ["src/lib/locationAccessGuard.test.ts", "src/lib/personNameNormalization.test.ts", "src/lib/shiftMarketplacePublication.test.ts", "src/lib/salesGoalPlanningLock.test.ts", "src/lib/dashboardCubeAccess.test.ts", "src/lib/employeeJobAlerts.test.ts", "src/lib/temperaturePhotoGuard.test.ts", "src/lib/locationGoogleReviews.test.ts", "src/lib/activeSwitch.test.ts", "src/lib/equipmentCheckAlert.test.ts", "src/lib/scheduleCopyClear.test.ts", "src/lib/announcementCommentPermissions.test.ts", "src/lib/permDeleteEmployee.test.ts", "src/lib/temporaryAvailabilityRls.test.ts", "src/lib/profileGender.test.ts", "src/lib/timePunchHistory.test.ts", "src/lib/punchRetryIdempotency.test.ts", "src/lib/mealRulePayFrom.test.ts", "src/lib/storeClosuresMigration.test.ts", "src/lib/employeeSalaryMigration.test.ts", "src/lib/punchClockBirthdaysMigration.test.ts", "src/lib/punchClockThemeRealtimeMigration.test.ts", "src/lib/tabletModeToggleMigration.test.ts", "src/lib/tabletModeSessionsMigration.test.ts", "src/lib/tabletOpenAppAllRolesMigration.test.ts", "src/lib/__fixtures__/tabletModeDb.ts", "src/lib/crossLocationAnnouncementsMigration.test.ts", "src/lib/crossLocationShiftFlagsPaidHoursMigration.test.ts", "src/lib/newStoreLogbookTemplateMigration.test.ts", "src/lib/timeOffApprovalChainMigration.test.ts", "src/lib/oneRolePerUserMigration.test.ts", "src/lib/multiStoreTimeOffMigration.test.ts", "src/lib/paidTimeOffEligibilityMigration.test.ts", "src/lib/systemAlertLocationScopingMigration.test.ts", "src/lib/systemAlertScheduleRolesMigration.test.ts", "src/lib/sixDigitPinCutoverMigration.test.ts", "src/lib/sixHourMealWaiverFlagMigration.test.ts", "src/lib/directShiftOfferMigration.test.ts", "src/lib/firstTimeSalaryBackdateMigration.test.ts", "src/lib/restoreStaffOnStoreOn.test.ts", "src/lib/checklistReadCheckOnceMigration.test.ts", "src/lib/checklistAnsweredItemsMigration.test.ts", "src/lib/realtimeBadgeWiringMigration.test.ts", "src/lib/supportEmailRulesMigration.test.ts", "src/lib/systemAdminRoleMigration.test.ts"],
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src"), "npm:luxon@3.7.2": "luxon" },
  },
});
